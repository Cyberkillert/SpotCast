package com.cyber.spotcast

import android.annotation.SuppressLint
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ComponentName
import android.content.Intent
import android.content.ServiceConnection
import android.content.res.ColorStateList
import android.net.Uri
import android.os.Bundle
import android.os.IBinder
import android.view.Menu
import android.view.MenuItem
import android.view.View
import android.widget.ArrayAdapter
import android.widget.AutoCompleteTextView
import android.widget.HorizontalScrollView
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.appcompat.view.ActionMode
import androidx.appcompat.widget.Toolbar
import androidx.core.content.ContextCompat
import androidx.core.view.isVisible
import androidx.documentfile.provider.DocumentFile
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.Observer
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.repeatOnLifecycle
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import com.google.android.material.button.MaterialButton
import com.google.android.material.card.MaterialCardView
import com.google.android.material.chip.Chip
import com.google.android.material.color.MaterialColors
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import com.google.android.material.floatingactionbutton.ExtendedFloatingActionButton
import com.google.android.material.progressindicator.LinearProgressIndicator
import com.google.android.material.snackbar.Snackbar
import com.cyber.spotcast.server.ConnectedClientInfo
import com.cyber.spotcast.server.FileServerService
import com.cyber.spotcast.server.ServerState
import com.cyber.spotcast.ui.AboutActivity
import com.cyber.spotcast.ui.Crumb
import com.cyber.spotcast.ui.MainViewModel
import com.cyber.spotcast.ui.SettingsActivity
import com.cyber.spotcast.util.Constants
import com.cyber.spotcast.util.ErrorReport
import com.cyber.spotcast.util.FileAdapter
import com.cyber.spotcast.util.FileItem
import com.cyber.spotcast.util.FileUtils
import com.cyber.spotcast.util.IpEntry
import com.cyber.spotcast.util.IpEntryAdapter
import com.cyber.spotcast.util.QRCodeGenerator
import com.cyber.spotcast.util.ShareHandler
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import timber.log.Timber

class MainActivity : AppCompatActivity() {

    private lateinit var viewModel: MainViewModel
    private lateinit var shareHandler: ShareHandler

    // views
    private lateinit var mainRoot: View
    private lateinit var cardServer: MaterialCardView
    private lateinit var tvServerStatus: TextView
    private lateinit var viewStatusIndicator: View
    private lateinit var actvIps: AutoCompleteTextView
    private lateinit var ipsAdapter: ArrayAdapter<IpEntry>
    private lateinit var btnCopyIp: MaterialButton
    private lateinit var btnStartServer: MaterialButton
    private lateinit var btnStopServer: MaterialButton
    private lateinit var svBreadcrumbs: HorizontalScrollView
    private lateinit var llBreadcrumbs: LinearLayout
    private lateinit var tvFilesHeader: TextView
    private lateinit var progressFiles: LinearProgressIndicator
    private lateinit var rvFiles: RecyclerView
    private lateinit var emptyState: View
    private lateinit var fabUpload: ExtendedFloatingActionButton
    private lateinit var fileAdapter: FileAdapter
    private lateinit var backCallback: OnBackPressedCallback
    private var connectedBadge: TextView? = null

    // state
    private var fileServerService: FileServerService? = null
    private var isServiceBound = false
    private val serviceJobs = mutableListOf<Job>()
    private var selectedIp: IpEntry? = null
    private var pendingShareIntent: Intent? = null
    private var actionMode: ActionMode? = null
    private val ipPermissionDialogs = mutableMapOf<String, AlertDialog>()
    private val logger = Timber.tag("MainActivity")

