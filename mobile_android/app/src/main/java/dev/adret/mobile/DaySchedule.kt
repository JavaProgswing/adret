package dev.adret.mobile

import android.view.Gravity
import android.view.ViewGroup
import android.widget.LinearLayout
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.time.LocalDate
import java.time.LocalTime

private const val FULL = ViewGroup.LayoutParams.MATCH_PARENT
private const val FIT = ViewGroup.LayoutParams.WRAP_CONTENT

/** A class, an event or a planned task with its place on the clock. */
data class AdretBlock(val date: String, val title: String, val kind: String, val detail: String, val start: String, val end: String, val taskId: String?, val done: Boolean)

internal fun readBlocks(rows: JSONArray?): List<AdretBlock> = (0 until (rows?.length() ?: 0)).mapNotNull { rows?.optJSONObject(it) }.map { o ->
    AdretBlock(o.optString("date"), o.optString("title"), o.optString("kind"), o.optString("detail"), o.optString("start"), o.optString("end"),
        o.optString("task_id").takeIf { it.isNotBlank() && it != "null" }, o.optBoolean("done"))
}

private fun minutes(clock: String): Int = runCatching { LocalTime.parse(clock).let { it.hour * 60 + it.minute } }.getOrDefault(0)

/** One line of a day: when, what, and at most one thing to do about it. */
private fun MainActivity.blockRow(start: String, end: String, title: String, detail: String, kind: String, action: String? = null, faded: Boolean = false, run: (() -> Unit)? = null): LinearLayout =
    LinearLayout(this).apply {
        orientation = LinearLayout.HORIZONTAL
        gravity = Gravity.CENTER_VERTICAL
        minimumHeight = dp(56)
        setPadding(0, dp(4), 0, dp(4))
        if (faded) alpha = .55f
        addView(LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(dp(50), FIT)
            addView(label(start, 14f, textColor, false).apply { fontFeatureSettings = "tnum" })
            addView(label(end, 12f, muted, false).apply { fontFeatureSettings = "tnum" })
        })
        addView(tile(Kinds.of(title, detail) ?: when (kind) { "class" -> "book"; "event" -> "calendar"; else -> "task" }))
        addView(LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, FIT, 1f)
            addView(label(title, 14.5f, textColor, false).apply { maxLines = 2; ellipsize = android.text.TextUtils.TruncateAt.END })
            if (detail.isNotBlank()) addView(label(detail, 12f, muted, false).apply { maxLines = 1; ellipsize = android.text.TextUtils.TruncateAt.END })
        })
        // A word is something to do; without one, the mark takes the row away.
        if (run != null) addView(label(action ?: "×", if (action == null) 20f else 13.5f, if (action == null) muted else accent, action != null).apply {
            minHeight = dp(48)
            minWidth = dp(44)
            gravity = Gravity.CENTER_VERTICAL or Gravity.END
            setPadding(dp(14), 0, dp(2), 0)
            contentDescription = if (action == null) "Leave out $title" else "$action $title"
            role()
            setOnClickListener { hapticTap(this); run() }
        })
    }

/** Fills the Schedule part of Today: what is left of today, or tomorrow once today is over. */
internal fun MainActivity.fillSchedule(fold: MainActivity.Fold, blocks: List<AdretBlock>) {
    val today = LocalDate.now().toString()
    val now = LocalTime.now().let { it.hour * 60 + it.minute }
    val left = blocks.filter { it.date == today && minutes(it.end) > now }
    val rows = left.ifEmpty { blocks.filter { it.date > today } }
    fold.body.removeAllViews()
    fold.view.visibility = if (rows.isEmpty()) android.view.View.GONE else android.view.View.VISIBLE
    if (rows.isEmpty()) return
    val first = rows.first()
    fold.summary.text = when {
        left.isEmpty() -> "Tomorrow, ${first.start}"
        minutes(first.start) <= now -> "Now, until ${first.end}"
        else -> "Next at ${first.start}"
    }
    // Only the block that is on, or the next one, can be started.
    val ready = left.firstOrNull { it.taskId != null && !it.done && minutes(it.start) <= now + 30 }
    fold.body.addView(group {
        rows.forEach { b ->
            val start = if (b !== ready || focus.running) null else ({
                startFocusOn(b.title, (minutes(b.end) - maxOf(now, minutes(b.start))).coerceIn(5, 240), b.taskId)
            })
            addView(blockRow(b.start, b.end, b.title, if (b.done) "Done" else b.detail, if (b.taskId != null) "task" else b.kind, "Start", b.done, start))
        }
    })
}

