package com.cyber.spotcast.server

import android.content.Context
import android.net.Uri
import android.os.SystemClock
import androidx.documentfile.provider.DocumentFile
import com.cyber.spotcast.util.FileItem
import com.cyber.spotcast.util.FileUtils
import com.cyber.spotcast.util.SharedFolderStore
import com.cyber.spotcast.R
import io.ktor.http.ContentDisposition
import io.ktor.http.ContentType
import io.ktor.http.Headers
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpMethod
import io.ktor.http.HttpStatusCode
import io.ktor.http.content.OutgoingContent
import io.ktor.http.content.PartData
import io.ktor.http.content.forEachPart
import io.ktor.http.headersOf
import io.ktor.serialization.kotlinx.json.json
import io.ktor.server.application.Application
import io.ktor.server.application.createApplicationPlugin
import io.ktor.server.application.install
import io.ktor.server.application.log
import io.ktor.server.auth.Authentication
import io.ktor.server.auth.UserIdPrincipal
import io.ktor.server.auth.authenticate
import io.ktor.server.auth.basic
import io.ktor.server.http.content.CompressedFileType
import io.ktor.server.http.content.resolveResource
import io.ktor.server.http.content.staticResources
import io.ktor.server.plugins.calllogging.CallLogging
import io.ktor.server.plugins.contentnegotiation.ContentNegotiation
import io.ktor.server.plugins.cors.routing.CORS
import io.ktor.server.plugins.origin
import io.ktor.server.plugins.statuspages.StatusPages
import io.ktor.server.request.receiveChannel
import io.ktor.server.request.receiveMultipart
import io.ktor.server.request.receiveParameters
import io.ktor.server.request.receive
import io.ktor.server.request.receiveText
import io.ktor.server.response.header
import io.ktor.server.response.respond
import io.ktor.server.response.respondText
import io.ktor.server.routing.RoutingCall
import io.ktor.server.routing.delete
import io.ktor.server.routing.get
import io.ktor.server.routing.post
import io.ktor.server.routing.put
import io.ktor.server.routing.route
import io.ktor.server.routing.routing
import io.ktor.util.AttributeKey
import io.ktor.utils.io.ByteReadChannel
import io.ktor.utils.io.ByteWriteChannel
import io.ktor.utils.io.copyTo
import io.ktor.utils.io.jvm.javaio.toOutputStream
import io.ktor.utils.io.writeFully
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import org.json.JSONObject
import timber.log.Timber
import java.io.BufferedOutputStream
import java.io.OutputStream
import java.net.URLEncoder
import java.nio.channels.Channels
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.zip.Deflater
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream
import java.util.concurrent.ConcurrentHashMap

const val TAG_KTOR_MODULE = "TransferKtorModule"
private val logger = Timber.tag(TAG_KTOR_MODULE)

// A client is considered connected while it has made a request in the last 45 seconds.
// Browsers do not expose a trustworthy device hostname, so the displayed name is inferred
// from the User-Agent and may be generic when the browser hides its device model.
internal object ConnectedClients {
    private data class SeenClient(val lastSeen: Long, val deviceName: String, val blocked: Boolean = false)
    private val lastSeen = ConcurrentHashMap<String, SeenClient>()
    private const val ACTIVE_WINDOW_MS = 45_000L

    fun touch(ip: String, userAgent: String?) {
        lastSeen.compute(ip) { _, old -> SeenClient(
            System.currentTimeMillis(),
            if (userAgent.isNullOrBlank()) old?.deviceName ?: "Unknown device" else friendlyDeviceName(userAgent),
            old?.blocked ?: false
        ) }
    }

    fun isBlocked(ip: String): Boolean = lastSeen[ip]?.blocked == true

    fun setBlocked(ip: String, blocked: Boolean): Boolean {
        val current = lastSeen[ip] ?: return false
        lastSeen[ip] = current.copy(lastSeen = System.currentTimeMillis(), blocked = blocked)
        return true
    }

    fun active(): List<ConnectedClientInfo> {
        val cutoff = System.currentTimeMillis() - ACTIVE_WINDOW_MS
        // Keep blocked devices visible so the host can explicitly restore their access.
        lastSeen.entries.removeAll { it.value.lastSeen < cutoff && !it.value.blocked }
        return lastSeen.entries.sortedBy { it.key }.map { (ip, seen) ->
            ConnectedClientInfo(ip, seen.deviceName, seen.blocked)
        }
    }

    private fun friendlyDeviceName(ua: String): String {
        val androidModel = Regex("Android[^;)]*;\\s*([^;)]+)", RegexOption.IGNORE_CASE)
            .find(ua)?.groupValues?.getOrNull(1)?.trim()?.takeIf { it.isNotBlank() }
        if (ua.contains("Android", true)) return androidModel?.let { "$it (Android)" } ?: "Android device"
        if (ua.contains("iPhone", true)) return "iPhone"
        if (ua.contains("iPad", true)) return "iPad"
        if (ua.contains("Windows", true)) return "Windows PC"
        if (ua.contains("Macintosh", true) || ua.contains("Mac OS", true)) return "Mac"
        if (ua.contains("Linux", true)) return "Linux device"
        return "Unknown device"
    }
}

// --- Custom Plugins (CurlDetectorPlugin, IpAddressApprovalPlugin) ---
private val IsCurlRequestKey = AttributeKey<Boolean>("IsCurlRequestKey")

val CurlDetectorPlugin = createApplicationPlugin(name = "CurlDetectorPlugin") {
    onCall { call ->
        val userAgent = call.request.headers[HttpHeaders.UserAgent]
        if (userAgent != null && userAgent.contains("curl", ignoreCase = true)) {
            call.attributes.put(IsCurlRequestKey, true)
        }
    }
}

