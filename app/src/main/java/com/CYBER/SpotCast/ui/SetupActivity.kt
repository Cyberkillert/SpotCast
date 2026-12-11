package com.cyber.spotcast.ui

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.widget.Button
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.result.contract.ActivityResultContracts.RequestPermission
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import timber.log.Timber
import com.cyber.spotcast.MainActivity
import com.cyber.spotcast.R
import com.cyber.spotcast.util.SharedFolderStore

class SetupActivity : AppCompatActivity() {
    private val logger = Timber.tag("SetupActivity")

    private val selectFolderLauncher =
        registerForActivityResult(ActivityResultContracts.OpenDocumentTree()) { uri: Uri? ->
            if (uri == null) {
                Toast.makeText(
                    this,
                    getString(R.string.folder_selection_cancelled),
                    Toast.LENGTH_SHORT
                ).show()
                // User might try again or exit; stay on this activity
                return@registerForActivityResult
            }

            // add() returns false when the folder is already in the list; that is not a failure.
            val persisted = runCatching { SharedFolderStore.add(this, uri); true }
                .getOrElse { logger.e(it, "Could not persist shared folder"); false }

            // Only continue if the store really has a usable folder now.
            if (persisted && hasUsableFolder()) {
                Toast.makeText(this, getString(R.string.folder_setup_complete), Toast.LENGTH_SHORT)
                    .show()
                launchMainActivity()
            } else {
                Toast.makeText(this, getString(R.string.no_write_permission), Toast.LENGTH_LONG)
                    .show()
            }
        }

    private val requestNotificationPermissionLauncher =
        registerForActivityResult(RequestPermission()) { isGranted: Boolean ->
            if (isGranted) {
                logger.d("Notification permission granted.")
            } else {
                logger.w("Notification permission denied.")
                Toast.makeText(this, getString(R.string.notification_permission_denied), Toast.LENGTH_SHORT).show()
            }
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        // Same source of truth as Settings and the server: the shared folder list.
        // It already drops folders that were removed, lost their grant, or can't be read, so
        // setup is shown only when there is genuinely nothing left to share.
        if (hasUsableFolder()) {
            launchMainActivity()
            return // Skip setup layout
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
            != PackageManager.PERMISSION_GRANTED
        ) {
            requestNotificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        }

        setContentView(R.layout.activity_setup)
        val btnChooseFolder: Button = findViewById(R.id.btnChooseFolder)
        btnChooseFolder.setOnClickListener {
            selectFolderLauncher.launch(null)
        }
    }

    private fun hasUsableFolder(): Boolean =
        runCatching { SharedFolderStore.entries(this).isNotEmpty() }
            .getOrElse { logger.e(it, "Could not read shared folders"); false }

    private fun launchMainActivity() {
        logger.d("Launching MainActivity")
        startActivity(Intent(this, MainActivity::class.java))
        finish() // Finish SetupActivity so user can't go back to it
    }
}
