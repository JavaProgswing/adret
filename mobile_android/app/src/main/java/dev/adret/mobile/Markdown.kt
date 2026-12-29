package dev.adret.mobile

import android.content.Intent
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.net.Uri
import android.text.SpannableStringBuilder
import android.text.Spanned
import android.text.method.LinkMovementMethod
import android.text.style.BackgroundColorSpan
import android.text.style.ClickableSpan
import android.text.style.ForegroundColorSpan
import android.text.style.LeadingMarginSpan
import android.text.style.RelativeSizeSpan
import android.text.style.StrikethroughSpan
import android.text.style.StyleSpan
import android.text.style.TypefaceSpan
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.LinearLayout

/** One checkbox line of a note, as electron/services/note-lists.cjs sees it. */
class Box(val line: Int, val raw: String, val text: String, val done: Boolean, val depth: Int)

object Notes {
    private val BOX = Regex("^(\\s*(?:[-*+]|\\d+[.)])\\s+\\[)([ xX])(]\\s+)(.*)$")
    fun box(line: Int, raw: String): Box? = BOX.matchEntire(raw)?.takeIf { it.groupValues[4].isNotBlank() }?.let {
        Box(line, raw, it.groupValues[4].trim(), it.groupValues[2] != " ", (raw.takeWhile { c -> c.isWhitespace() }.replace("\t", "  ").length / 2).coerceAtMost(3))
    }
    fun ticked(body: String, box: Box): String = body.split("\n").mapIndexed { i, l ->
        if (i != box.line) l else BOX.matchEntire(l.removeSuffix("\r"))?.let { m -> m.groupValues[1] + (if (box.done) " " else "x") + m.groupValues[3] + m.groupValues[4] } ?: l
    }.joinToString("\n")
}

/** A note as it reads, not as it is typed. Checkboxes can be ticked. */
internal fun MainActivity.markdown(body: String, title: String = "", onTick: ((Box) -> Unit)? = null): LinearLayout {
    val out = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
    val run = SpannableStringBuilder()
    fun spanned(from: Int, vararg spans: Any) = spans.forEach { run.setSpan(it, from, run.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE) }
    fun flush() {
        while (run.isNotEmpty() && run.last() == '\n') run.delete(run.length - 1, run.length)
        while (run.isNotEmpty() && run.first() == '\n') run.delete(0, 1)
        if (run.isNotEmpty()) out.addView(label("", 15f, textColor, false).apply {
            text = SpannableStringBuilder(run)
            setLineSpacing(dp(4).toFloat(), 1f)
            setPadding(0, dp(4), 0, dp(6))
            setLinkTextColor(accent)
            highlightColor = Color.TRANSPARENT
            movementMethod = LinkMovementMethod.getInstance()
        })
        run.clear()
    }
    var code = false
    // Comments that only programs read stay out of the page.
    val text = body.replace("\r\n", "\n").let { b -> Regex("^---\n[\\s\\S]*?\n---\n?").find(b)?.let { m -> "\n".repeat(m.value.count { it == '\n' }) + b.drop(m.value.length) } ?: b }
    text.split("\n").forEachIndexed { i, raw ->
        val t = raw.trim()
        if (t.startsWith("```") || t.startsWith("~~~")) { code = !code; return@forEachIndexed }
        if (t.startsWith("<!--") && t.endsWith("-->")) return@forEachIndexed
        val from = run.length
        if (code) { run.append(raw); spanned(from, TypefaceSpan("monospace"), RelativeSizeSpan(.9f), ForegroundColorSpan(muted)); run.append("\n"); return@forEachIndexed }
        val box = Notes.box(i, raw)
        if (box != null) { flush(); out.addView(boxRow(box, onTick)); return@forEachIndexed }
        val head = Regex("^(#{1,6})\\s+(.*)").find(t)
        // The page already shows its title.
        if (head != null && out.childCount == 0 && run.isBlank() && head.groupValues[2].trim().equals(title.trim(), true)) return@forEachIndexed
        val bullet = Regex("^(\\s*)(?:[-*+]|(\\d+)[.)])\\s+(.*)").find(raw)
        when {
            head != null -> {
                flush()
                inline(run, head.groupValues[2])
                spanned(0, StyleSpan(Typeface.BOLD), RelativeSizeSpan(listOf(1.3f, 1.18f, 1.08f).getOrElse(head.groupValues[1].length - 1) { 1f }))
                flush()
            }
            t.isNotEmpty() && t.length >= 3 && t.all { it == '-' || it == '*' || it == '_' } -> { flush(); out.addView(hairline(), LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(1)).also { it.setMargins(0, dp(8), 0, dp(8)) }) }
            Regex("^\\|?[\\s:|-]+\\|[\\s:|-]*$").matches(t) -> {}
            t.startsWith("|") -> { inline(run, t.trim('|').split('|').joinToString("   ") { it.trim() }); run.append("\n") }
            t.startsWith(">") -> { inline(run, t.dropWhile { it == '>' || it == ' ' }.replace(Regex("^\\[!\\w+][-+]?\\s*"), "")); spanned(from, ForegroundColorSpan(muted), LeadingMarginSpan.Standard(dp(14))); run.append("\n") }
            bullet != null -> {
                val deep = dp(6 + 16 * (bullet.groupValues[1].replace("\t", "  ").length / 2).coerceAtMost(4))
                run.append(if (bullet.groupValues[2].isNotEmpty()) bullet.groupValues[2] + ".  " else "•  ")
                inline(run, bullet.groupValues[3])
                spanned(from, LeadingMarginSpan.Standard(deep, deep + dp(16)))
                run.append("\n")
            }
            else -> { inline(run, raw.trimEnd()); if (!(t.isEmpty() && run.endsWith("\n\n"))) run.append("\n") }
        }
    }
    flush()
    return out
}