val IpAddressApprovalPlugin = createApplicationPlugin(name = "IpAddressApprovalPlugin") {
    val serviceProvider = application.attributes[KEY_SERVICE_PROVIDER]
    onCall { call ->
        val service = serviceProvider() ?: run {
            logger.e("FileServerService not available to IPAddressApprovalPlugin")
            call.respond(HttpStatusCode.InternalServerError, "Server configuration error.")
            return@onCall
        }
        val clientIp = call.request.origin.remoteHost
        ConnectedClients.touch(clientIp, call.request.headers[HttpHeaders.UserAgent])
        logger.d("IP Approval: Checking IP $clientIp")
        if (ConnectedClients.isBlocked(clientIp)) {
            call.respond(HttpStatusCode.Forbidden, "Access is blocked by the host device.")
            return@onCall
        }
        if (service.isIpPermissionRequired()) {
            val approved = service.requestIpApprovalFromClient(clientIp)
            if (!approved || ConnectedClients.isBlocked(clientIp)) {
                logger.w("IP Approval: IP $clientIp denied access.")
                call.respond(HttpStatusCode.Forbidden, "Access denied by host device.")
                return@onCall
            } else {
                logger.d("IP Approval: IP $clientIp approved.")
            }
        }
    }
}
private val KEY_SERVICE_PROVIDER = AttributeKey<() -> FileServerService?>("ServiceProviderKey")

/**
 * Remembers each folder's children (name -> item, with size and mime type) for a few seconds.
 * Resolving "Photos/2024/img.jpg" used to list every sibling of every segment on EVERY request, so
 * a page showing 3000 thumbnails made 3000 whole-folder listings (quadratic). Now a request is a
 * few map lookups, and the item already carries size and mime type, so no extra per-file queries
 * (isFile/canRead/length/type) are needed either.
 */
private object DirIndex {
    private const val TTL_MS = 5_000L
    private class Listing(val at: Long, val items: ConcurrentHashMap<String, FileItem>)
    private val dirs = ConcurrentHashMap<Uri, Listing>()

    fun clear() = dirs.clear()

    private fun load(context: Context, dir: Uri): Listing? {
        val children = FileUtils.listChildrenSync(context, dir, sort = false) ?: return null
        val map = ConcurrentHashMap<String, FileItem>(children.size * 2 + 8)
        children.forEach { map[it.name] = it }
        return Listing(SystemClock.elapsedRealtime(), map).also { dirs[dir] = it }
    }

    private fun listing(context: Context, dir: Uri, forceFresh: Boolean = false): Listing? {
        val cached = dirs[dir]
        if (cached != null && !forceFresh && SystemClock.elapsedRealtime() - cached.at < TTL_MS) return cached
        return load(context, dir) ?: cached
    }

    fun find(context: Context, dir: Uri, name: String): FileItem? {
        val first = listing(context, dir) ?: return null
        first.items[name]?.let { return it }
        // A miss can just mean the cached listing predates the file: re-read once unless it is brand new.
        if (SystemClock.elapsedRealtime() - first.at < 1_000L) return null
        return listing(context, dir, forceFresh = true)?.items?.get(name)
    }

    fun isTaken(context: Context, dir: Uri, name: String): Boolean =
        listing(context, dir)?.items?.containsKey(name) == true

    fun added(dir: Uri, item: FileItem) { dirs[dir]?.items?.put(item.name, item) }
    fun removed(dir: Uri, name: String) { dirs[dir]?.items?.remove(name) }
}

private data class ResolvedItem(val item: FileItem, val parent: Uri)

// Resolve a browser-relative path without allowing traversal outside the selected root.
// Blocking (content-resolver queries): call from Dispatchers.IO.
private fun resolveItem(context: Context, root: DocumentFile, relativePath: String): ResolvedItem? {
    val parts = relativePath.replace("\\", "/").split('/').filter { it.isNotBlank() && it != "." }
    if (parts.isEmpty() || parts.any { it == ".." }) return null
    var dir = root.uri
    for (i in parts.indices) {
        val item = DirIndex.find(context, dir, parts[i]) ?: return null
        if (i == parts.lastIndex) return ResolvedItem(item, dir)
        if (!item.isDirectory) return null
        dir = item.uri
    }
    return null
}

private fun ensureUploadParent(context: Context, root: DocumentFile, relativePath: String): Pair<DocumentFile, String>? {
    val safe = relativePath.replace("\\", "/").trim('/')
    val parts = safe.split('/').filter { it.isNotBlank() }
    if (parts.isEmpty() || parts.any { it == "." || it == ".." }) return null
    var parent = root
    for (part in parts.dropLast(1)) {
        val existing = DirIndex.find(context, parent.uri, part)?.takeIf { it.isDirectory }
        val next = existing?.let { DocumentFile.fromTreeUri(context, it.uri) } ?: parent.createDirectory(part)?.also {
            DirIndex.added(parent.uri, FileItem(part, 0L, System.currentTimeMillis(), it.uri, isDirectory = true))
        }
        parent = next ?: return null
    }
    return parent to parts.last()
}

/** One scan of all shared folders, plus the JSON for /api/files, serialized once (not per request). */
private class FileListSnapshot(
    val files: List<FileInfo>,
    val zipEntries: List<Pair<String, Uri>>
) {
    val json: String by lazy { Json.encodeToString(FileListResponse.serializer(), FileListResponse(files)) }
    val etag: String by lazy { "\"${json.length}-${json.hashCode()}\"" }
}

/**
 * Caches the recursive file listing and makes concurrent requests share one scan. Walking a big
 * tree is the slowest thing the server does, and the web UI asks for it often.
 *
 * - Uploads, deletes and PUTs call [invalidate]; the next request waits for a fresh scan.
 * - Otherwise, once the snapshot is older than [TTL_MS] it is still returned immediately and
 *   re-scanned in the background, so a request never waits on a scan just because time passed.
 */
