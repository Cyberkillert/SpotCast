package com.cyber.spotcast.ui

import android.app.Application
import android.content.ClipboardManager
import android.content.Context
import android.net.Uri
import android.util.LruCache
import androidx.annotation.StringRes
import androidx.documentfile.provider.DocumentFile
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.LiveData
import androidx.lifecycle.MutableLiveData
import androidx.lifecycle.viewModelScope
import com.cyber.spotcast.R
import com.cyber.spotcast.server.ConnectedClientInfo
import com.cyber.spotcast.server.ConnectedClients
import com.cyber.spotcast.util.FileItem
import com.cyber.spotcast.util.FileUtils
import com.cyber.spotcast.util.SharedFolderStore
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** One step of the folder trail. [uri] is null for the virtual "Shared folders" entry. */
data class Crumb(val name: String, val uri: Uri?)

/**
 * Holds what MainActivity shows: the shared folders, which folder is currently open, and its
 * contents. With one shared folder the app opens straight into it; with several, the top level
 * is a virtual list of all shared folders. Every folder can be opened to browse its sub-folders.
 */
class MainViewModel(application: Application) : AndroidViewModel(application) {

    private val app: Application get() = getApplication()

    // ---- exposed state ------------------------------------------------------------------

    private val _files = MutableLiveData<List<FileItem>>(emptyList())
    val files: LiveData<List<FileItem>> = _files

    /** The primary shared folder (used to start the server). No value until first load. */
    private val _selectedFolderUri = MutableLiveData<Uri?>()
    val selectedFolderUri: LiveData<Uri?> = _selectedFolderUri

    private val _breadcrumbs = MutableLiveData<List<Crumb>>(emptyList())
    val breadcrumbs: LiveData<List<Crumb>> = _breadcrumbs

    /** The folder being shown, or null while the virtual "Shared folders" list is open. */
    private val _currentFolderUri = MutableLiveData<Uri?>(null)
    val currentFolderUri: LiveData<Uri?> = _currentFolderUri

    private val _loading = MutableLiveData(false)
    val loading: LiveData<Boolean> = _loading

    private val _connectedUsers = MutableLiveData<List<ConnectedClientInfo>>(emptyList())
    val connectedUsers: LiveData<List<ConnectedClientInfo>> = _connectedUsers

    private val _messages = Channel<String>(Channel.BUFFERED)
    /** One-shot user messages (shown as snackbars). */
    val messages: Flow<String> = _messages.receiveAsFlow()

    /** The folder the server was last auto-started for; survives rotation so Stop sticks. */
    var serverStartedFor: Uri? = null

    // ---- private state (main thread only) ---------------------------------------------------

    private var rootEntries: List<SharedFolderStore.Entry> = emptyList()
    private var path: List<Crumb> = emptyList()
    private var rootsLoaded = false
    private var listJob: Job? = null
    private var listing = false
    private var workCount = 0
    private var scheduledRefresh: Job? = null

    /** Last listing of recently opened folders: shown instantly while the fresh one loads. */
    private val dirCache = LruCache<Uri, List<FileItem>>(24)

    init {
        checkSharedFolderUri()
    }

    // ---- connected users --------------------------------------------------------------------

    fun refreshConnectedUsers() {
        val active = ConnectedClients.active()
        if (_connectedUsers.value != active) _connectedUsers.value = active
    }

    fun setUserAccessBlocked(ip: String, blocked: Boolean) {
        ConnectedClients.setBlocked(ip, blocked)
        refreshConnectedUsers()
    }

    // ---- shared folders / navigation --------------------------------------------------------

    /** Re-reads the shared folders from preferences (call from onResume) and refreshes the list. */
    fun checkSharedFolderUri() {
        viewModelScope.launch {
            val entries = withContext(Dispatchers.IO) { SharedFolderStore.entries(app) }
            applyRoots(entries)
        }
    }

    private fun applyRoots(entries: List<SharedFolderStore.Entry>) {
        rootEntries = entries
        val primary = entries.firstOrNull()?.uri
        if (!rootsLoaded || _selectedFolderUri.value != primary) _selectedFolderUri.value = primary
        rootsLoaded = true

        // Drop a trail whose shared folder was removed; auto-open when there is only one.
        var newPath = path
        if (newPath.isNotEmpty() && entries.none { it.uri == newPath.first().uri }) newPath = emptyList()
        if (newPath.isEmpty() && entries.size == 1) {
            newPath = listOf(Crumb(entries[0].name, entries[0].uri))
        }
        setPath(newPath)
    }

    private fun setPath(newPath: List<Crumb>) {
        path = newPath
        val crumbs = buildList {
            if (rootEntries.size > 1) add(Crumb(app.getString(R.string.ui_section_folders), null))
            addAll(path)
        }
        if (_breadcrumbs.value != crumbs) _breadcrumbs.value = crumbs
        val current = path.lastOrNull()?.uri
        if (_currentFolderUri.value != current) _currentFolderUri.value = current
        refresh()
    }

    /** Whether "back" can still go up a level. */
    fun canGoUp(): Boolean = path.size > if (rootEntries.size > 1) 0 else 1

    fun navigateUp(): Boolean {
        if (!canGoUp()) return false
        setPath(path.dropLast(1))
        return true
    }

    fun openFolder(item: FileItem) {
        if (!item.isDirectory) return
        setPath(path + Crumb(item.name, item.uri))
    }