private fun MainActivity.boxRow(b: Box, onTick: ((Box) -> Unit)?): View = LinearLayout(this).apply {
    orientation = LinearLayout.HORIZONTAL
    gravity = Gravity.CENTER_VERTICAL
    minimumHeight = dp(44)
    setPadding(dp(18 * b.depth), 0, 0, 0)
    background = rippleRounded(Color.TRANSPARENT, dp(10), Color.TRANSPARENT)
    val ring = CheckRing(context, faint, green, bg, 0f, b.done)
    addView(ring, LinearLayout.LayoutParams(dp(21), dp(21)).also { it.marginEnd = dp(13) })
    val words = SpannableStringBuilder().also { inline(it, b.text) }
    addView(label("", 15f, if (b.done) faint else textColor, false).apply {
        text = words
        if (b.done) paintFlags = paintFlags or Paint.STRIKE_THRU_TEXT_FLAG
    }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
    contentDescription = words.toString()
    role(android.widget.CheckBox::class.java.name, checked = b.done)
    if (onTick != null) setOnClickListener {
        hapticConfirm(this)
        if (!b.done) ring.finish()
        isClickable = false
        postDelayed({ onTick(b) }, if (b.done || !Motion.on) 0 else 320)
    }
}

private val INLINE = Regex("`([^`]+)`|\\*\\*(.+?)\\*\\*|__(.+?)__|~~(.+?)~~|==(.+?)==|(?<![\\w*])\\*([^*\\s][^*]*?)\\*(?!\\w)|(?<!\\w)_([^_\\s][^_]*?)_(?!\\w)|!?\\[\\[([^\\]|]+)(?:\\|([^\\]]+))?]]|!?\\[([^\\]]*)]\\((\\S+?)(?:\\s+\"[^\"]*\")?\\)|(https?://[^\\s<>)]+)")

private fun MainActivity.inline(out: SpannableStringBuilder, text: String) {
    var at = 0
    for (m in INLINE.findAll(text)) {
        out.append(text, at, m.range.first)
        at = m.range.last + 1
        val g = m.groupValues
        val from = out.length
        fun put(s: String, vararg spans: Any) { out.append(s); spans.forEach { out.setSpan(it, from, out.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE) } }
        fun link(s: String, url: String) {
            if (!url.startsWith("http")) { put(s, ForegroundColorSpan(accent)); return }
            put(s, object : ClickableSpan() {
                override fun onClick(v: View) { runCatching { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) } }
                override fun updateDrawState(d: android.text.TextPaint) { d.color = accent }
            })
        }
        when {
            g[1].isNotEmpty() -> put(g[1], TypefaceSpan("monospace"), RelativeSizeSpan(.92f), BackgroundColorSpan(panel2))
            g[2].isNotEmpty() -> put(g[2], StyleSpan(Typeface.BOLD))
            g[3].isNotEmpty() -> put(g[3], StyleSpan(Typeface.BOLD))
            g[4].isNotEmpty() -> put(g[4], StrikethroughSpan())
            g[5].isNotEmpty() -> put(g[5], BackgroundColorSpan(tint(amber, 60)))
            g[6].isNotEmpty() -> put(g[6], StyleSpan(Typeface.ITALIC))
            g[7].isNotEmpty() -> put(g[7], StyleSpan(Typeface.ITALIC))
            g[8].isNotEmpty() -> put(g[9].ifBlank { g[8].substringAfterLast('/') }, ForegroundColorSpan(accent))
            g[11].isNotEmpty() -> link(g[10].ifBlank { g[11] }, g[11])
            g[12].isNotEmpty() -> link(g[12], g[12])
        }
    }
    out.append(text, at, text.length)
}