private class FileListCache(
    private val context: Context,
    private val roots: List<SharedRootDocument>
) {
    private val mutex = Mutex()
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    @Volatile private var snapshot: FileListSnapshot? = null
    @Volatile private var builtAt = 0L
    @Volatile private var generation = 0
    @Volatile private var refreshing = false

    fun invalidate() {
        generation++
        snapshot = null
    }

    suspend fun get(): FileListSnapshot {
        val current = snapshot
        if (current != null) {
            if (SystemClock.elapsedRealtime() - builtAt >= TTL_MS) refreshInBackground()
            return current
        }
        return mutex.withLock {
            snapshot?.let { return@withLock it }
            scanAndStore() 
        }
    }

    /** Every file as (virtual path, uri), for "download all as zip" without a second scan. */
    suspend fun zipEntries(): List<Pair<String, Uri>> = get().zipEntries

    private fun refreshInBackground() {
        if (refreshing) return
        refreshing = true
        scope.launch {
            try { scanAndStore() } catch (_: Exception) { /* keep serving the old snapshot */ }
            finally { refreshing = false }
        }
    }

    private suspend fun scanAndStore(): FileListSnapshot {
        val startedAt = generation
        val built = build()
        // Don't keep a scan that raced with an upload/delete; the next call rescans.
        if (startedAt == generation) {
            snapshot = built
            builtAt = SystemClock.elapsedRealtime()
        }
        return built
    }

    private suspend fun build(): FileListSnapshot {
        val scanned = coroutineScope {
            roots.map { root -> async { root to FileUtils.walkTree(context, root.document.uri) } }.awaitAll()
        }
        // One formatter for the whole scan instead of one per file.
        val dateFormat = SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.getDefault()).apply {
            timeZone = TimeZone.getDefault()
        }
        val total = scanned.sumOf { it.second.size }
        val files = ArrayList<FileInfo>(total)
        val zipEntries = ArrayList<Pair<String, Uri>>(total)
        scanned.forEach { (root, entries) ->
            entries.forEach { entry ->
                val virtualPath = "${root.name}/${entry.relativePath}"
                files.add(
                    FileInfo(
                        name = virtualPath,
                        size = entry.size,
                        formattedSize = FileUtils.formatFileSize(entry.size),
                        lastModified = dateFormat.format(Date(entry.lastModified)),
                        type = entry.mimeType ?: "unknown",
                        downloadUrl = "/api/download?path=${URLEncoder.encode(virtualPath, "UTF-8")}"
                    )
                )
                zipEntries.add(virtualPath to entry.uri)
            }
        }
        return FileListSnapshot(files, zipEntries)
    }

    private companion object {
        const val TTL_MS = 5_000L
    }
}

private data class SharedRootDocument(val name: String, val document: DocumentFile)

private fun resolveSharedRootPath(
    roots: List<SharedRootDocument>,
    rawPath: String
): Pair<SharedRootDocument, String>? {
    val normalized = rawPath.replace("\\", "/").trimStart('/')
    if (normalized.isBlank()) return null
    val first = normalized.substringBefore('/')
    val exact = roots.firstOrNull { it.name == first }
    if (exact != null) return exact to normalized.substringAfter('/', "")
    // Backwards compatibility for older clients that do not send a root prefix.
    val fallback = roots.singleOrNull() ?: return null
    return fallback to normalized
}

// Media and archives are already compressed: deflating them burns CPU (and battery) for ~0% gain.
private val ALREADY_COMPRESSED = hashSetOf(
    "zip", "rar", "7z", "gz", "xz", "bz2", "apk", "jar",
    "jpg", "jpeg", "png", "gif", "webp", "heic", "heif", "avif",
    "mp3", "m4a", "aac", "ogg", "oga", "opus", "flac", "wma",
    "mp4", "m4v", "mkv", "mov", "webm", "avi", "3gp", "wmv", "pdf"
)

/** Fast deflate for text-like files, no deflate at all for files that are compressed already. */
private fun ZipOutputStream.chooseLevelFor(entryName: String) {
    val ext = entryName.substringAfterLast('.', "").lowercase(Locale.ROOT)
    setLevel(if (ext in ALREADY_COMPRESSED) Deflater.NO_COMPRESSION else Deflater.BEST_SPEED)
}

// --- Shared File Handling Functions ---
suspend fun handleFileDownload(
    call: RoutingCall,
    context: Context,
    baseDocumentFile: DocumentFile,
    fileName: String
) {
    // 1. Locate & validate (map lookups; size and mime type come with the listing)
    val target = withContext(Dispatchers.IO) { resolveItem(context, baseDocumentFile, fileName) }?.item
    if (target == null || target.isDirectory) {
        return call.respond(HttpStatusCode.NotFound, "File not found: $fileName")
    }
    // 2. Determine mime & optional length
    val mime = runCatching { ContentType.parse(target.mimeType ?: ContentType.Application.OctetStream.toString()) }
        .getOrDefault(ContentType.Application.OctetStream)
    val length = target.size.takeIf { it > 0L }

    // 3. Open the Android stream once
    val inputStream = withContext(Dispatchers.IO) {
        try { context.contentResolver.openInputStream(target.uri) } catch (_: Exception) { null }
    } ?: return call.respond(HttpStatusCode.InternalServerError, "Could not open file stream.")

    // 5. Respond with full control over headers & streaming - should be fast.
    try {
        call.respond(object : OutgoingContent.WriteChannelContent() {
            override val contentType: ContentType = mime
            override val contentLength: Long? = length
            override val headers: Headers = headersOf(
                HttpHeaders.ContentDisposition,
                ContentDisposition.Attachment
                    .withParameter(ContentDisposition.Parameters.FileName, fileName)
                    .toString()
            )

            override suspend fun writeTo(channel: ByteWriteChannel) {
                // Stream in a single IO-optimized coroutine
                withContext(Dispatchers.IO) {
                    inputStream.use { stream ->
                        val buffer = ByteArray(256 * 1024) // 256 KB chunks
                        while (true) {
                            val bytesRead = stream.read(buffer)
                            if (bytesRead == -1) break
                            channel.writeFully(buffer, 0, bytesRead)
                        }
                    }
                }
            }
        })
    } catch (e: Exception) {
        logger.e("Error streaming file $fileName")
        call.respond(
            HttpStatusCode.InternalServerError,
            "Error serving file: ${e.localizedMessage}"
        )
    } finally {
        inputStream.close()
    }
}




