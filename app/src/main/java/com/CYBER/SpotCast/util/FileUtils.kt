package com.cyber.spotcast.util

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import androidx.core.content.edit
import androidx.documentfile.provider.DocumentFile
import java.text.DecimalFormatSymbols
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext

object FileUtils {
    fun getFileName(context: Context, uri: Uri): String? {
        var name: String? = null
        if (uri.scheme == "content") {
            val cursor = context.contentResolver.query(uri, null, null, null, null)
            cursor?.use {
                if (it.moveToFirst()) {
                    val nameIndex = it.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (nameIndex != -1) {
                        name = it.getString(nameIndex)
                    }
                }
            }
        }
        if (name == null) {
            name = uri.path
            val cut = name?.lastIndexOf('/')
            if (cut != -1 && cut != null) {
                name = name?.substring(cut + 1)
            }
        }
        return name ?: "unknown_file"
    }

    /**
     * [context] is optional but strongly recommended: with it the folder is listed once with a
     * single query and names are checked in memory. Without it every candidate name goes through
     * DocumentFile.findFile(), which costs one content-resolver query per file in the folder.
     */
    suspend fun generateUniqueFileName(
        docDir: DocumentFile,
        name: String,
        extension: String,
        startFromOne: Boolean = false,
        context: Context? = null,
        isTaken: ((String) -> Boolean)? = null
    ): String = withContext(Dispatchers.IO) {
        // "name.ext", or just "name" when the file has no extension
        fun build(base: String) = if (extension.isEmpty()) base else "$base.$extension"

        // [isTaken] lets a caller that already knows the folder's names (a batch upload, the web
        // server's folder cache) skip listing the folder again for every single file.
        val taken: Set<String>? = if (isTaken != null) null else context?.let { ctx ->
            listChildrenSync(ctx, docDir.uri, sort = false)?.mapTo(HashSet()) { it.name }
        }
        fun exists(candidate: String): Boolean = when {
            isTaken != null -> isTaken(candidate)
            taken != null -> candidate in taken
            else -> docDir.findFile(candidate) != null
        }

        // If we're not starting from 1, try the plain name first:
        if (!startFromOne) {
            val plainName = build(name)
            if (!exists(plainName)) return@withContext plainName
        }
        var count = if (startFromOne) 1 else 2
        var candidate: String

        do {
            candidate = build("${name}_$count")
            count++
        } while (exists(candidate))

        return@withContext candidate
    }

    /** Names already used in a folder, from a single query. Empty if the folder can't be read. */
    fun existingNames(context: Context, dirUri: Uri): MutableSet<String> =
        listChildrenSync(context, dirUri, sort = false)?.mapTo(HashSet()) { it.name } ?: HashSet()

    /**
     * Lists the children of a SAF directory (a tree URI or a document URI inside a tree) with a
     * single content-resolver query instead of 4+ queries per file, which is what
     * DocumentFile.listFiles() + name()/length()/... costs.
     * Folders come first, then files, both sorted by name (unless [sort] is false, which is
     * cheaper when the caller does not care about order). Returns null if the folder can't be read.
     */
    suspend fun listChildren(context: Context, dirUri: Uri, sort: Boolean = true): List<FileItem>? =
        withContext(Dispatchers.IO) { listChildrenSync(context, dirUri, sort) }

    /** Blocking version of [listChildren]; call it from a background thread. */
    fun listChildrenSync(context: Context, dirUri: Uri, sort: Boolean = true): List<FileItem>? {
        return try {
            val parentId = if (DocumentsContract.isDocumentUri(context, dirUri)) {
                DocumentsContract.getDocumentId(dirUri)
            } else {
                DocumentsContract.getTreeDocumentId(dirUri)
            }
            val childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(dirUri, parentId)
            val projection = arrayOf(
                DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                DocumentsContract.Document.COLUMN_SIZE,
                DocumentsContract.Document.COLUMN_LAST_MODIFIED,
                DocumentsContract.Document.COLUMN_MIME_TYPE
            )
            val items = ArrayList<FileItem>()
            val cursor = context.contentResolver.query(childrenUri, projection, null, null, null)
                ?: return null
            cursor.use {
                while (it.moveToNext()) {
                    val id = it.getString(0) ?: continue
                    val name = it.getString(1) ?: continue
                    val mime = it.getString(4)
                    val isDir = mime == DocumentsContract.Document.MIME_TYPE_DIR
                    items.add(
                        FileItem(
                            name = name,
                            size = if (isDir) 0L else it.getLong(2),
                            lastModified = it.getLong(3),
                            uri = DocumentsContract.buildDocumentUriUsingTree(dirUri, id),
                            isDirectory = isDir,
                            mimeType = if (isDir) null else mime
                        )
                    )
                }
            }
            if (!sort) items else items.sortedWith(
                compareByDescending<FileItem> { it.isDirectory }
                    .thenBy(String.CASE_INSENSITIVE_ORDER) { it.name }
            )
        } catch (e: Exception) {
            null
        }
    }

    /** One file found by [walkTree]; [relativePath] uses '/' and has no leading slash. */
    data class TreeEntry(
        val relativePath: String,
        val uri: Uri,
        val size: Long,
        val lastModified: Long,
        val mimeType: String?
    )

