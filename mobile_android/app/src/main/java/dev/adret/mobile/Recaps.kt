package dev.adret.mobile

import android.content.Context
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.text.TextUtils
import android.util.Base64
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.HorizontalScrollView
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

private const val MATCH = ViewGroup.LayoutParams.MATCH_PARENT
private const val WRAP = ViewGroup.LayoutParams.WRAP_CONTENT

private fun JSONArray?.all(): List<JSONObject> = (0 until (this?.length() ?: 0)).mapNotNull { this?.optJSONObject(it) }

/** What the PC saw during a block. Straight from the PC when it answers, else the copies on the sync server. */
class Recaps(private val a: MainActivity) {
    private class Row(val id: Long, val from: String, val to: String, val title: String, val line: String, val verdict: String, val kept: RecallRecap? = null)

    private var box: LinearLayout? = null
    private var live: TextView? = null
    private val rows = ArrayList<Row>()

    internal fun attach(fold: MainActivity.Fold): Unit = with(a) {
        live = label("", 13.5f, accent, true).apply { visibility = View.GONE; setPadding(dp(4), dp(4), 0, dp(8)) }.also { fold.body.addView(it) }
        box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }.also { fold.body.addView(it) }
    }

    fun load() {
        val box = box ?: return
        if (a.unlinked) return
        if (box.childCount == 0) box.addView(note("Loading…"))
        a.scope.launch {
            try {
                val got = a.pc("recaps/list")
                rows.clear(); rows += read(got)
                val on = got.optString("live").takeIf { it.isNotBlank() && it != "null" }
                live?.text = "Recording now, $on"
                live?.visibility = if (on != null) View.VISIBLE else View.GONE
                draw(got.optBoolean("off"), rows.size >= PAGE)
            } catch (stop: CancellationException) { throw stop } catch (e: Throwable) {
                live?.visibility = View.GONE
                val kept = runCatching { a.client().recall(30) }.getOrNull()
                if (kept.isNullOrEmpty()) { box.removeAllViews(); box.addView(a.awayRow(a.away(e)) { load() }); return@launch }
                rows.clear()
                rows += kept.map { Row(0, it.startedAt.orEmpty(), it.endedAt.orEmpty(), "", it.summary, "", it) }
                draw(off = false, more = false)
            }
        }
    }

    private fun read(json: JSONObject) = json.optJSONArray("recaps").all().map {
        Row(it.optLong("id"), it.optString("started_at"), it.optString("ended_at"), it.optString("title"), it.optString("line"), it.optString("verdict").takeIf { v -> v != "null" }.orEmpty())
    }

    private fun note(text: String) = a.label(text, 14f, a.muted, false).apply { setPadding(a.dp(4), a.dp(8), 0, a.dp(8)) }

    private fun draw(off: Boolean, more: Boolean): Unit = with(a) {
        val box = box ?: return@with
        box.removeAllViews()
        if (rows.isEmpty()) { box.addView(note(if (off) "Recaps on the phone are turned off on your PC." else "No recaps yet")); return@with }
        box.addView(group { rows.forEach { r -> addView(line(r)) } })
        box.addView(LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL
            addView(linkText("Delete all", muted) { clear() }.apply { setPadding(dp(4), dp(12), dp(12), dp(12)) })
            addView(View(context), LinearLayout.LayoutParams(0, 1, 1f))
            if (more) addView(linkText("Older") { older(this) }.apply { setPadding(dp(12), dp(12), dp(4), dp(12)) })
        })
    }

    private fun older(link: View) {
        link.isEnabled = false
        a.scope.launch {
            runCatching { a.pc("recaps/list", JSONObject().put("offset", rows.size)) }
                .onSuccess { got -> val next = read(got); rows += next; draw(off = false, more = next.size >= PAGE) }
                .onFailure { link.isEnabled = true; a.cheers.show(a.away(it), tone = a.red) }
        }
    }

    private fun span(r: Row) = "${a.prettyDay(day(r.from))}, ${a.shortTime(r.from)} to ${a.shortTime(r.to)}"
    private fun day(iso: String) = runCatching { java.time.Instant.parse(iso).atZone(java.time.ZoneId.systemDefault()).toLocalDate().toString() }.getOrDefault(iso.take(10))

    private fun verdict(of: String): TextView? = if (of.isBlank()) null else with(a) {
        val tone = if (of == "drifted") amber else green
        label(if (of == "drifted") "Drifted" else "On track", 12f, tone, true).apply { setPadding(dp(8), dp(3), dp(8), dp(3)); background = rounded(tint(tone, 34), dp(8), Color.TRANSPARENT) }
    }

    private fun line(r: Row): LinearLayout = with(a) {
        LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(0, dp(12), 0, dp(12))
            addView(LinearLayout(context).apply {
                gravity = Gravity.CENTER_VERTICAL
                addView(label(r.title.ifBlank { "Screen recap" }, 15f, textColor, true).apply { maxLines = 1; ellipsize = TextUtils.TruncateAt.END }, LinearLayout.LayoutParams(0, WRAP, 1f).also { it.marginEnd = dp(8) })
                verdict(r.verdict)?.let { addView(it) }
            })
            addView(label(span(r), 12.5f, faint, false).apply { setPadding(0, dp(2), 0, 0) })
            if (r.line.isNotBlank()) addView(label(r.line, 13.5f, muted, false).apply { maxLines = 2; ellipsize = TextUtils.TruncateAt.END; setPadding(0, dp(4), 0, 0) })
            role()
            setOnClickListener { hapticTap(this); open(r) }
        }
    }

    // ── one recap ───────────────────────────────────────────────────────────
    private fun open(r: Row): Unit = with(a) {
        val sheet = openSheet(r.title.ifBlank { "Screen recap" })
        val body = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; minimumHeight = dp(260) }
        sheet.head.addView(label(r.title.ifBlank { "Screen recap" }, 19f, textColor, true).apply { maxLines = 2; ellipsize = TextUtils.TruncateAt.END; setPadding(0, dp(2), 0, dp(4)) })
        sheet.body.addView(LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL
            addView(label(span(r), 13.5f, muted, false), LinearLayout.LayoutParams(0, WRAP, 1f))
            verdict(r.verdict)?.let { addView(it) }
        })
        sheet.body.addView(body, LinearLayout.LayoutParams(MATCH, WRAP))
        body.addView(words(r.kept?.summary ?: r.line))
        sheet.show()
        r.kept?.let { kept -> pictures(kept.frames.map { it.b64 })?.let { body.addView(it) }; return@with }
        scope.launch {
            val got = runCatching { pc("recaps/open", JSONObject().put("id", r.id)) }
            if (!sheet.isAttachedToWindow) return@launch
            got.onSuccess { full ->
                body.removeAllViews()
                time(full.optJSONArray("strip").all())?.let { body.addView(it) }
                body.addView(words(full.optString("summary")))
                full.optString("next").takeIf { it.isNotBlank() }?.let { body.addView(next(it, r.title, sheet)) }
                pictures(full.optJSONArray("pictures").all().map { it.optString("b64") })?.let { body.addView(it) }
                val pages = full.optJSONArray("pages").all()
                if (pages.isNotEmpty()) body.addView(LinearLayout(this@with).apply {
                    orientation = LinearLayout.VERTICAL
                    setPadding(0, dp(10), 0, 0)
                    pages.forEach { p -> addView(page(shortTime(p.optString("at")), p.optString("name"), p.optString("heads"))) }
                })
                body.addView(LinearLayout(this@with).apply {
                    gravity = Gravity.END
                    addView(linkText("Delete recap", red) { remove(r, sheet) }.apply { setPadding(dp(12), dp(14), dp(4), dp(10)) })
                })
            }.onFailure { body.addView(note(away(it))) }
        }
    }

    private fun words(text: String) = a.label(text, 15f, a.textColor, false).apply { setLineSpacing(a.dp(3).toFloat(), 1f); setPadding(0, a.dp(12), 0, a.dp(4)); setTextIsSelectable(true) }

    /** On the task, off it, away: one line for the whole block. */
    private fun time(strip: List<JSONObject>): View? = with(a) {
        if (strip.isEmpty()) return null
        val tones = linkedMapOf("on" to Triple("On task", accent, accent), "off" to Triple("Off task", amber, amber), "away" to Triple("Away", muted, border2))
        LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(0, dp(14), 0, 0)
            addView(Strip(context, strip.mapNotNull { s -> tones[s.optString("kind")]?.let { Triple(s.optDouble("at").toFloat(), s.optDouble("size").toFloat(), it.third) } }, border), LinearLayout.LayoutParams(MATCH, dp(10)))
            addView(LinearLayout(context).apply {
                setPadding(0, dp(8), 0, 0)
                tones.forEach { (kind, t) ->
                    val ms = strip.filter { it.optString("kind") == kind }.sumOf { it.optLong("ms") }
                    if (ms >= 30_000) addView(label("${t.first} ${maxOf(1, Math.round(ms / 60_000f))} min", 13f, t.second, false).apply { setPadding(0, 0, dp(16), 0) })
                }
            })
        }
    }

    private class Strip(context: Context, private val parts: List<Triple<Float, Float, Int>>, private val base: Int) : View(context) {
        private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
        init { outlineProvider = object : android.view.ViewOutlineProvider() { override fun getOutline(v: View, o: android.graphics.Outline) = o.setRoundRect(0, 0, v.width, v.height, v.height / 2f) }; clipToOutline = true }
        override fun onDraw(canvas: Canvas) {
            canvas.drawColor(base)
            parts.forEach { (at, size, tone) -> paint.color = tone; canvas.drawRect(at * width, 0f, (at + size) * width, height.toFloat(), paint) }
        }
    }

    private fun next(name: String, task: String, sheet: Sheet): View = with(a) {
        LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL
            background = rounded(panel2, dp(16), Color.TRANSPARENT)
            setPadding(dp(14), dp(8), dp(8), dp(8))
            addView(LinearLayout(context).apply {
                orientation = LinearLayout.VERTICAL
                addView(label("Go on with", 12f, muted, false))
                addView(label(name, 14.5f, textColor, true).apply { maxLines = 2; ellipsize = TextUtils.TruncateAt.END })
            }, LinearLayout.LayoutParams(0, WRAP, 1f))
            addView(linkText("Start") { sheet.close(); startFocusOn(task.ifBlank { name }, 25, tasks.firstOrNull { it.title.equals(task, true) }?.id) }.apply { setPadding(dp(14), dp(14), dp(8), dp(14)) })
            layoutParams = LinearLayout.LayoutParams(MATCH, WRAP).also { it.topMargin = dp(12) }
        }
    }

    private fun page(at: String, name: String, heads: String): View = with(a) {
        LinearLayout(this).apply {
            setPadding(0, dp(7), 0, dp(7))
            addView(label(at, 13f, faint, false).apply { fontFeatureSettings = "tnum" }, LinearLayout.LayoutParams(dp(50), WRAP))
            addView(LinearLayout(context).apply {
                orientation = LinearLayout.VERTICAL
                addView(label(name, 14f, textColor, false).apply { maxLines = 2; ellipsize = TextUtils.TruncateAt.END })
                if (heads.isNotBlank()) addView(label(heads, 12.5f, muted, false).apply { maxLines = 2; ellipsize = TextUtils.TruncateAt.END })
            }, LinearLayout.LayoutParams(0, WRAP, 1f))
        }
    }

    private fun pictures(shots: List<String>): View? = with(a) {
        val maps = shots.mapNotNull { runCatching { Base64.decode(it, Base64.DEFAULT).let { b -> BitmapFactory.decodeByteArray(b, 0, b.size) } }.getOrNull() }
        if (maps.isEmpty()) return null
        HorizontalScrollView(this).apply {
            isHorizontalScrollBarEnabled = false
            setPadding(0, dp(12), 0, 0)
            addView(LinearLayout(context).apply {
                maps.forEach { m -> addView(ImageView(context).apply { setImageBitmap(m); scaleType = ImageView.ScaleType.CENTER_CROP; background = rounded(panel2, dp(12), Color.TRANSPARENT); clipToOutline = true }, LinearLayout.LayoutParams(dp(220), dp(124)).also { it.marginEnd = dp(8) }) }
            })
        }
    }

    private fun remove(r: Row, sheet: Sheet): Unit = with(a) {
        android.app.AlertDialog.Builder(this).setTitle("Delete this recap?").setMessage("It is deleted on your PC too, with its pictures.")
            .setPositiveButton("Delete") { _, _ ->
                scope.launch { runCatching { pc("recaps/remove", JSONObject().put("id", r.id)) }.onSuccess { sheet.close(); load() }.onFailure { cheers.show(away(it), tone = red) } }
            }.setNegativeButton("Cancel", null).show()
    }

    private fun clear(): Unit = with(a) {
        android.app.AlertDialog.Builder(this).setTitle("Delete all recaps?").setMessage("They are deleted on your PC too, and can't be brought back.")
            .setPositiveButton("Delete") { _, _ ->
                scope.launch { runCatching { pc("recaps/clear") }.onSuccess { cheers.show("All recaps deleted", tone = accent); load() }.onFailure { cheers.show(away(it), tone = red) } }
            }.setNegativeButton("Cancel", null).show()
    }

    private companion object { const val PAGE = 15 }
}