/**
 * Serves a video inline with HTTP byte-range support. Range requests let browser players
 * start quickly and seek without downloading the entire video first.
 */
suspend fun handleVideoStream(
    call: RoutingCall,
    context: Context,
    baseDocumentFile: DocumentFile,
    fileName: String
) {
    val target = withContext(Dispatchers.IO) { resolveItem(context, baseDocumentFile, fileName) }?.item
    if (target == null || target.isDirectory) {
        call.respond(HttpStatusCode.NotFound, "Media not found: $fileName")
        return
    }

    val totalLength = target.size
    if (totalLength <= 0L) {
        call.respond(HttpStatusCode.UnprocessableEntity, "Video is empty or its size is unavailable.")
        return
    }

    val extension = fileName.substringAfterLast('.', "").lowercase(Locale.ROOT)
    // One byte-range endpoint supports inline video, music and image previews.
    // Byte ranges are important for seeking and for media clients that request partial content.
    val inferredMediaMime = when (extension) {
        "mp4", "m4v" -> "video/mp4"
        "webm" -> if (target.mimeType?.startsWith("audio/", true) == true) "audio/webm" else "video/webm"
        "ogv" -> "video/ogg"
        "ogg", "oga" -> if (target.mimeType?.startsWith("video/", true) == true) "video/ogg" else "audio/ogg"
        "3gp", "3g2" -> if (target.mimeType?.startsWith("audio/", true) == true) "audio/3gpp" else "video/3gpp"
        "mov" -> "video/quicktime"
        "mkv" -> "video/x-matroska"
        "avi" -> "video/x-msvideo"
        "wmv" -> "video/x-ms-wmv"
        "mpeg", "mpg", "mpe", "mpv" -> "video/mpeg"
        "ts", "m2ts", "mts" -> "video/mp2t"
        "flv", "f4v" -> "video/x-flv"
        "mp3" -> "audio/mpeg"
        "m4a" -> "audio/mp4"
        "aac" -> "audio/aac"
        "wav" -> "audio/wav"
        "flac" -> "audio/flac"
        "opus" -> "audio/opus"
        "amr" -> "audio/amr"
        "mid", "midi" -> "audio/midi"
        "jpg", "jpeg" -> "image/jpeg"
        "png" -> "image/png"
        "gif" -> "image/gif"
        "webp" -> "image/webp"
        "avif" -> "image/avif"
        "bmp" -> "image/bmp"
        "svg" -> "image/svg+xml"
        "heic" -> "image/heic"
        "heif" -> "image/heif"
        "tif", "tiff" -> "image/tiff"
        else -> null
    }
    val mime = try {
        val storedMime = target.mimeType?.takeIf {
            it.startsWith("video/", true) || it.startsWith("audio/", true) || it.startsWith("image/", true)
        }
        ContentType.parse(inferredMediaMime ?: storedMime ?: "application/octet-stream")
    } catch (_: Exception) {
        ContentType.Application.OctetStream
    }
    val rangeHeader = call.request.headers[HttpHeaders.Range]
    var start = 0L
    var end = totalLength - 1
    var partial = false

    if (!rangeHeader.isNullOrBlank() && rangeHeader.startsWith("bytes=")) {
        val range = rangeHeader.removePrefix("bytes=").substringBefore(',')
        val parts = range.split('-', limit = 2)
        try {
            if (parts.size != 2) throw IllegalArgumentException("Invalid range")
            if (parts[0].isBlank()) {
                val suffixLength = parts[1].toLong()
                if (suffixLength <= 0) throw IllegalArgumentException("Invalid suffix range")
                start = (totalLength - suffixLength).coerceAtLeast(0L)
            } else {
                start = parts[0].toLong()
                if (parts[1].isNotBlank()) end = parts[1].toLong()
            }
            if (start >= totalLength || start < 0 || end < start) {
                call.response.header(HttpHeaders.ContentRange, "bytes */$totalLength")
                call.respond(HttpStatusCode.RequestedRangeNotSatisfiable, "Requested range is not satisfiable")
                return
            }
            end = end.coerceAtMost(totalLength - 1)
            partial = true
        } catch (_: Exception) {
            call.response.header(HttpHeaders.ContentRange, "bytes */$totalLength")
            call.respond(HttpStatusCode.RequestedRangeNotSatisfiable, "Invalid byte range")
            return
        }
    }

    val responseLength = end - start + 1
    val input = withContext(Dispatchers.IO) {
        try { context.contentResolver.openInputStream(target.uri) } catch (_: Exception) { null }
    }
    if (input == null) {
        call.respond(HttpStatusCode.InternalServerError, "Could not open media.")
        return
    }

    try {
        call.respond(if (partial) HttpStatusCode.PartialContent else HttpStatusCode.OK,
            object : OutgoingContent.WriteChannelContent() {
                override val contentType: ContentType = mime
                override val contentLength: Long = responseLength
                override val status: HttpStatusCode = if (partial) HttpStatusCode.PartialContent else HttpStatusCode.OK
                override val headers: Headers = headersOf(
                    HttpHeaders.AcceptRanges to listOf("bytes"),
                    HttpHeaders.ContentDisposition to listOf(
                        ContentDisposition.Inline
                            .withParameter(ContentDisposition.Parameters.FileName, fileName).toString()
                    ),
                    *if (partial) arrayOf(
                        HttpHeaders.ContentRange to listOf("bytes $start-$end/$totalLength")
                    ) else emptyArray()
                )

                override suspend fun writeTo(channel: ByteWriteChannel) {
                    withContext(Dispatchers.IO) {
                        input.use { stream ->
                            var remainingSkip = start
                            while (remainingSkip > 0) {
                                val skipped = stream.skip(remainingSkip)
                                if (skipped <= 0) {
                                    if (stream.read() == -1) break
                                    remainingSkip--
                                } else remainingSkip -= skipped
                            }
                            val buffer = ByteArray(128 * 1024)
                            var remaining = responseLength
                            while (remaining > 0) {
                                val read = stream.read(buffer, 0, minOf(buffer.size.toLong(), remaining).toInt())
                                if (read < 0) break
                                channel.writeFully(buffer, 0, read)
                                remaining -= read
                            }
                        }
                    }
                }
            })
    } catch (e: Exception) {
        logger.e(e, "Error streaming media $fileName")
    } finally {
        input.close()
    }
}


