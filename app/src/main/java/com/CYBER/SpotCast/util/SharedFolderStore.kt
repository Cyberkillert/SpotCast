package com.cyber.spotcast.util

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.core.content.edit
import androidx.documentfile.provider.DocumentFile
import org.json.JSONArray

/** Persistent SAF grants and the set of folders exposed by the web server. */
object SharedFolderStore {
    const val PREF_KEY = "shared_folder_uris"

    data class Entry(val uri: Uri, val name: String)

    fun entries(context: Context): List<Entry> {
        val prefs = context.getSharedPreferences(Constants.SHARED_PREFS_NAME, Context.MODE_PRIVATE)
        val stored = prefs.getString(PREF_KEY, null)
        val uris = mutableListOf<Uri>()
        if (!stored.isNullOrBlank()) {
            try {
                val array = JSONArray(stored)
                for (i in 0 until array.length()) {
                    val value = array.optString(i)
                    if (value.isNotBlank()) runCatching { Uri.parse(value) }.getOrNull()?.let(uris::add)
                }
            } catch (_: Exception) { }
        }
        if (uris.isEmpty()) prefs.getString(Constants.EXTRA_FOLDER_URI, null)?.let {
            runCatching { Uri.parse(it) }.getOrNull()?.let(uris::add)
        }
        val used = mutableMapOf<String, Int>()
        return uris.distinct().mapNotNull { uri ->
            val document = DocumentFile.fromTreeUri(context, uri) ?: return@mapNotNull null
            if (!document.isDirectory || !document.canRead()) return@mapNotNull null
            val base = document.name?.takeIf { it.isNotBlank() } ?: "Shared folder"
            val count = (used[base] ?: 0) + 1
            used[base] = count
            Entry(uri, if (count == 1) base else "$base ($count)")
        }
    }

    fun add(context: Context, uri: Uri): Boolean {
        val flags = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
        context.contentResolver.takePersistableUriPermission(uri, flags)
        val current = rawUris(context).toMutableList()
        if (current.any { it == uri }) return false
        current.add(uri)
        save(context, current)
        return true
    }

    fun remove(context: Context, uri: Uri): Boolean {
        val current = rawUris(context).toMutableList()
        if (!current.remove(uri)) return false
        save(context, current)
        runCatching {
            context.contentResolver.releasePersistableUriPermission(
                uri,
                Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
            )
        }
        return true
    }

    fun ensureLegacy(context: Context, uri: Uri) {
        if (rawUris(context).isEmpty()) add(context, uri)
    }

    fun uris(context: Context): List<Uri> = entries(context).map { it.uri }

    private fun rawUris(context: Context): List<Uri> {
        val prefs = context.getSharedPreferences(Constants.SHARED_PREFS_NAME, Context.MODE_PRIVATE)
        val stored = prefs.getString(PREF_KEY, null)
        if (stored.isNullOrBlank()) return prefs.getString(Constants.EXTRA_FOLDER_URI, null)
            ?.let { listOf(Uri.parse(it)) } ?: emptyList()
        return try {
            val array = JSONArray(stored)
            (0 until array.length()).mapNotNull { i ->
                array.optString(i).takeIf { it.isNotBlank() }?.let { Uri.parse(it) }
            }.distinct()
        } catch (_: Exception) { emptyList() }
    }

    private fun save(context: Context, uris: List<Uri>) {
        val array = JSONArray()
        uris.forEach { array.put(it.toString()) }
        context.getSharedPreferences(Constants.SHARED_PREFS_NAME, Context.MODE_PRIVATE).edit {
            putString(PREF_KEY, array.toString())
            if (uris.isNotEmpty()) putString(Constants.EXTRA_FOLDER_URI, uris.first().toString())
            else remove(Constants.EXTRA_FOLDER_URI)
        }
    }
}