    /**
     * Collects every file below [rootUri] (recursively) with one query per folder, running a few
     * folder queries in parallel. This replaces DocumentFile.listFiles() recursion, which needs
     * roughly 7 queries per file and runs them one after another.
     */
    suspend fun walkTree(context: Context, rootUri: Uri, parallelism: Int = 6): List<TreeEntry> {
        val gate = Semaphore(parallelism)

        suspend fun walk(dirUri: Uri, prefix: String): List<TreeEntry> {
            // Hold a permit only while querying so nested folders can never starve each other.
            val children = gate.withPermit { listChildren(context, dirUri, sort = false) }
                ?: return emptyList()
            val files = children.filter { !it.isDirectory }.map {
                TreeEntry(prefix + it.name, it.uri, it.size, it.lastModified, it.mimeType)
            }
            val folders = children.filter { it.isDirectory }
            if (folders.isEmpty()) return files
            val nested = coroutineScope {
                folders.map { dir -> async { walk(dir.uri, "$prefix${dir.name}/") } }.awaitAll()
            }
            return files + nested.flatten()
        }
        return walk(rootUri, "")
    }

    /** Finds one child by exact name with a single query (instead of DocumentFile.findFile). */
    fun findChildSync(context: Context, dirUri: Uri, name: String): FileItem? =
        listChildrenSync(context, dirUri, sort = false)?.firstOrNull { it.name == name }

    suspend fun copyUriToAppDir(
        context: Context,
        sourceUri: Uri,
        destinationDirUri: Uri,
        filename: String,
        takenNames: MutableSet<String>? = null
    ): DocumentFile? = withContext(Dispatchers.IO){
        val resolver = context.contentResolver
        val docDir = DocumentFile.fromTreeUri(context, destinationDirUri) ?: return@withContext null

        val nameWithoutExt = filename.substringBeforeLast(".")
        val ext = filename.substringAfterLast(".", "")


        // Check if file exists, if so, create a unique name
        // Callers copying a batch pass one shared set so the folder is listed once, not once per file
        val finalFileName = generateUniqueFileName(
            docDir, nameWithoutExt, ext, context = context,
            isTaken = takenNames?.let { set -> { candidate: String -> candidate in set } }
        )


        val mimeType = resolver.getType(sourceUri) ?: "application/octet-stream"
        val newFile = docDir.createFile(mimeType, finalFileName) ?: return@withContext null
        takenNames?.add(finalFileName)

        try {
            resolver.openInputStream(sourceUri)?.use { inputStream ->
                resolver.openOutputStream(newFile.uri)?.use { outputStream ->
                    inputStream.copyTo(outputStream, 256 * 1024)   // default is 8 KB: far too many IPC writes
                    return@withContext newFile
                }
            }
        } catch (e: Exception) {
            e.printStackTrace()
            newFile.delete() // Clean up partially created file
        }
        return@withContext null
    }

    suspend fun createTextFileInDir(
        context: Context,
        dirUri: Uri,
        name: String,
        ext: String,
        content: String
    ): DocumentFile? = withContext(Dispatchers.IO) {
        val docDir = DocumentFile.fromTreeUri(context, dirUri) ?: return@withContext null
        val fileName = generateUniqueFileName(docDir, name, ext, true, context)

        val targetFile = docDir.createFile("text/plain", fileName) ?: return@withContext null
        try {
            context.contentResolver.openOutputStream(targetFile.uri)?.use { outputStream ->
                outputStream.writer().use { it.write(content) }
                return@withContext targetFile
            }
        } catch (e: Exception) {
            e.printStackTrace()
            targetFile.delete()
        }
        return@withContext null
    }

    fun persistUriPermission(context: Context, uri: Uri) {
        val contentResolver = context.contentResolver
        val takeFlags: Int = Intent.FLAG_GRANT_READ_URI_PERMISSION or
                Intent.FLAG_GRANT_WRITE_URI_PERMISSION
        contentResolver.takePersistableUriPermission(uri, takeFlags)

        // Store the URI string for later use
        val prefs = context.getSharedPreferences(Constants.SHARED_PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit { putString(Constants.EXTRA_FOLDER_URI, uri.toString()) }
    }

    fun isUriPermissionPersisted(context: Context, uri: Uri): Boolean {
        val persistedUriPermissions = context.contentResolver.persistedUriPermissions
        return persistedUriPermissions.any { it.uri == uri && it.isReadPermission && it.isWritePermission }
    }

    fun clearPersistedUri(context: Context) {
        val prefs = context.getSharedPreferences(Constants.SHARED_PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit { remove(Constants.EXTRA_FOLDER_URI) }
    }

    private val sizeUnits = arrayOf("B", "KB", "MB", "GB", "TB")
    private val decimalSeparator: Char by lazy { DecimalFormatSymbols.getInstance().decimalSeparator }

    /** Same output as String.format("%.1f %s"), without a Formatter per call (it runs once per file). */
    fun formatFileSize(size: Long): String {
        if (size <= 0) return "0 B"
        var value = size.toDouble()
        var unit = 0
        while (value >= 1024.0 && unit < sizeUnits.lastIndex) { value /= 1024.0; unit++ }
        val tenths = Math.round(value * 10.0)
        return "${tenths / 10}$decimalSeparator${tenths % 10} ${sizeUnits[unit]}"
    }

    fun canWriteToUri(context: Context, uri: Uri): Boolean {
        val docFile = DocumentFile.fromTreeUri(context, uri) // Or fromSingleUri if it's not a tree
        return docFile?.canWrite() == true
    }

}