suspend fun handleFileUpload(
    context: Context,
    baseDocumentFile: DocumentFile,
    originalFileName: String,
    byteReadChannelProvider: suspend () -> ByteReadChannel,
    notifyService: () -> Unit
): Pair<String?, String?> {

    // Preserve folder-relative paths from browser directory uploads while blocking traversal.
    val destination = ensureUploadParent(context, baseDocumentFile, originalFileName)
        ?: return null to "Invalid file path."
    val parentDir = destination.first
    val requestedName = destination.second.replace(Regex("[\\x00-\\x1F]"), "_")
    val nameWithoutExt = requestedName.substringBeforeLast('.', requestedName)
    val extension = requestedName.substringAfterLast('.', "")
    val uniqueFileName = FileUtils.generateUniqueFileName(
        parentDir, nameWithoutExt, extension, context = context,
        isTaken = { candidate -> DirIndex.isTaken(context, parentDir.uri, candidate) }
    )
    val effectiveMimeType = ContentType.Application.OctetStream.toString()
    val newFileDoc = parentDir.createFile(effectiveMimeType, uniqueFileName)
    if (newFileDoc == null || !newFileDoc.canWrite()) {
        logger.e("Failed to create document file for upload: $requestedName")
        return null to "Failed to create file."
    }
    // 5) Stream upload with a buffer
    try {
        val byteReadChannel = byteReadChannelProvider()

        context.contentResolver.openOutputStream(newFileDoc.uri)?.use { outputStream ->
            val channel = Channels.newChannel(outputStream)
            byteReadChannel.copyTo(channel)
        } ?: throw Exception("Cannot open output stream for ${newFileDoc.uri}")

        // Keep the folder cache right (correct size) so the new file can be downloaded/streamed at once
        DirIndex.added(
            parentDir.uri,
            FileItem(uniqueFileName, newFileDoc.length(), System.currentTimeMillis(), newFileDoc.uri)
        )
        logger.i("File '$uniqueFileName' uploaded successfully.")
        notifyService()
        return uniqueFileName to null
    } catch (e: Exception) {
        newFileDoc.delete() // Clean up
        logger.e("Error during file upload: $uniqueFileName")
        return null to e.localizedMessage
    }
}

fun handleFileDelete(
    context: Context,
    baseDocumentFile: DocumentFile,
    fileName: String,
    notifyService: () -> Unit
): Pair<Boolean, String?> {

    val resolved = resolveItem(context, baseDocumentFile, fileName)
    if (resolved == null) {
        return false to "File not found: $fileName"
    }
    val fileToDeleteDoc = DocumentFile.fromSingleUri(context, resolved.item.uri)
    return if (fileToDeleteDoc?.delete() == true) {
        DirIndex.removed(resolved.parent, resolved.item.name)
        logger.i("File deleted successfully: $fileName")
        notifyService()
        true to null
    } else {
        logger.e("Failed to delete file: $fileName")
        false to "Failed to delete file: $fileName"
    }
}
suspend fun handleZipDownload(
    call: RoutingCall,
    context: Context,
    baseDocumentFile: DocumentFile,
    requestedFileNames: List<String>?
) {
    val allFiles = baseDocumentFile.listFiles().filter { it.isFile && it.canRead() }

    // Logic: If requestedFileNames is null or empty, take everything.
    // Otherwise, filter allFiles to match the names in requestedFileNames.
    val filesToZip = if (requestedFileNames.isNullOrEmpty()) {
        allFiles
    } else {
        allFiles.filter { it.name in requestedFileNames }
    }

    if (filesToZip.isEmpty()) {
        return call.respondText(
            text = "No files found to zip",
            status = HttpStatusCode.UnprocessableEntity
        )

    }

    val zipFileName = "transfer_${SimpleDateFormat("yyyyMMdd_HHmmss", Locale.getDefault()).format(Date())}.zip"

    try {
        call.respond(object : OutgoingContent.WriteChannelContent() {
            override val contentType: ContentType = ContentType.Application.Zip
            override val headers: Headers = headersOf(
                HttpHeaders.ContentDisposition,
                ContentDisposition.Attachment.withParameter(
                    ContentDisposition.Parameters.FileName,
                    zipFileName
                ).toString()
            )

            override suspend fun writeTo(channel: ByteWriteChannel) {
                withContext(Dispatchers.IO) {
                    val outputStream: OutputStream = BufferedOutputStream(channel.toOutputStream(), 64 * 1024)
                    ZipOutputStream(outputStream).use { zipOut ->
                        val buffer = ByteArray(256 * 1024)
                        for (file in filesToZip) {
                            val name = file.name ?: continue
                            zipOut.chooseLevelFor(name)
                            zipOut.putNextEntry(ZipEntry(name))
                            context.contentResolver.openInputStream(file.uri)?.use { input ->
                                var read: Int
                                while (input.read(buffer).also { read = it } != -1) {
                                    zipOut.write(buffer, 0, read)
                                }
                            }
                            zipOut.closeEntry()
                        }
                    }
                }
            }
        })
    } catch (e: Exception) {
        logger.e(e, "Error zipping files")
        if (!call.response.isCommitted) {
            call.respond(HttpStatusCode.InternalServerError, "Zip Error: ${e.localizedMessage}")
        }
    }
}