    /** Jump to a breadcrumb position (index into [breadcrumbs]). */
    fun navigateToCrumb(index: Int) {
        val hasVirtualRoot = rootEntries.size > 1
        val keep = if (hasVirtualRoot) index else index + 1
        if (keep !in 0 until path.size) return // already there, or out of range
        setPath(path.take(keep))
    }

    /** Where uploads, pasted text and shared-in content should go. */
    fun targetFolderUri(): Uri? = path.lastOrNull()?.uri ?: rootEntries.firstOrNull()?.uri

    // ---- listing ----------------------------------------------------------------------------

    fun refresh() {
        listJob?.cancel()
        val dir = path.lastOrNull()?.uri
        if (dir == null) {
            // Virtual top level: the shared folders themselves
            listing = false
            publishFiles(rootEntries.map {
                FileItem(name = it.name, size = 0L, lastModified = 0L, uri = it.uri, isDirectory = true)
            })
            publishLoading()
            return
        }
        listing = true
        publishLoading()
        // Show what is already known about this folder right away; the fresh listing replaces it
        dirCache.get(dir)?.let { publishFiles(it) }
        listJob = viewModelScope.launch {
            val items = FileUtils.listChildren(app, dir)
            if (items == null) {
                say(R.string.ui_folder_unreadable)
                dirCache.remove(dir)
                publishFiles(emptyList())
            } else {
                dirCache.put(dir, items)
                publishFiles(items)
            }
            listing = false
            publishLoading()
        }
    }

    /**
     * Remote uploads arrive as a burst (one signal per file). Re-list once per burst instead of
     * once per file, which re-queried the whole folder hundreds of times.
     */
    fun scheduleRefresh() {
        if (scheduledRefresh?.isActive == true) return
        scheduledRefresh = viewModelScope.launch {
            delay(700)
            refresh()
        }
    }

    /** Kept for ShareHandler: refreshes whatever folder is open. */
    fun loadFiles(folderUri: Uri) {
        dirCache.remove(folderUri)
        refresh()
    }

    // Only touch the UI when the listing really changed (e.g. returning to the app, same folder)
    private fun publishFiles(items: List<FileItem>) {
        if (_files.value != items) _files.value = items
    }

    private fun publishLoading() {
        val value = listing || workCount > 0
        if (_loading.value != value) _loading.value = value
    }

    private fun say(@StringRes id: Int, vararg args: Any) {
        _messages.trySend(app.getString(id, *args))
    }

    // ---- actions ----------------------------------------------------------------------------

    fun uploadFiles(uris: List<Uri>) {
        if (uris.isEmpty()) return
        val folder = targetFolderUri() ?: run {
            say(R.string.shared_folder_not_selected)
            return
        }
        viewModelScope.launch {
            workCount++; publishLoading()
            // Name lookups, copying and the name query all happen off the main thread, and the
            // folder is listed once for the whole batch instead of once per file.
            val (ok, lastName) = withContext(Dispatchers.IO) {
                val taken = FileUtils.existingNames(app, folder)
                var done = 0
                var last: DocumentFile? = null
                for (uri in uris) {
                    val name = FileUtils.getFileName(app, uri) ?: "upload"
                    val copied = FileUtils.copyUriToAppDir(app, uri, folder, name, taken)
                    if (copied != null) { done++; last = copied }
                }
                done to last?.name
            }
            workCount--; publishLoading()
            when (ok) {
                0 -> say(R.string.file_upload_failed)
                1 -> say(R.string.file_uploaded, lastName ?: "")
                else -> say(R.string.files_uploaded, ok)
            }
            if (ok in 1 until uris.size) say(R.string.ui_some_uploads_failed, uris.size - ok)
            dirCache.remove(folder)
            refresh()
        }
    }

    fun pasteFromClipboard() {
        val folderUri = targetFolderUri()
        if (folderUri == null) {
            say(R.string.shared_folder_not_selected)
            return
        }
        val clipboard = app.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        if (!clipboard.hasPrimaryClip() ||
            clipboard.primaryClipDescription?.hasMimeType("text/plain") != true
        ) {
            say(R.string.no_text_in_clipboard)
            return
        }
        val text = clipboard.primaryClip?.getItemAt(0)?.text?.toString()
        if (text.isNullOrEmpty()) {
            say(R.string.clipboard_empty)
            return
        }
        viewModelScope.launch {
            val file = FileUtils.createTextFileInDir(app, folderUri, "paste", "txt", text)
            if (file != null && file.exists()) {
                say(R.string.text_pasted_to_file, file.name ?: "")
                dirCache.remove(folderUri)
                refresh()
            } else {
                say(R.string.failed_to_paste_text)
            }
        }
    }

    fun deleteFiles(items: List<FileItem>) {
        if (items.isEmpty()) return
        viewModelScope.launch {
            workCount++; publishLoading()
            // A few deletes in parallel: each one is a round trip to the documents provider
            val deleted = withContext(Dispatchers.IO) {
                val gate = Semaphore(4)
                coroutineScope {
                    items.map { item ->
                        async {
                            gate.withPermit {
                                runCatching { DocumentFile.fromSingleUri(app, item.uri)?.delete() == true }
                                    .getOrDefault(false)
                            }
                        }
                    }.awaitAll().count { it }
                }
            }
            workCount--; publishLoading()
            path.lastOrNull()?.uri?.let { dirCache.remove(it) }
            if (deleted > 0) say(R.string.files_deleted_successfully, deleted)
            if (deleted < items.size) say(R.string.ui_delete_failed_n, items.size - deleted)
            refresh()
        }
    }
}