    private val serviceConnection = object : ServiceConnection {
        override fun onServiceConnected(name: ComponentName?, service: IBinder?) {
            val binder = service as FileServerService.LocalBinder
            val svc = binder.getService()
            fileServerService = svc
            // A reconnect must not stack a second set of collectors on top of the first
            cancelServiceJobs()
            serviceJobs += observeServerState(svc)
            serviceJobs += observeIpPermissionRequests(svc)
            serviceJobs += observePullRefresh(svc)
            // Start forwarding queued permission requests only after the collectors are ready.
            svc.activityResumed()
        }

        override fun onServiceDisconnected(name: ComponentName?) {
            cancelServiceJobs()
            fileServerService = null
        }
    }

    private val uploadFilesLauncher =
        registerForActivityResult(ActivityResultContracts.GetMultipleContents()) { uris ->
            viewModel.uploadFiles(uris)
        }

    // ---------------------------------------------------------------------------------------
    // lifecycle
    // ---------------------------------------------------------------------------------------

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        val toolbar: Toolbar = findViewById(R.id.toolbar)
        setSupportActionBar(toolbar)
        supportActionBar?.title = getString(R.string.app_name)

        viewModel = ViewModelProvider(this)[MainViewModel::class.java]
        shareHandler = ShareHandler(this, viewModel)

        // Only the first creation handles the launching share intent. After rotation the same
        // intent is still attached to the activity and would be saved a second time.
        pendingShareIntent = if (savedInstanceState == null && isShareIntent(intent)) intent else null