private suspend fun handleZipDownloadForRoots(
    call: RoutingCall,
    context: Context,
    roots: List<SharedRootDocument>,
    requestedPaths: List<String>?,
    allEntries: suspend () -> List<Pair<String, Uri>>
) {
    // Entries carry just the URI to stream from, so no per-file DocumentFile queries are needed.
    val filesToZip = mutableListOf<Pair<String, Uri>>()
    if (requestedPaths.isNullOrEmpty()) {
        filesToZip.addAll(allEntries())   // reuses the cached scan instead of walking the tree again
    } else {
        withContext(Dispatchers.IO) {
            requestedPaths.forEach { path ->
                val resolved = resolveSharedRootPath(roots, path) ?: return@forEach
                val found = resolveItem(context, resolved.first.document, resolved.second)?.item
                if (found != null && !found.isDirectory) filesToZip.add(path to found.uri)
            }
        }
    }
    if (filesToZip.isEmpty()) {
        call.respondText("No files found to zip", status = HttpStatusCode.UnprocessableEntity)
        return
    }
    val zipFileName = "transfer_${SimpleDateFormat("yyyyMMdd_HHmmss", Locale.getDefault()).format(Date())}.zip"
    try {
        call.respond(object : OutgoingContent.WriteChannelContent() {
            override val contentType: ContentType = ContentType.Application.Zip
            override val headers: Headers = headersOf(
                HttpHeaders.ContentDisposition,
                ContentDisposition.Attachment.withParameter(ContentDisposition.Parameters.FileName, zipFileName).toString()
            )
            override suspend fun writeTo(channel: ByteWriteChannel) {
                withContext(Dispatchers.IO) {
                    ZipOutputStream(BufferedOutputStream(channel.toOutputStream(), 64 * 1024)).use { zipOut ->
                        val buffer = ByteArray(256 * 1024)
                        filesToZip.forEach { (entryName, fileUri) ->
                            zipOut.chooseLevelFor(entryName)
                            zipOut.putNextEntry(ZipEntry(entryName))
                            context.contentResolver.openInputStream(fileUri)?.use { input ->
                                while (true) {
                                    val count = input.read(buffer)
                                    if (count < 0) break
                                    zipOut.write(buffer, 0, count)
                                }
                            }
                            zipOut.closeEntry()
                        }
                    }
                }
            }
        })
    } catch (e: Exception) {
        logger.e(e, "Error zipping shared folders")
        if (!call.response.isCommitted) call.respond(HttpStatusCode.InternalServerError, "Zip Error: ${e.localizedMessage}")
    }
}

