package com.cyber.spotcast.util

import android.net.Uri

data class FileItem(
    val name: String,
    val size: Long,
    val lastModified: Long,
    val uri: Uri,
    val isDirectory: Boolean = false,
    val mimeType: String? = null
)
