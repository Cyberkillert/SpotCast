package com.cyber.spotcast.ui

import android.net.Uri
import android.content.Intent
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import android.os.Bundle
import android.view.MenuItem
import android.view.View
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.appcompat.widget.Toolbar
import androidx.core.content.edit
import com.google.android.material.button.MaterialButton
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import com.google.android.material.materialswitch.MaterialSwitch
import com.google.android.material.snackbar.Snackbar
import com.google.android.material.textfield.TextInputEditText
import com.cyber.spotcast.R
import com.cyber.spotcast.util.Constants
import com.cyber.spotcast.util.SharedFolderStore

class SettingsActivity : AppCompatActivity() {

    private val prefs by lazy {
        // Same file the old PreferenceFragment wrote to, so FileServerService keeps working unchanged
        getSharedPreferences(Constants.SHARED_PREFS_NAME, MODE_PRIVATE)
    }

    private lateinit var switchIpPermission: MaterialSwitch
    private lateinit var tvPasswordSummary: TextView
    private lateinit var foldersContainer: LinearLayout
    private lateinit var tvNoFolders: TextView

    private val selectFolderLauncher =
        registerForActivityResult(ActivityResultContracts.OpenDocumentTree()) { uri: Uri? ->
            if (uri != null) {
                val added = runCatching { SharedFolderStore.add(this, uri) }.getOrDefault(false)
                say(getString(if (added) R.string.ui_folder_added else R.string.ui_folder_add_failed))
                renderFolders()
            }
        }

    override fun onOptionsItemSelected(item: MenuItem): Boolean {
        if (item.itemId == android.R.id.home) {
            finish()
        }
        return super.onOptionsItemSelected(item)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_settings)

        val toolbar = findViewById<Toolbar>(R.id.toolbar)
        setSupportActionBar(toolbar)
        supportActionBar?.setDisplayHomeAsUpEnabled(true)
        supportActionBar?.title = getString(R.string.title_activity_settings)

        switchIpPermission = findViewById(R.id.switchIpPermission)
        tvPasswordSummary = findViewById(R.id.tvPasswordSummary)
        foldersContainer = findViewById(R.id.foldersContainer)
        tvNoFolders = findViewById(R.id.tvNoFolders)

        findViewById<View>(R.id.rowBatteryOptimization).setOnClickListener {
            showBatteryOptimizationDialog()
        }