// --- Ktor Application Module ---
fun Application.ktorServer(
    context: Context,
    serviceProviderLambda: () -> FileServerService?,
    sharedDirUris: List<Uri>
) {
    val applicationContext = context
    attributes.put(KEY_SERVICE_PROVIDER, serviceProviderLambda)
    val fileServerService = serviceProviderLambda()
    if (fileServerService == null) {
        log.error("FileServerService is null in Ktor module. Server might not function correctly.")
        return
    }
    val sharedRoots = SharedFolderStore.entries(applicationContext)
        .filter { entry -> sharedDirUris.contains(entry.uri) }
        .mapNotNull { entry ->
            val document = DocumentFile.fromTreeUri(applicationContext, entry.uri)
            if (document != null && document.isDirectory && document.canRead()) {
                SharedRootDocument(entry.name, document)
            } else null
        }
    if (sharedRoots.isEmpty()) {
        log.error("No accessible shared directories were supplied to Ktor.")
        return
    }
    val baseDocumentFile = sharedRoots.first().document
    DirIndex.clear()
    val fileListCache = FileListCache(applicationContext, sharedRoots)
    val onFilesChanged = {
        fileServerService.notifyFilePushed()
        fileListCache.invalidate()
    }

    // Install Plugins
    install(CurlDetectorPlugin)
    install(CallLogging)
    install(StatusPages) {
        exception<Throwable> { call, cause ->
            logger.e("Unhandled error: ${cause.localizedMessage}")
            call.respondText(
                text = "500: ${cause.localizedMessage}",
                status = HttpStatusCode.InternalServerError
            )
        }
        status(HttpStatusCode.NotFound) { call, status ->
            call.respondText(text = "404: Page Not Found", status = status)
        }
    }
    install(CORS) {
        allowMethod(HttpMethod.Options)
        allowMethod(HttpMethod.Get)
        allowMethod(HttpMethod.Post)
        allowMethod(HttpMethod.Put)
        allowMethod(HttpMethod.Delete)
        allowHeader(HttpHeaders.ContentType)
        allowHeader(HttpHeaders.Authorization)
        allowHeader("X-File-Name")
        anyHost()
        allowCredentials = true
    }
    install(Authentication) {
        basic("auth-basic") {
            realm = applicationContext.getString(R.string.app_name)
            validate { credentials ->
                if (fileServerService.isPasswordProtectionEnabled()) {
                    if (fileServerService.checkPassword(credentials.password)) {
                        UserIdPrincipal(credentials.name)
                    } else {
                        null
                    }
                } else {
                    UserIdPrincipal(credentials.name)
                }
            }
        }
    }
    install(IpAddressApprovalPlugin)
    install(ContentNegotiation) { json() }

    // Routing
    routing {
        staticResources("/assets", "assets") {
            preCompressed(CompressedFileType.GZIP)
            default("index.html")
        }

        authenticate("auth-basic", optional = !fileServerService.isPasswordProtectionEnabled()) {
            get("/") {
                val isCurl = call.attributes.getOrNull(IsCurlRequestKey) == true
                if (isCurl) {
                    val fileNames = withContext(Dispatchers.IO) {
                        FileUtils.listChildrenSync(applicationContext, baseDocumentFile.uri, sort = false)
                            .orEmpty()
                            .filter { !it.isDirectory }
                            .joinToString("\n") { it.name }
                    }
                    call.respondText(fileNames, ContentType.Text.Plain)
                    return@get
                }
                val resource = call.resolveResource("index.html", "assets")
                if (resource != null) {
                    call.respond(resource)
                } else {
                    call.respond(
                        HttpStatusCode.NotFound,
                        "UI not found (index.html missing in assets)."
                    )
                }
            }

            route("/api") {
                get("/roots") {
                    call.respond(sharedRoots.map { SharedRootInfo(it.name) })
                }

                get("/ping") {
                    call.respondText("pong")
                }

                get("/connected-users") {
                    val clients = ConnectedClients.active()
                    call.respond(ConnectedUsersResponse(clients.count { !it.isBlocked }, clients))
                }

                post("/connected-users/access") {
                    val request = call.receive<SetUserAccessRequest>()
                    val ip = request.ip.trim()
                    if (ConnectedClients.active().none { it.ip == ip }) {
                        call.respond(HttpStatusCode.NotFound, ErrorResponse("This device is no longer listed."))
                    } else if (ConnectedClients.setBlocked(ip, request.blocked)) {
                        if (request.blocked) fileServerService.revokeIpApproval(ip)
                        call.respond(SuccessResponse(if (request.blocked) "Device access blocked." else "Device access allowed."))
                    } else {
                        call.respond(HttpStatusCode.BadRequest, ErrorResponse("Unable to update device access."))
                    }
                }

                get("/files") {
                    try {
                        val snapshot = fileListCache.get()
                        logger.d("Files list: ${snapshot.files.size} files")
                        // Pre-serialized JSON + ETag: unchanged polls cost a 304 instead of re-encoding the list
                        call.response.header(HttpHeaders.ETag, snapshot.etag)
                        call.response.header(HttpHeaders.CacheControl, "no-cache")
                        if (call.request.headers[HttpHeaders.IfNoneMatch] == snapshot.etag) {
                            call.respond(HttpStatusCode.NotModified)
                        } else {
                            call.respondText(snapshot.json, ContentType.Application.Json)
                        }
                    } catch (e: Exception) {
                        logger.e("Error listing files")
                        call.respond(
                            HttpStatusCode.InternalServerError,
                            ErrorResponse("Error listing files: ${e.localizedMessage}")
                        )
                    }
                }

                get("/download") {
                    val path = call.request.queryParameters["path"] ?: ""
                    val resolved = resolveSharedRootPath(sharedRoots, path)
                    if (resolved == null) call.respond(HttpStatusCode.BadRequest, "Invalid shared folder path.")
                    else handleFileDownload(call, applicationContext, resolved.first.document, resolved.second)
                }
                get("/stream") {
                    val path = call.request.queryParameters["path"] ?: ""
                    val resolved = resolveSharedRootPath(sharedRoots, path)
                    if (resolved == null) call.respond(HttpStatusCode.BadRequest, "Invalid shared folder path.")
                    else handleVideoStream(call, applicationContext, resolved.first.document, resolved.second)
                }

                get("/download/{fileNameEncoded}") {
                    val fileNameEncoded = call.parameters["fileNameEncoded"] ?: run {
                        call.respond(HttpStatusCode.BadRequest, "File name missing.")
                        return@get
                    }
                    handleFileDownload(call, applicationContext, baseDocumentFile, fileNameEncoded)
                }
                get("/stream/{fileNameEncoded}") {
                    val fileNameEncoded = call.parameters["fileNameEncoded"] ?: run {
                        call.respond(HttpStatusCode.BadRequest, "File name missing.")
                        return@get
                    }
                    handleVideoStream(call, applicationContext, baseDocumentFile, fileNameEncoded)
                }
                get("/zip") {
                    handleZipDownloadForRoots(call, applicationContext, sharedRoots, null, fileListCache::zipEntries)
                }
                post("/zip") {
                    val files = call.receiveParameters().getAll("f")
                    handleZipDownloadForRoots(call, applicationContext, sharedRoots, files, fileListCache::zipEntries)
                }


                post("/upload") {
                    var filesUploadedCount = 0
                    val uploadedFileNames = mutableListOf<String>()
                    try {
                        val multipart = call.receiveMultipart(formFieldLimit = Long.MAX_VALUE) // allow more then 50MB (#3)
                        multipart.forEachPart { part ->
                            when (part) {
                                is PartData.FileItem -> {
                                    val originalFileName = part.originalFileName ?: "uploaded_file"
                                    logger.d("Receiving file: $originalFileName")
                                    val resolved = resolveSharedRootPath(sharedRoots, originalFileName)
                                    val (fileName, error) = if (resolved == null || resolved.second.isBlank()) {
                                        null to "Shared folder not found in upload path."
                                    } else {
                                        handleFileUpload(
                                            context = applicationContext,
                                            baseDocumentFile = resolved.first.document,
                                            originalFileName = resolved.second,
                                            byteReadChannelProvider = { part.provider() },
                                            notifyService = onFilesChanged
                                        )
                                    }
                                    if (fileName != null) {
                                        uploadedFileNames.add("${resolved!!.first.name}/$fileName")
                                        filesUploadedCount++
                                    } else {
                                        logger.e("Upload failed for $originalFileName: $error")
                                    }
                                }

                                is PartData.FormItem -> {
                                    logger.d("Form item: ${part.name} = ${part.value}")
                                }

                                else -> {}
                            }
                            part.dispose()
                        }
                        if (filesUploadedCount > 0) {
                            call.respondText(
                                "Successfully uploaded: ${
                                    uploadedFileNames.joinToString(
                                        ", "
                                    )
                                }"
                            )
                        } else {
                            call.respond(
                                HttpStatusCode.BadRequest,
                                "No files were uploaded or upload failed."
                            )
                        }
                    } catch (e: Exception) {
                        logger.e("Exception during file upload")
                        call.respond(
                            HttpStatusCode.InternalServerError,
                            "Upload error: ${e.localizedMessage}"
                        )
                    }
                }

                post("/delete") {
                    try {
                        val requestBody = call.receiveText()
                        val jsonObject = JSONObject(requestBody)
                        val fileNameToDelete = jsonObject.optString("filename", "")
                        if (fileNameToDelete.isEmpty()) {
                            call.respond(
                                HttpStatusCode.BadRequest,
                                ErrorResponse("Filename not provided.")
                            )
                            return@post
                        }
                        val resolved = resolveSharedRootPath(sharedRoots, fileNameToDelete)
                        if (resolved == null || resolved.second.isBlank()) {
                            call.respond(HttpStatusCode.BadRequest, ErrorResponse("Invalid shared folder path."))
                            return@post
                        }
                        val (success, error) = withContext(Dispatchers.IO) {
                            handleFileDelete(
                                context = applicationContext,
                                baseDocumentFile = resolved.first.document,
                                fileName = resolved.second,
                                notifyService = onFilesChanged
                            )
                        }
                        if (success) {
                            call.respond(
                                HttpStatusCode.OK,
                                SuccessResponse("File '$fileNameToDelete' deleted.")
                            )
                        } else {
                            call.respond(
                                HttpStatusCode.InternalServerError,
                                ErrorResponse(error ?: "Failed to delete file.")
                            )
                        }
                    } catch (e: Exception) {
                        logger.e(e,"Error processing delete request")
                        call.respond(
                            HttpStatusCode.InternalServerError,
                            ErrorResponse("Server error during delete: ${e.localizedMessage}")
                        )
                    }
                }
            }

            // HTTP Interface
            put("/{fileName}") {
                val fileName = call.parameters["fileName"] ?: run {
                    call.respond(HttpStatusCode.BadRequest, "Filename missing in path for PUT.")
                    return@put
                }
                val resolved = resolveSharedRootPath(sharedRoots, fileName)
                if (resolved == null || resolved.second.isBlank()) {
                    call.respond(HttpStatusCode.BadRequest, "Invalid shared folder path.")
                    return@put
                }
                withContext(Dispatchers.IO) {
                    val existing = resolveItem(applicationContext, resolved.first.document, resolved.second)
                    if (existing != null && DocumentFile.fromSingleUri(applicationContext, existing.item.uri)?.delete() == true) {
                        DirIndex.removed(existing.parent, existing.item.name)
                    }
                }

                val (uploadedFileName, error) = handleFileUpload(
                    context = applicationContext,
                    baseDocumentFile = resolved.first.document,
                    originalFileName = resolved.second,
                    byteReadChannelProvider = { call.receiveChannel() },
                    notifyService = onFilesChanged
                )
                if (uploadedFileName != null) {
                    call.respond(
                        HttpStatusCode.Created,
                        "File '$uploadedFileName' uploaded via PUT."
                    )
                } else {
                    call.respond(
                        HttpStatusCode.InternalServerError,
                        "Error during PUT upload: $error"
                    )
                }
            }

            get("/{fileName}") {
                val fileNameEncoded = call.parameters["fileName"] ?: run {
                    call.respond(HttpStatusCode.BadRequest, "Filename missing in path.")
                    return@get
                }
                val resolved = resolveSharedRootPath(sharedRoots, fileNameEncoded)
                if (resolved == null) call.respond(HttpStatusCode.BadRequest, "Invalid shared folder path.")
                else handleFileDownload(call, applicationContext, resolved.first.document, resolved.second)
            }

            delete("/{fileName}") {
                val fileName = call.parameters["fileName"] ?: run {
                    call.respond(HttpStatusCode.BadRequest, "Filename missing in path.")
                    return@delete
                }
                val resolved = resolveSharedRootPath(sharedRoots, fileName)
                if (resolved == null || resolved.second.isBlank()) {
                    call.respond(HttpStatusCode.BadRequest, "Invalid shared folder path.")
                    return@delete
                }
                val (success, error) = withContext(Dispatchers.IO) {
                    handleFileDelete(
                        context = applicationContext,
                        baseDocumentFile = resolved.first.document,
                        fileName = resolved.second,
                        notifyService = onFilesChanged
                    )
                }
                if (success) {
                    call.respondText("File '$fileName' deleted.", status = HttpStatusCode.OK)
                } else {
                    call.respondText(
                        "Error: ${error ?: "Could not delete file '$fileName'."}",
                        status = HttpStatusCode.InternalServerError
                    )
                }
            }
        }
    }
}

// --- Serializable Data Classes ---
@Serializable
data class SharedRootInfo(val name: String)

@Serializable
data class FileInfo(
    val name: String,
    val size: Long,
    val formattedSize: String,
    val lastModified: String,
    val type: String,
    val downloadUrl: String
)

@Serializable
data class ConnectedClientInfo(val ip: String, val deviceName: String, val isBlocked: Boolean = false)

@Serializable
data class ConnectedUsersResponse(val count: Int, val clients: List<ConnectedClientInfo>)

@Serializable
data class SetUserAccessRequest(val ip: String, val blocked: Boolean)

@Serializable
data class FileListResponse(val files: List<FileInfo>)

@Serializable
data class ErrorResponse(val error: String)

@Serializable
data class SuccessResponse(val message: String)