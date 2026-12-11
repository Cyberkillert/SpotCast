package com.cyber.spotcast.util

import android.content.res.ColorStateList
import android.net.Uri
import android.util.LruCache
import android.text.format.DateUtils
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.ImageView
import android.widget.TextView
import androidx.annotation.DrawableRes
import androidx.recyclerview.widget.DiffUtil
import androidx.recyclerview.widget.ListAdapter
import androidx.recyclerview.widget.RecyclerView
import com.google.android.material.card.MaterialCardView
import com.google.android.material.color.MaterialColors
import com.cyber.spotcast.R

/**
 * Lists files and folders. Selection is tracked by URI (not position), so it stays correct when
 * the list is refreshed or re-sorted underneath it.
 */
class FileAdapter(
    private val onItemClick: (FileItem) -> Unit,
    private val onItemLongClick: (FileItem) -> Boolean
) : ListAdapter<FileItem, FileAdapter.ViewHolder>(DIFF) {

    private val selected = LinkedHashSet<Uri>()

    // "1.2 MB · Mar 4, 2025" is rebuilt for every bind while scrolling; remember it per file
    private val metaCache = LruCache<FileItem, String>(512)

    inner class ViewHolder(view: View) : RecyclerView.ViewHolder(view) {
        private val card: MaterialCardView = view as MaterialCardView
        private val iconBox: View = view.findViewById(R.id.flIconBox)
        private val ivIcon: ImageView = view.findViewById(R.id.ivFileIcon)
        private val ivChevron: ImageView = view.findViewById(R.id.ivChevron)
        private val tvName: TextView = view.findViewById(R.id.tvFileName)
        private val tvMeta: TextView = view.findViewById(R.id.tvFileSize)

        // Theme colours are resolved once per row view, not on every bind
        private val folderBg = tint(com.google.android.material.R.attr.colorPrimaryContainer)
        private val folderFg = tint(com.google.android.material.R.attr.colorOnPrimaryContainer)
        private val fileBg = tint(com.google.android.material.R.attr.colorSecondaryContainer)
        private val fileFg = tint(com.google.android.material.R.attr.colorOnSecondaryContainer)

        private fun tint(attr: Int) = ColorStateList.valueOf(MaterialColors.getColor(itemView, attr))

        fun bind(file: FileItem, isSelected: Boolean) {
            tvName.text = file.name
            tvMeta.text = metaCache.get(file) ?: buildMeta(file).also { metaCache.put(file, it) }

            // Folders use the primary tonal pair, files the secondary one
            iconBox.backgroundTintList = if (file.isDirectory) folderBg else fileBg
            ivIcon.imageTintList = if (file.isDirectory) folderFg else fileFg
            ivIcon.setImageResource(if (file.isDirectory) R.drawable.ic_folder else iconFor(file.name))
            ivChevron.visibility = if (file.isDirectory) View.VISIBLE else View.GONE

            card.isChecked = isSelected
            itemView.setOnClickListener { onItemClick(file) }
            itemView.setOnLongClickListener { onItemLongClick(file) }
        }

        private fun buildMeta(file: FileItem): String {
            val base = if (file.isDirectory) itemView.context.getString(R.string.ui_folder_label)
            else FileUtils.formatFileSize(file.size)
            if (file.lastModified <= 0L) return base
            val date = DateUtils.formatDateTime(
                itemView.context,
                file.lastModified,
                DateUtils.FORMAT_SHOW_DATE or DateUtils.FORMAT_ABBREV_MONTH or DateUtils.FORMAT_SHOW_YEAR
            )
            return "$base · $date"
        }
    }

    @DrawableRes
    private fun iconFor(fileName: String): Int {
        return when (fileName.substringAfterLast('.', "").lowercase()) {
            "jpg", "jpeg", "png", "gif", "webp", "bmp", "heic", "heif", "svg" -> R.drawable.ic_file_image
            "mp4", "mkv", "mov", "avi", "webm", "3gp", "m4v" -> R.drawable.ic_file_video
            "mp3", "wav", "flac", "aac", "m4a", "ogg", "opus" -> R.drawable.ic_file_audio
            "zip", "rar", "7z", "tar", "gz", "xz", "bz2" -> R.drawable.ic_file_archive
            "pdf", "doc", "docx", "txt", "md", "odt", "rtf", "xls", "xlsx", "ppt", "pptx",
            "csv", "json", "log", "html", "xml" -> R.drawable.ic_file_doc
            else -> R.drawable.ic_file_generic
        }
    }

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): ViewHolder {
        val view = LayoutInflater.from(parent.context).inflate(R.layout.item_file, parent, false)
        return ViewHolder(view)
    }

    override fun onBindViewHolder(holder: ViewHolder, position: Int) {
        val item = getItem(position)
        holder.bind(item, selected.contains(item.uri))
    }

    /** Replaces the list; selections of items that no longer exist are dropped. */
    fun setFiles(files: List<FileItem>, onCommitted: () -> Unit = {}) {
        selected.retainAll(files.mapTo(HashSet()) { it.uri })
        submitList(files, onCommitted)
    }

    fun toggleSelection(item: FileItem) {
        if (!selected.add(item.uri)) selected.remove(item.uri)
        val index = currentList.indexOfFirst { it.uri == item.uri }
        if (index >= 0) notifyItemChanged(index)
    }

    fun getSelectedItems(): List<FileItem> = currentList.filter { it.uri in selected }

    fun getSelectedItemCount(): Int = selected.size

    fun clearSelections() {
        if (selected.isEmpty()) return
        selected.clear()
        notifyItemRangeChanged(0, itemCount)
    }

    /** Selects everything, or clears the selection if everything is already selected. */
    fun selectAll() {
        if (selected.size == currentList.size) selected.clear()
        else currentList.forEach { selected.add(it.uri) }
        notifyItemRangeChanged(0, itemCount)
    }

    companion object {
        private val DIFF = object : DiffUtil.ItemCallback<FileItem>() {
            override fun areItemsTheSame(a: FileItem, b: FileItem) = a.uri == b.uri
            override fun areContentsTheSame(a: FileItem, b: FileItem) = a == b
        }
    }
}