        bindIpPermission()
        bindPassword()
        findViewById<MaterialButton>(R.id.btnAddFolder).setOnClickListener {
            selectFolderLauncher.launch(null)
        }
    }

    override fun onResume() {
        super.onResume()
        renderFolders()
        updatePasswordSummary()
        updateBatteryOptimizationSummary()
    }

    // ---------------------------------------------------------------- security

    private fun bindIpPermission() {
        val key = getString(R.string.pref_key_ip_permission_enabled)
        switchIpPermission.isChecked = prefs.getBoolean(key, true)
        switchIpPermission.setOnCheckedChangeListener { _, checked ->
            prefs.edit { putBoolean(key, checked) }
        }
        findViewById<View>(R.id.rowIpPermission).setOnClickListener { switchIpPermission.toggle() }
    }

    private fun bindPassword() {
        findViewById<View>(R.id.rowPassword).setOnClickListener { showPasswordDialog() }
        updatePasswordSummary()
    }

    private fun currentPassword(): String =
        prefs.getString(getString(R.string.pref_key_server_password), null).orEmpty()

    private fun updatePasswordSummary() {
        tvPasswordSummary.text = getString(
            if (currentPassword().isEmpty()) R.string.pref_summary_password_protect_off
            else R.string.pref_summary_password_protect_on
        )
    }

    private fun showPasswordDialog() {
        val current = currentPassword()
        val view = layoutInflater.inflate(R.layout.dialog_password, null)
        val input = view.findViewById<TextInputEditText>(R.id.etPassword)
        input.setText(current)
        input.setSelection(input.text?.length ?: 0)

        val builder = MaterialAlertDialogBuilder(this)
            .setTitle(R.string.pref_dialog_title_set_password)
            .setView(view)
            .setNegativeButton(R.string.cancel, null)
            .setPositiveButton(R.string.ui_save) { _, _ ->
                savePassword(input.text?.toString().orEmpty())
            }
        if (current.isNotEmpty()) {
            builder.setNeutralButton(R.string.ui_remove_password) { _, _ -> savePassword("") }
        }
        builder.show()
    }

    private fun savePassword(value: String) {
        val key = getString(R.string.pref_key_server_password)
        if (value.isEmpty()) {
            prefs.edit { remove(key) }
            say(getString(R.string.password_cleared))
        } else {
            prefs.edit { putString(key, value) }
            say(getString(R.string.password_set))
        }
        updatePasswordSummary()
    }

    // ----------------------------------------------------------- battery optimization

    private fun isIgnoringBatteryOptimizations(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true
        val powerManager = getSystemService(POWER_SERVICE) as PowerManager
        return powerManager.isIgnoringBatteryOptimizations(packageName)
    }

    private fun updateBatteryOptimizationSummary() {
        findViewById<TextView>(R.id.tvBatteryOptimizationSummary).setText(
            if (isIgnoringBatteryOptimizations()) {
                R.string.battery_optimization_disabled_summary
            } else {
                R.string.battery_optimization_summary
            }
        )
    }

    private fun showBatteryOptimizationDialog() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M ||
            isIgnoringBatteryOptimizations()
        ) {
            MaterialAlertDialogBuilder(this)
                .setTitle(R.string.battery_optimization_title)
                .setMessage(R.string.battery_optimization_already_disabled)
                .setPositiveButton(android.R.string.ok, null)
                .show()
            return
        }

        MaterialAlertDialogBuilder(this)
            .setTitle(R.string.battery_optimization_title)
            .setMessage(R.string.battery_optimization_message)
            .setNegativeButton(R.string.battery_optimization_later, null)
            .setPositiveButton(R.string.battery_optimization_enable) { _, _ ->
                val requestIntent = Intent(
                    Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                    Uri.parse("package:$packageName")
                )
                try {
                    startActivity(requestIntent)
                } catch (_: Exception) {
                    try {
                        startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
                    } catch (_: Exception) {
                        say(getString(R.string.battery_optimization_settings_unavailable))
                    }
                }
            }
            .show()
    }

    // ----------------------------------------------------------- shared folders

    private fun renderFolders() {
        val folders = SharedFolderStore.entries(this)
        foldersContainer.removeAllViews()
        tvNoFolders.visibility = if (folders.isEmpty()) View.VISIBLE else View.GONE

        folders.forEach { entry ->
            val row = layoutInflater.inflate(R.layout.item_shared_folder, foldersContainer, false)
            row.findViewById<TextView>(R.id.tvFolderName).text = entry.name
            row.findViewById<TextView>(R.id.tvFolderPath).text = describe(entry.uri)
            row.findViewById<View>(R.id.btnRemoveFolder).setOnClickListener { confirmRemove(entry) }
            foldersContainer.addView(row)
        }
    }

    private fun describe(uri: Uri): String {
        val raw = Uri.decode(uri.lastPathSegment ?: uri.toString())
        return if (raw.startsWith("primary:")) {
            "Internal storage/" + raw.removePrefix("primary:")
        } else {
            raw
        }
    }

    private fun confirmRemove(entry: SharedFolderStore.Entry) {
        MaterialAlertDialogBuilder(this)
            .setTitle(getString(R.string.ui_remove_folder_title, entry.name))
            .setMessage(R.string.ui_remove_folder_message)
            .setNegativeButton(R.string.cancel, null)
            .setPositiveButton(R.string.ui_remove) { _, _ ->
                SharedFolderStore.remove(this, entry.uri)
                renderFolders()
            }
            .show()
    }

    private fun say(message: String) {
        Snackbar.make(findViewById(R.id.settingsRoot), message, Snackbar.LENGTH_SHORT).show()
    }

    override fun onSupportNavigateUp(): Boolean {
        onBackPressedDispatcher.onBackPressed()
        return true
    }
}