/** Whether today still has planned work ahead, so planning it again is not offered. */
internal fun plannedToday(blocks: List<AdretBlock>): Boolean {
    val now = LocalTime.now().let { it.hour * 60 + it.minute }
    return blocks.any { it.taskId != null && !it.done && it.date == LocalDate.now().toString() && minutes(it.end) > now }
}

/** The PC fits the open tasks between what is fixed; here each one can be left out before it is saved. */
internal fun MainActivity.openDayPlan(date: String? = null) {
    val sheet = openSheet("Plan the day")
    val body = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; minimumHeight = dp(220) }
    sheet.body.addView(body, LinearLayout.LayoutParams(FULL, FIT))
    val out = mutableSetOf<String>()

    fun save(button: android.view.View) {
        button.isEnabled = false
        scope.launch {
            val got = withContext(Dispatchers.IO) { runCatching { lanLink.desk("plan/save", JSONObject().put("out", JSONArray(out.toList()))) } }
            got.onSuccess { r ->
                sheet.close()
                takeBlocks(r)
                val ids = r.optJSONArray("ids") ?: JSONArray()
                cheers.show(if (ids.length() == 1) "1 block added" else "${ids.length()} blocks added", tone = accent, undo = {
                    scope.launch { withContext(Dispatchers.IO) { runCatching { lanLink.desk("plan/undo", JSONObject().put("ids", ids)) } }.onSuccess { takeBlocks(it) } }
                })
            }.onFailure { button.isEnabled = true; cheers.show(away(it), tone = red) }
        }
    }

    fun draw(json: JSONObject): Unit = Motion.redraw(body) {
        body.removeAllViews()
        val rows = (0 until (json.optJSONArray("rows")?.length() ?: 0)).mapNotNull { json.optJSONArray("rows")?.optJSONObject(it) }
        val kept = rows.filter { it.optBoolean("fixed") || it.optString("start") !in out }
        val mine = kept.count { !it.optBoolean("fixed") }
        val day = LocalDate.parse(json.getString("date"))
        body.addView(label(when (day) { LocalDate.now() -> "Today"; LocalDate.now().plusDays(1) -> "Tomorrow"; else -> dayLabel(day.toString()) }, 18f, textColor, true).apply { setPadding(0, 0, 0, dp(8)) })
        if (rows.none { !it.optBoolean("fixed") }) {
            body.addView(label(if (json.optJSONArray("left")?.length() ?: 0 > 0) "No room is left for the open tasks." else "Nothing due needs a place.", 14.5f, muted, false).apply { setPadding(0, dp(8), 0, dp(16)) })
            return@redraw
        }
        kept.forEach { r ->
            val fixed = r.optBoolean("fixed")
            val drop: (() -> Unit)? = if (fixed) null else ({ out += r.optString("start"); draw(json) })
            body.addView(blockRow(r.optString("start"), r.optString("end"), r.optString("title"), r.optString("detail"), r.optString("kind"), null, fixed, drop).also { Motion.key(it, r.optString("start") + r.optString("title")) })
        }
        val left = json.optJSONArray("left")
        if ((left?.length() ?: 0) > 0) body.addView(label("No room for " + (0 until minOf(2, left!!.length())).joinToString(", ") { left.optString(it) } + if (left.length() > 2) " and ${left.length() - 2} more" else "", 13f, muted, false).apply { setPadding(0, dp(10), 0, dp(6)) })
        sheet.foot.removeAllViews()
        lateinit var add: android.widget.Button
        add = wideButton("Add to schedule") { save(add) }.apply { isEnabled = mine > 0; alpha = if (mine > 0) 1f else .5f }
        sheet.foot.addView(add)
    }

    body.addView(label("Fitting your tasks in…", 14.5f, muted, false).apply { setPadding(0, dp(16), 0, dp(16)) })
    sheet.show()
    scope.launch {
        val got = withContext(Dispatchers.IO) { runCatching { lanLink.desk("plan/day", JSONObject().apply { if (date != null) put("date", date) }) } }
        if (!sheet.isAttachedToWindow) return@launch
        got.onSuccess { draw(it) }.onFailure { body.removeAllViews(); body.addView(label(away(it), 14.5f, muted, false).apply { setPadding(0, dp(16), 0, dp(16))}) }
    }
}