        initViews()
        setupClickListeners()
        setupFileList()
        setupBackHandling()
        observeViewModel()
    }

    override fun onStart() {
        super.onStart()
        bindToService()
    }

    override fun onResume() {
        super.onResume()
        fileServerService?.activityResumed()
        // Re-read the shared folders (they may have changed in Settings) and refresh the listing
        viewModel.checkSharedFolderUri()
    }

    override fun onPause() {
        super.onPause()
        fileServerService?.activityPaused() // Service: UI is no longer in the foreground
    }

    override fun onStop() {
        super.onStop()
        unbindFromService()
    }

    override fun onDestroy() {
        super.onDestroy()
        ipPermissionDialogs.values.forEach { if (it.isShowing) it.dismiss() }
        ipPermissionDialogs.clear()
        actionMode?.finish()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        if (isShareIntent(intent)) {
            pendingShareIntent = intent
            consumePendingShare()
        }
    }

    // ---------------------------------------------------------------------------------------
    // service binding
    // ---------------------------------------------------------------------------------------

    private fun bindToService() {
        if (isServiceBound) return
        isServiceBound = bindService(
            Intent(this, FileServerService::class.java), serviceConnection, BIND_AUTO_CREATE
        )
    }

    private fun unbindFromService() {
        cancelServiceJobs()
        if (isServiceBound) {
            try {
                unbindService(serviceConnection)
            } catch (e: IllegalArgumentException) {
                logger.e("Service not registered or already unbound: ${e.message}")
            }
            isServiceBound = false
        }
        fileServerService = null
    }

    private fun cancelServiceJobs() {
        serviceJobs.forEach { it.cancel() }
        serviceJobs.clear()
    }

    // ---------------------------------------------------------------------------------------
    // setup
    // ---------------------------------------------------------------------------------------

    private fun initViews() {
        mainRoot = findViewById(R.id.mainRoot)
        cardServer = findViewById(R.id.cardServerControls)
        tvServerStatus = findViewById(R.id.tvServerStatus)
        viewStatusIndicator = findViewById(R.id.viewStatusIndicator)
        actvIps = findViewById(R.id.actvIps)
        btnCopyIp = findViewById(R.id.btnCopyIp)
        btnStartServer = findViewById(R.id.btnStartServer)
        btnStopServer = findViewById(R.id.btnStopServer)
        svBreadcrumbs = findViewById(R.id.svBreadcrumbs)
        llBreadcrumbs = findViewById(R.id.llBreadcrumbs)
        tvFilesHeader = findViewById(R.id.tvFilesHeader)
        progressFiles = findViewById(R.id.progressFiles)
        rvFiles = findViewById(R.id.rvFiles)
        emptyState = findViewById(R.id.tvNoFilesMessage)
        fabUpload = findViewById(R.id.fabUpload)

        ipsAdapter = IpEntryAdapter(this)
        actvIps.setAdapter(ipsAdapter)
        actvIps.setOnItemClickListener { _, _, position, _ ->
            selectedIp = ipsAdapter.getItem(position)
        }
    }

    private fun setupClickListeners() {
        btnCopyIp.setOnClickListener {
            val url = currentUrl() ?: return@setOnClickListener
            val clipboard = getSystemService(CLIPBOARD_SERVICE) as ClipboardManager
            clipboard.setPrimaryClip(ClipData.newPlainText("IP", url))
            showMessage(getString(R.string.ip_copied_to_clipboard))
        }
        fabUpload.setOnClickListener { uploadFilesLauncher.launch("*/*") }
        btnStartServer.setOnClickListener {
            val uri = viewModel.selectedFolderUri.value
            if (uri != null) {
                viewModel.serverStartedFor = uri
                startFileServer(uri)
            } else {
                navigateToSettingsWithMessage(getString(R.string.select_shared_folder_prompt))
            }
        }
        btnStopServer.setOnClickListener {
            startService(Intent(this, FileServerService::class.java).apply {
                action = Constants.ACTION_STOP_SERVICE
            })
        }
    }

    private fun setupFileList() {
        fileAdapter = FileAdapter(
            onItemClick = { item ->
                when {
                    actionMode != null -> toggleSelection(item)
                    item.isDirectory -> viewModel.openFolder(item)
                    else -> openWithFile(item)
                }
            },
            onItemLongClick = { item ->
                // The top level lists the shared folders themselves; they can't be selected/deleted here.
                if (viewModel.currentFolderUri.value == null) {
                    false
                } else {
                    if (actionMode == null) startSupportActionMode(actionModeCallback)
                    toggleSelection(item)
                    true
                }
            }
        )
        rvFiles.layoutManager = LinearLayoutManager(this)
        rvFiles.setHasFixedSize(true)
        rvFiles.setItemViewCacheSize(16)
        rvFiles.adapter = fileAdapter
        // Collapse the extended FAB to an icon while scrolling down, expand again when scrolling up
        rvFiles.addOnScrollListener(object : RecyclerView.OnScrollListener() {
            override fun onScrolled(recyclerView: RecyclerView, dx: Int, dy: Int) {
                if (actionMode != null) return
                if (dy > 4) fabUpload.shrink() else if (dy < -4) fabUpload.extend()
            }
        })
    }

    private fun setupBackHandling() {
        backCallback = object : OnBackPressedCallback(false) {
            override fun handleOnBackPressed() {
                if (actionMode != null) actionMode?.finish() else viewModel.navigateUp()
            }
        }
        onBackPressedDispatcher.addCallback(this, backCallback)
    }

    private fun updateBackCallback() {
        backCallback.isEnabled = actionMode != null || viewModel.canGoUp()
    }

    private fun observeViewModel() {
        viewModel.selectedFolderUri.observe(this) { uri ->
            if (uri == null) {
                viewModel.serverStartedFor = null
                navigateToSettingsWithMessage(getString(R.string.select_shared_folder_prompt))
                return@observe
            }
            // Auto-start once per shared folder. Rotation re-delivers this value, and must not
            // restart a server the user has stopped.
            if (viewModel.serverStartedFor != uri) {
                viewModel.serverStartedFor = uri
                startFileServer(uri)
            }
            consumePendingShare()
        }
        viewModel.files.observe(this) { renderFiles(it) }
        viewModel.breadcrumbs.observe(this) {
            renderBreadcrumbs(it)
            updateBackCallback()
        }
        viewModel.currentFolderUri.observe(this) { folder ->
            if (folder == null) fabUpload.hide() else if (actionMode == null) fabUpload.show()
            updateBackCallback()
        }
        viewModel.loading.observe(this) { progressFiles.isVisible = it }
        viewModel.connectedUsers.observe(this) { updateBadge(it) }

        lifecycleScope.launch {
            repeatOnLifecycle(Lifecycle.State.STARTED) {
                launch { viewModel.messages.collect { showMessage(it) } }
                // Poll connected devices only while the screen is visible
                launch {
                    while (isActive) {
                        viewModel.refreshConnectedUsers()
                        delay(3_000L)
                    }
                }
            }
        }
    }

    // ---------------------------------------------------------------------------------------
    // share intents
    // ---------------------------------------------------------------------------------------

    private fun isShareIntent(intent: Intent?) =
        intent?.action == Intent.ACTION_SEND || intent?.action == Intent.ACTION_SEND_MULTIPLE

    private fun consumePendingShare() {
        val shareIntent = pendingShareIntent ?: return
        val target = viewModel.targetFolderUri() ?: return
        pendingShareIntent = null
        lifecycleScope.launch { shareHandler.handleIntent(shareIntent, target) }
    }

    // ---------------------------------------------------------------------------------------
    // rendering
    // ---------------------------------------------------------------------------------------

    private fun renderFiles(files: List<FileItem>) {
        fileAdapter.setFiles(files) { updateSelectionUi() }
        val isEmpty = files.isEmpty()
        emptyState.isVisible = isEmpty
        rvFiles.isVisible = !isEmpty

        val folders = files.count { it.isDirectory }
        val plainFiles = files.size - folders
        tvFilesHeader.text = if (isEmpty) {
            getString(R.string.ui_files_header)
        } else {
            listOfNotNull(
                if (folders > 0) resources.getQuantityString(R.plurals.ui_folders_count, folders, folders) else null,
                if (plainFiles > 0) resources.getQuantityString(R.plurals.ui_files_count, plainFiles, plainFiles) else null
            ).joinToString(" · ")
        }
    }

    private fun renderBreadcrumbs(crumbs: List<Crumb>) {
        llBreadcrumbs.removeAllViews()
        svBreadcrumbs.isVisible = crumbs.isNotEmpty()
        val secondaryContainer = MaterialColors.getColor(
            llBreadcrumbs, com.google.android.material.R.attr.colorSecondaryContainer
        )
        val onSecondaryContainer = MaterialColors.getColor(
            llBreadcrumbs, com.google.android.material.R.attr.colorOnSecondaryContainer
        )
        val onSurfaceVariant = MaterialColors.getColor(
            llBreadcrumbs, com.google.android.material.R.attr.colorOnSurfaceVariant
        )

        crumbs.forEachIndexed { index, crumb ->
            if (index > 0) {
                llBreadcrumbs.addView(ImageView(this).apply {
                    setImageResource(R.drawable.ic_chevron_right)
                    imageTintList = ColorStateList.valueOf(onSurfaceVariant)
                    importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
                    layoutParams = LinearLayout.LayoutParams(dp(20), dp(20))
                })
            }
            val isCurrent = index == crumbs.lastIndex
            llBreadcrumbs.addView(Chip(this).apply {
                text = crumb.name
                isCheckable = false
                if (index == 0) {
                    chipIcon = ContextCompat.getDrawable(this@MainActivity, R.drawable.ic_folder)
                    isChipIconVisible = true
                }
                if (isCurrent) {
                    chipBackgroundColor = ColorStateList.valueOf(secondaryContainer)
                    setTextColor(onSecondaryContainer)
                    chipStrokeWidth = 0f
                }
                setOnClickListener {
                    if (!isCurrent) {
                        actionMode?.finish()
                        viewModel.navigateToCrumb(index)
                    }
                }
            })
        }
        // Keep the deepest folder in view
        svBreadcrumbs.post { svBreadcrumbs.fullScroll(View.FOCUS_RIGHT) }
    }

    // ---------------------------------------------------------------------------------------
    // selection / action mode
    // ---------------------------------------------------------------------------------------

    private fun toggleSelection(item: FileItem) {
        fileAdapter.toggleSelection(item)
        updateSelectionUi()
    }

    private fun updateSelectionUi() {
        val mode = actionMode ?: return
        val count = fileAdapter.getSelectedItemCount()
        if (count == 0) {
            mode.finish()
        } else {
            mode.title = getString(R.string.selected_items_count, count)
            mode.invalidate()
        }
    }

    private val actionModeCallback = object : ActionMode.Callback {
        override fun onCreateActionMode(mode: ActionMode?, menu: Menu?): Boolean {
            actionMode = mode
            mode?.menuInflater?.inflate(R.menu.contextual_action_menu, menu)
            fabUpload.hide()
            updateBackCallback()
            return true
        }

        override fun onPrepareActionMode(mode: ActionMode?, menu: Menu?): Boolean {
            menu?.findItem(R.id.action_select_all)?.isVisible = fileAdapter.itemCount > 0
            return true
        }

        override fun onActionItemClicked(mode: ActionMode?, item: MenuItem?): Boolean {
            if (item?.itemId == R.id.action_select_all) {
                fileAdapter.selectAll()
                updateSelectionUi()
                return true
            }
            val selected = fileAdapter.getSelectedItems()
            if (selected.isEmpty()) {
                showMessage(getString(R.string.no_files_selected))
                return false
            }
            return when (item?.itemId) {
                R.id.action_delete_contextual -> {
                    confirmDelete(selected)
                    true
                }
                R.id.action_share_contextual -> {
                    shareFiles(selected)
                    true
                }
                else -> false
            }
        }

        override fun onDestroyActionMode(mode: ActionMode?) {
            actionMode = null
            fileAdapter.clearSelections()
            if (viewModel.currentFolderUri.value != null) fabUpload.show()
            updateBackCallback()
        }
    }

    private fun confirmDelete(items: List<FileItem>) {
        val hasFolder = items.any { it.isDirectory }
        val message = getString(R.string.confirm_delete_multiple_message, items.size) +
                if (hasFolder) "\n\n" + getString(R.string.ui_delete_folder_warning) else ""
        MaterialAlertDialogBuilder(this)
            .setTitle(getString(R.string.confirm_delete_multiple_title, items.size))
            .setMessage(message)
            .setNegativeButton(getString(R.string.cancel), null)
            .setPositiveButton(getString(R.string.delete)) { _, _ ->
                viewModel.deleteFiles(items)
                actionMode?.finish()
            }
            .show()
    }

    private fun shareFiles(items: List<FileItem>) {
        // Folders can't be sent through a share sheet, only files can
        val files = items.filter { !it.isDirectory }
        if (files.size < items.size) showMessage(getString(R.string.ui_folders_skipped))
        // The listing only contains readable entries; a canRead() query per file here ran on the
        // main thread (hundreds of IPC calls when many files were selected).
        val urisToShare = ArrayList<Uri>(files.size)
        files.forEach { fileItem -> urisToShare.add(fileItem.uri) }
        if (urisToShare.isEmpty()) {
            showMessage(getString(R.string.no_readable_files_share))
            return
        }
        val shareIntent = Intent().apply {
            action = Intent.ACTION_SEND_MULTIPLE
            type = "*/*"
            putParcelableArrayListExtra(Intent.EXTRA_STREAM, urisToShare)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        try {
            startActivity(
                Intent.createChooser(
                    shareIntent, getString(R.string.share_multiple_files_title, urisToShare.size)
                )
            )
        } catch (e: Exception) {
            showMessage(getString(R.string.share_file_error, e.message))
        }
        actionMode?.finish()
    }

    private fun openWithFile(fileItem: FileItem) {
        val documentFile = DocumentFile.fromSingleUri(this, fileItem.uri)
        if (documentFile == null) {
            showMessage(getString(R.string.file_not_found))
            return
        }
        val intent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(documentFile.uri, documentFile.type)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        try {
            startActivity(Intent.createChooser(intent, getString(R.string.open_with_title)))
        } catch (e: Exception) {
            logger.e(e, "cannot open file %s", fileItem.name)
            showMessage(getString(R.string.no_app_to_open_file))
        }
    }

    // ---------------------------------------------------------------------------------------
    // server state
    // ---------------------------------------------------------------------------------------

    private fun applyServerStyle(
        text: String,
        containerAttr: Int,
        onContainerAttr: Int,
        running: Boolean
    ) {
        tvServerStatus.text = text
        cardServer.setCardBackgroundColor(MaterialColors.getColor(cardServer, containerAttr))
        tvServerStatus.setTextColor(MaterialColors.getColor(tvServerStatus, onContainerAttr))
        viewStatusIndicator.setBackgroundResource(
            if (running) R.drawable.status_indicator_running else R.drawable.status_indicator_stopped
        )
    }

    @SuppressLint("SetTextI18n")
    private fun observeServerState(svc: FileServerService): Job = lifecycleScope.launch {
        repeatOnLifecycle(Lifecycle.State.STARTED) {
            svc.serverState.collect { state ->
                logger.d("Server state changed: $state ")
                val attr = com.google.android.material.R.attr.colorSecondaryContainer
                when (state) {
                    is ServerState.Starting -> {
                        applyServerStyle(
                            getString(R.string.server_starting),
                            attr,
                            com.google.android.material.R.attr.colorOnSecondaryContainer,
                            running = true
                        )
                        updateIpDropdown(emptyList(), getString(R.string.server_starting))
                        btnStartServer.visibility = View.GONE
                        btnStopServer.visibility = View.GONE
                    }

                    is ServerState.Running -> {
                        applyServerStyle(
                            getString(R.string.server_running),
                            com.google.android.material.R.attr.colorPrimaryContainer,
                            com.google.android.material.R.attr.colorOnPrimaryContainer,
                            running = true
                        )
                        val hosts = state.hosts
                        updateIpDropdown(
                            listOfNotNull(
                                hosts.localIp?.let { IpEntry("WiFi:", "$it:${state.port}") },
                                hosts.localHostname?.let { IpEntry("Hostname:", "$it:${state.port}") },
                                hosts.hotspotIp?.let { IpEntry("Hotspot:", "$it:${state.port}") }
                            )
                        )
                        btnStartServer.visibility = View.GONE
                        btnStopServer.visibility = View.VISIBLE
                    }

                    ServerState.UserStopped,
                    ServerState.AwaitNetwork -> {
                        applyServerStyle(
                            getString(R.string.server_stopped),
                            com.google.android.material.R.attr.colorSurfaceContainerHigh,
                            com.google.android.material.R.attr.colorOnSurface,
                            running = false
                        )
                        updateIpDropdown(emptyList(), getString(R.string.waiting_for_network))
                        btnStartServer.visibility = View.VISIBLE
                        btnStopServer.visibility = View.GONE
                    }

                    is ServerState.Error -> {
                        applyServerStyle(
                            getString(R.string.server_error_format, state.message),
                            com.google.android.material.R.attr.colorErrorContainer,
                            com.google.android.material.R.attr.colorOnErrorContainer,
                            running = false
                        )
                        updateIpDropdown(emptyList(), getString(R.string.server_error_format, ""))
                        btnStartServer.visibility = View.VISIBLE
                        btnStopServer.visibility = View.GONE
                    }
                }
            }
        }
    }

    /** Fills the address dropdown; keeps the user's choice if that address is still available. */
    private fun updateIpDropdown(newEntries: List<IpEntry>, placeholder: String? = null) {
        ipsAdapter.apply {
            clear()
            addAll(newEntries)
            notifyDataSetChanged()
        }
        selectedIp = newEntries.firstOrNull { it.label == selectedIp?.label } ?: newEntries.firstOrNull()
        actvIps.setText(
            selectedIp?.value ?: (placeholder ?: getString(R.string.waiting_for_network)),
            false // don't trigger filtering
        )
        btnCopyIp.visibility = if (newEntries.isEmpty()) View.INVISIBLE else View.VISIBLE
    }

    private fun currentUrl(): String? {
        val ip = selectedIp
        if (ip == null) {
            showMessage(getString(R.string.no_ip_available))
            return null
        }
        return "http://${ip.value}"
    }

    private fun observeIpPermissionRequests(svc: FileServerService): Job = lifecycleScope.launch {
        repeatOnLifecycle(Lifecycle.State.STARTED) {
            svc.ipPermissionRequests.collect { request ->
                val ip = request.ipAddress
                val deferred = request.deferred
                if (ipPermissionDialogs.containsKey(ip) || deferred.isCompleted) return@collect
                val dialog = MaterialAlertDialogBuilder(this@MainActivity)
                    .setTitle(getString(R.string.permission_request_title))
                    .setMessage(getString(R.string.permission_request_message, ip))
                    .setPositiveButton(getString(R.string.allow)) { _, _ -> deferred.complete(true) }
                    .setNegativeButton(getString(R.string.deny)) { _, _ -> deferred.complete(false) }
                    .setOnDismissListener {
                        if (!deferred.isCompleted) deferred.complete(false)
                        ipPermissionDialogs.remove(ip)
                    }.create()
                ipPermissionDialogs[ip] = dialog
                dialog.show()
            }
        }
    }

    private fun observePullRefresh(svc: FileServerService): Job = lifecycleScope.launch {
        repeatOnLifecycle(Lifecycle.State.STARTED) {
            // A remote device uploaded/deleted something
            svc.pullRefresh.collect { viewModel.scheduleRefresh() }
        }
    }

    private fun startFileServer(folderUri: Uri) {
        if (!FileUtils.canWriteToUri(this, folderUri)) {
            Toast.makeText(this, getString(R.string.no_write_permission), Toast.LENGTH_LONG).show()
            startActivity(Intent(this, SettingsActivity::class.java))
            return
        }
        val serviceIntent = Intent(this, FileServerService::class.java).apply {
            action = Constants.ACTION_START_SERVICE
            putExtra(Constants.EXTRA_FOLDER_URI, folderUri.toString())
        }
        ContextCompat.startForegroundService(this, serviceIntent)
        // (Re)bind so we always have a fresh Binder reference
        bindToService()
    }

    private fun navigateToSettingsWithMessage(message: String) {
        Toast.makeText(this, message, Toast.LENGTH_LONG).show()
        startActivity(Intent(this, SettingsActivity::class.java))
    }

    // ---------------------------------------------------------------------------------------
    // dialogs
    // ---------------------------------------------------------------------------------------

    private fun showQRCodeDialog(url: String) {
        val dialogView = layoutInflater.inflate(R.layout.dialog_qr_code, null)
        val ivQRCode = dialogView.findViewById<ImageView>(R.id.ivQRCode)
        val tvQRUrl = dialogView.findViewById<TextView>(R.id.tvQRUrl)

        val qrBitmap = QRCodeGenerator.generateQRCode(url, 512)
        if (qrBitmap == null) {
            showMessage(getString(R.string.qr_code_generation_failed))
            return
        }
        ivQRCode.setImageBitmap(qrBitmap)
        tvQRUrl.text = url
        MaterialAlertDialogBuilder(this)
            .setView(dialogView)
            .setPositiveButton(getString(R.string.copy_to_clipboard)) { _, _ ->
                val clipboard = getSystemService(CLIPBOARD_SERVICE) as ClipboardManager
                clipboard.setPrimaryClip(ClipData.newPlainText("Server URL", url))
                showMessage(getString(R.string.ip_copied_to_clipboard))
            }
            .setNegativeButton(getString(R.string.cancel), null)
            .show()
    }

    /** Lists connected devices and updates live (every few seconds) while the dialog is open. */
    private fun showConnectedUsersDialog() {
        viewModel.refreshConnectedUsers()
        val view = layoutInflater.inflate(R.layout.dialog_connected_users, null)
        val container = view.findViewById<LinearLayout>(R.id.llUsers)
        val empty = view.findViewById<TextView>(R.id.tvNoUsers)

        val observer = Observer<List<ConnectedClientInfo>> { users ->
            container.removeAllViews()
            empty.isVisible = users.isEmpty()
            users.forEach { client ->
                val row = layoutInflater.inflate(R.layout.item_connected_user, container, false)
                row.findViewById<TextView>(R.id.tvUserName).text = client.deviceName
                row.findViewById<TextView>(R.id.tvUserIp).text = client.ip
                row.findViewById<View>(R.id.tvUserBlocked).isVisible = client.isBlocked
                row.findViewById<MaterialButton>(R.id.btnUserAccess).apply {
                    setText(if (client.isBlocked) R.string.ui_allow_access else R.string.ui_block_access)
                    setOnClickListener {
                        val block = !client.isBlocked
                        viewModel.setUserAccessBlocked(client.ip, block)
                        showMessage(
                            getString(if (block) R.string.ui_device_blocked else R.string.ui_device_allowed)
                        )
                    }
                }
                container.addView(row)
            }
        }

        val dialog = MaterialAlertDialogBuilder(this)
            .setTitle(R.string.connected_users)
            .setView(view)
            .setPositiveButton(android.R.string.ok, null)
            .create()
        dialog.setOnDismissListener { viewModel.connectedUsers.removeObserver(observer) }
        viewModel.connectedUsers.observe(this, observer)
        dialog.show()
    }

    // ---------------------------------------------------------------------------------------
    // menu
    // ---------------------------------------------------------------------------------------

    private fun updateBadge(users: List<ConnectedClientInfo>) {
        val allowedCount = users.count { !it.isBlocked }
        connectedBadge?.apply {
            text = if (allowedCount > 99) "99+" else allowedCount.toString()
            visibility = if (allowedCount == 0) View.GONE else View.VISIBLE
            (parent as? View)?.contentDescription = "$allowedCount connected users"
        }
    }

    override fun onCreateOptionsMenu(menu: Menu): Boolean {
        menuInflater.inflate(R.menu.main_menu, menu)
        val badgeView = menu.findItem(R.id.action_connected_users).actionView
        badgeView?.setOnClickListener { showConnectedUsersDialog() }
        connectedBadge = badgeView?.findViewById(R.id.tvConnectedUsersBadge)
        updateBadge(viewModel.connectedUsers.value.orEmpty())
        return true
    }

    override fun onOptionsItemSelected(item: MenuItem): Boolean {
        return when (item.itemId) {
            R.id.action_connected_users -> {
                showConnectedUsersDialog()
                true
            }
            R.id.action_paste -> {
                viewModel.pasteFromClipboard()
                true
            }
            R.id.action_qr -> {
                currentUrl()?.let { showQRCodeDialog(it) }
                true
            }
            R.id.action_refresh -> {
                viewModel.refresh()
                true
            }
            R.id.action_settings -> {
                startActivity(Intent(this, SettingsActivity::class.java))
                true
            }
            R.id.action_about -> {
                startActivity(Intent(this, AboutActivity::class.java))
                true
            }
            R.id.action_report_error -> {
                ErrorReport().openReport(this)
                true
            }
            else -> super.onOptionsItemSelected(item)
        }
    }

    // ---------------------------------------------------------------------------------------
    // helpers
    // ---------------------------------------------------------------------------------------

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

    private fun showMessage(message: String) {
        Snackbar.make(mainRoot, message, Snackbar.LENGTH_SHORT).apply {
            if (fabUpload.isShown) anchorView = fabUpload
        }.show()
    }
}
