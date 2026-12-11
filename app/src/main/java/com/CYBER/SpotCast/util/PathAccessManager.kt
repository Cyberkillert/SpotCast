package com.cyber.spotcast.util

import android.content.Context
import android.net.Uri
import org.json.JSONObject
import java.io.File

/**
 * Per-path permissions enforced by the HTTP server. Rules inherit from the closest
 * configured parent path. Unconfigured paths are denied.
 */
object PathAccessManager {
    private const val PREFS = "transfer_path_access"
    private const val RULES = "rules"

    data class Access(val read: Boolean = false, val write: Boolean = false, val delete: Boolean = false)

    private fun canonical(path: String): String = File(path).canonicalFile.path.trimEnd('/').ifEmpty { "/" }

    fun set(context: Context, path: String, access: Access) {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val json = try { JSONObject(prefs.getString(RULES, "{}") ?: "{}") } catch (_: Exception) { JSONObject() }
        json.put(canonical(path), JSONObject()
            .put("read", access.read).put("write", access.write).put("delete", access.delete))
        prefs.edit().putString(RULES, json.toString()).apply()
    }

    fun get(context: Context, path: String): Access {
        val target = canonical(path)
        val json = try {
            JSONObject(context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(RULES, "{}") ?: "{}")
        } catch (_: Exception) { JSONObject() }
        var current = File(target)
        while (true) {
            val key = canonical(current.path)
            if (json.has(key)) {
                val rule = json.optJSONObject(key) ?: JSONObject()
                return Access(rule.optBoolean("read"), rule.optBoolean("write"), rule.optBoolean("delete"))
            }
            val parent = current.parentFile ?: break
            current = parent
        }
        return Access()
    }

    fun allowed(context: Context, uri: Uri, operation: String): Boolean {
        if (uri.scheme != "file") return false
        val path = uri.path ?: return false
        val access = get(context, path)
        return when (operation) {
            "read" -> access.read
            "write" -> access.write
            "delete" -> access.delete
            else -> false
        }
    }

    fun snapshot(context: Context): JSONObject = try {
        JSONObject(context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(RULES, "{}") ?: "{}")
    } catch (_: Exception) { JSONObject() }
}
