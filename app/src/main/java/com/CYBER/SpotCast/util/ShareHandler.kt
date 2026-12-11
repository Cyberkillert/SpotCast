package com.cyber.spotcast.util

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.Toast
import androidx.documentfile.provider.DocumentFile
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import com.cyber.spotcast.R
import com.cyber.spotcast.ui.MainViewModel

/**
 * A helper class to process incoming share intents (for text, single files, and multiple files).
 * This keeps the logic separate from MainActivity.
 */
class ShareHandler(
    private val context: Context,
    private val viewModel: MainViewModel
) {

    suspend fun handleIntent(intent: Intent?, folderUri: Uri?) {
        if (folderUri == null) {
            // Only show a toast if an actual share action was intended
            if (intent?.action == Intent.ACTION_SEND || intent?.action == Intent.ACTION_SEND_MULTIPLE) {
                Toast.makeText(context, R.string.shared_folder_not_selected, Toast.LENGTH_SHORT).show()
            }
            return
        }

        when (intent?.action) {
            Intent.ACTION_SEND -> {
                if (intent.type?.startsWith("text/plain") == true) {
                    handleSharedText(intent, folderUri)
                } else {
                    handleSharedFile(intent, folderUri)
                }
            }
            Intent.ACTION_SEND_MULTIPLE -> {
                handleMultipleFiles(intent, folderUri)
            }
        }
    }

    private suspend fun handleSharedText(intent: Intent, folderUri: Uri) {
        val sharedText = intent.getStringExtra(Intent.EXTRA_TEXT)
        if (sharedText.isNullOrEmpty()) return

        val file = FileUtils.createTextFileInDir(context, folderUri, "shared_text", "txt", sharedText)

        if (file != null && file.exists()) {
            Toast.makeText(
                context, context.getString(R.string.shared_text_saved, file.name), Toast.LENGTH_SHORT
            ).show()
            viewModel.loadFiles(folderUri)
        } else {
            Toast.makeText(context, R.string.error_saving_shared_content, Toast.LENGTH_SHORT).show()
        }
    }

    private suspend fun handleSharedFile(intent: Intent, folderUri: Uri) {
        val fileUri = intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM) ?: return
        val sharedDocument = DocumentFile.fromTreeUri(context, fileUri)
            ?: DocumentFile.fromSingleUri(context, fileUri)
        val destinationRoot = DocumentFile.fromTreeUri(context, folderUri)
        val copied = if (sharedDocument?.isDirectory == true && destinationRoot != null) {
            copySharedFolder(sharedDocument.uri, destinationRoot) > 0
        } else if (sharedDocument?.isDirectory == true) {
            false
        } else {
            val fileName = FileUtils.getFileName(context, fileUri) ?: "shared_file"
            FileUtils.copyUriToAppDir(context, fileUri, folderUri, fileName)?.exists() == true
        }

        if (copied) {
            Toast.makeText(
                context, "Shared content copied successfully", Toast.LENGTH_SHORT
            ).show()
            viewModel.loadFiles(folderUri)
        } else {
            Toast.makeText(context, R.string.error_saving_shared_content, Toast.LENGTH_SHORT).show()
        }
    }

    /**
     * Copies a shared folder tree. Each folder is listed with one query (name, type and mime come
     * back together) and destination sub-folders are looked up from one listing, instead of
     * several queries per file via DocumentFile.listFiles()/findFile().
     */
    private suspend fun copySharedFolder(sourceUri: Uri, destination: DocumentFile): Int =
        withContext(Dispatchers.IO) {
            val children = FileUtils.listChildrenSync(context, sourceUri, sort = false)
                ?: return@withContext 0
            var copiedCount = 0
            val existingDirs: Map<String, FileItem> =
                if (children.any { it.isDirectory }) {
                    FileUtils.listChildrenSync(context, destination.uri, sort = false)
                        .orEmpty().filter { it.isDirectory }.associateBy { it.name }
                } else emptyMap()

            children.forEach { child ->
                if (child.isDirectory) {
                    val targetDir = existingDirs[child.name]
                        ?.let { DocumentFile.fromTreeUri(context, it.uri) }
                        ?: destination.createDirectory(child.name)
                    if (targetDir != null) copiedCount += copySharedFolder(child.uri, targetDir)
                } else {
                    val target = destination.createFile(
                        child.mimeType ?: "application/octet-stream", child.name
                    )
                    if (target != null) {
                        try {
                            context.contentResolver.openInputStream(child.uri)?.use { input ->
                                context.contentResolver.openOutputStream(target.uri)?.use { output ->
                                    input.copyTo(output, 256 * 1024)
                                    copiedCount++
                                }
                            }
                        } catch (_: Exception) {
                            target.delete()
                        }
                    }
                }
            }
            copiedCount
        }

    private suspend fun handleMultipleFiles(intent: Intent, folderUri: Uri) {
        @Suppress("DEPRECATION")
        val uris = intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM) ?: return

        var successCount = 0
        val destinationRoot = DocumentFile.fromTreeUri(context, folderUri)
        for (uri in uris) {
            val sharedDocument = DocumentFile.fromTreeUri(context, uri)
                ?: DocumentFile.fromSingleUri(context, uri)
            if (sharedDocument?.isDirectory == true && destinationRoot != null) {
                successCount += copySharedFolder(sharedDocument.uri, destinationRoot)
            } else if (sharedDocument?.isFile == true) {
                val fileName = FileUtils.getFileName(context, uri) ?: "file_${System.currentTimeMillis()}"
                if (FileUtils.copyUriToAppDir(context, uri, folderUri, fileName) != null) successCount++
            }
        }

        if (successCount > 0) {
            Toast.makeText(
                context, context.getString(R.string.files_uploaded, successCount), Toast.LENGTH_SHORT
            ).show()
            viewModel.loadFiles(folderUri)
        } else {
            Toast.makeText(context, R.string.error_saving_shared_content, Toast.LENGTH_SHORT).show()
        }
    }
}
