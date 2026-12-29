package dev.adret.mobile

import android.annotation.SuppressLint
import android.app.DatePickerDialog
import android.app.TimePickerDialog
import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.text.InputType
import android.text.TextUtils
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter

private const val MATCH = ViewGroup.LayoutParams.MATCH_PARENT
private const val WRAP = ViewGroup.LayoutParams.WRAP_CONTENT
private const val HOUR = 3_600_000L

private class Piece(val from: Long, val to: Long, val kind: String)
private class Session(val title: String, val kind: String, val from: Long, val to: Long, val minutes: Int)

/** The day on a line: what the PC saw, what the timers say, and the hours under both. */
@SuppressLint("ViewConstructor")
private class DayLine(context: Context, private val rows: List<Pair<String, List<Piece>>>, private val color: (String) -> Int, private val ink: Int, private val track: Int) : View(context) {
    private val d = resources.displayMetrics.density
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val words = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = ink; textSize = 12.5f * resources.displayMetrics.scaledDensity.coerceAtMost(d * 1.3f) }
    private val all = rows.flatMap { it.second }
    private fun hour(ms: Long) = Instant.ofEpochMilli(ms).atZone(ZoneId.systemDefault()).truncatedTo(java.time.temporal.ChronoUnit.HOURS).toInstant().toEpochMilli()
    private val from = hour(all.minOf { it.from })
    private val to = maxOf(from + 4 * HOUR, hour(all.maxOf { it.to } + HOUR - 1))

    override fun onMeasure(w: Int, h: Int) = setMeasuredDimension(MeasureSpec.getSize(w), ((rows.size * 46 + 18) * d).toInt())
    override fun onDraw(c: Canvas) {
        fun x(ms: Long) = (ms - from).toFloat() / (to - from) * width
        rows.forEachIndexed { i, (name, pieces) ->
            val y = i * 46 * d
            c.drawText(name, 0f, y + 13 * d, words)
            val top = y + 20 * d; val foot = top + 14 * d
            paint.color = track
            c.drawRoundRect(0f, top, width.toFloat(), foot, 4 * d, 4 * d, paint)
            pieces.forEach { paint.color = color(it.kind); c.drawRoundRect(x(it.from), top, maxOf(x(it.to) - d, x(it.from) + 2 * d), foot, 3 * d, 3 * d, paint) }
        }
        val hours = ((to - from) / HOUR).toInt()
        val step = maxOf(1, (hours + 4) / 5)
        for (i in 0 until hours step step) c.drawText(Instant.ofEpochMilli(from + i * HOUR).atZone(ZoneId.systemDefault()).format(DateTimeFormatter.ofPattern("HH:mm")), x(from + i * HOUR), height - 3 * d, words)
    }
}

/** Focus by day: how the week went, what is left of a day, and every saved session. */
class DaysPanel(private val a: MainActivity) {
    private var box: LinearLayout? = null
    var date: LocalDate = LocalDate.now()
        private set
    private var weekEnd: LocalDate = LocalDate.now()
    private var week: Map<String, Int> = emptyMap()
    private var time: JSONObject? = null
    private var day: JSONObject? = null
    private var error: String? = null
    private var all = false
    private var job: Job? = null
    private val kept by lazy { Kept(a) }
    private fun weekOf(json: JSONObject): Map<String, Int> = json.optJSONObject("days").let { o -> o?.keys()?.asSequence()?.associateWith { k -> o.optInt(k) }.orEmpty() }

    // An answer covers two weeks up to its day; what is known about other days stays.
    private fun learn(json: JSONObject) { week = week + weekOf(json) }

    fun attach(body: LinearLayout) { box = LinearLayout(a).apply { orientation = LinearLayout.VERTICAL }.also { body.addView(it) }; load() }

    private fun sum(end: LocalDate) = (0..6L).sumOf { week["${end.minusDays(it)}"] ?: 0 }
    /** Focus on every device, once it is known. */
    val minutesToday get() = week["${LocalDate.now()}"] ?: 0
    val minutesWeek get() = sum(LocalDate.now())

    fun load() {
        box ?: return
        val today = LocalDate.now()
        if (date > today) date = today
        if (date > weekEnd || weekEnd > today) weekEnd = minOf(today, date.plusDays(6)).let { if (date.plusDays(6) >= today) today else date }
        if (date < weekEnd.minusDays(6)) weekEnd = date.plusDays(6).coerceAtMost(today)
        // The last copy is there at once; the PC's answer replaces it.
        if (!a.unlinked) {
            if (time == null) time = kept.get("time:$date")
            if (day == null) day = kept.get("day:$date")
            if (week.isEmpty()) kept.get("time:$weekEnd")?.let { learn(it) }
        }
        job?.cancel()
        job = a.scope.launch {
            try {
                if (a.unlinked) alone() else {
                    val at = JSONObject().put("date", "$date")
                    val asked = date
                    val now = a.pc("time", at)
                    val ends = if (weekEnd == asked) now else a.pc("time", JSONObject().put("date", "$weekEnd"))
                    val said = a.pc("day", at)
                    time = now; day = said; learn(ends)
                    kept.put("time:$asked", now); kept.put("day:$asked", said)
                    if (weekEnd != asked) kept.put("time:$weekEnd", ends)
                    kept.trim("time:", 21); kept.trim("day:", 21)
                }
                error = null
                a.activityTab.drawNumbers()
            } catch (stop: CancellationException) { throw stop } catch (e: Throwable) { error = a.away(e) }
            draw()
        }
        draw()
    }

    // Without a PC the phone's own blocks are the record.
    private suspend fun alone() {
        val zone = ZoneId.systemDefault()
        val rows = a.client().focusSessions()
        fun of(s: JSONObject) = runCatching { Instant.parse(s.optString("started_at")).atZone(zone).toLocalDate() }.getOrNull()
        week = rows.filter { it.optString("kind", "focus") == "focus" }.groupBy { "${of(it)}" }.mapValues { (_, s) -> s.sumOf { it.optInt("minutes") } }
        time = JSONObject().put("rows", JSONArray().also { out ->
            rows.filter { of(it) == date }.forEach { s -> out.put(JSONObject().put("title", s.optString("title")).put("kind", if (s.optString("kind", "focus") == "focus") "productive" else s.optString("kind")).put("from", s.optString("started_at")).put("to", s.optString("ended_at")).put("minutes", s.optInt("minutes"))) }
        }).put("done", JSONArray().also { out -> a.tasks.filter { !it.open() && it.doneDay() == date }.forEach { out.put(JSONObject().put("title", it.title).put("at", it.doneAt)) } })
        day = null
    }

    private fun ms(iso: String) = runCatching { Instant.parse(iso).toEpochMilli() }.getOrNull() ?: runCatching { java.time.OffsetDateTime.parse(iso).toInstant().toEpochMilli() }.getOrDefault(0L)
    private fun clock(ms: Long): String = Instant.ofEpochMilli(ms).atZone(ZoneId.systemDefault()).format(DateTimeFormatter.ofPattern("HH:mm"))
    private fun went(kind: String) = when (kind) { "work", "productive", "focus" -> Went.PRODUCTIVE; "play", "leisure" -> Went.LEISURE; "rest", "break" -> Went.REST; else -> Went.OTHER }
    private fun hue(kind: String) = went(kind).color(a.paper)
    private fun go(d: LocalDate) { date = d; all = false; time = null; day = null; load() }

    fun draw(): Unit = with(a) {
        val out = box ?: return@with
        out.removeAllViews()
        val today = LocalDate.now()
        val now = sum(weekEnd); val then = sum(weekEnd.minusDays(7))
        val compared = when { now == 0 -> ""; then == 0 -> "${fmtMins(now)} in 7 days"; now == then -> "${fmtMins(now)} in 7 days, same as before"; else -> "${fmtMins(now)} in 7 days, ${fmtMins(kotlin.math.abs(now - then))} ${if (now > then) "more" else "less"} than before" }
        out.addView(weekCard(weekEnd, date, { week["$it"] ?: 0 }, compared, true, {
            DatePickerDialog(a, { _, y, m, d -> go(LocalDate.of(y, m + 1, d)) }, date.year, date.monthValue - 1, date.dayOfMonth).apply { datePicker.maxDate = System.currentTimeMillis() }.show()
        }) { go(it) })

        val saved = time
        if (saved == null) {
            out.addView(if (error != null) awayRow(error!!) { error = null; load() } else label("Loading…", 14f, faint, false).apply { setPadding(dp(4), dp(12), 0, dp(12)) })
            return@with
        }
        error?.let { out.addView(awayRow(it) { error = null; load() }) }
        val rows = saved.optJSONArray("rows").rows().map { Session(it.optString("title"), it.optString("kind"), ms(it.optString("from")), ms(it.optString("to")), it.optInt("minutes")) }.sortedByDescending { it.from }
        fun pieces(key: String) = day?.optJSONArray(key).rows().map { Piece(it.optLong("from"), it.optLong("to"), it.optString("kind")) }
        val seen = pieces("strip")
        val timers = pieces("timers").ifEmpty { rows.map { Piece(it.from, it.to, it.kind) } }
        val lines = listOf("On your PC" to seen, "Timers" to timers).filter { it.second.isNotEmpty() }
        if (lines.isNotEmpty()) out.addView(card {
            setPadding(dp(16), dp(14), dp(16), dp(14))
            (layoutParams as LinearLayout.LayoutParams).bottomMargin = dp(10)
            addView(DayLine(context, lines, ::hue, muted, panel2), LinearLayout.LayoutParams(MATCH, WRAP))
            val known = if (seen.isNotEmpty()) mapOf(Went.PRODUCTIVE to (day?.optInt("work") ?: 0), Went.LEISURE to (day?.optInt("play") ?: 0)) else rows.groupBy { went(it.kind) }.mapValues { (_, r) -> r.sumOf { it.minutes } }
            addView(legend((seen + timers).map { went(it.kind) }.distinct().sorted().map { Triple(it.title, it.color(paper), known[it]?.takeIf { m -> m > 0 }?.let { m -> fmtMins(m) }.orEmpty()) }).apply { setPadding(0, dp(12), 0, 0) })
        })

        // Each question about the day is its own list.
        fun head(text: String, action: String? = null, run: () -> Unit = {}) = out.addView(sectionTitle(text, action, run).apply { setPadding(dp(4), dp(8), dp(4), dp(2)) })
        day?.let { d ->
            val running = d.optBoolean("running")
            val lost = d.optJSONArray("untimed").rows()
            if (lost.isNotEmpty() && !running) {
                head("Work without a timer")
                out.addView(group { lost.forEach { b ->
                    val app = b.optString("app").replaceFirstChar { it.uppercase() }
                    val topic = b.optString("topic").takeIf { it.isNotBlank() && it != "null" }
                    val from = b.optLong("from"); val to = b.optLong("to")
                    addView(planRow(topic ?: app, "${clock(from)} to ${clock(to)}" + if (topic != null) " in $app" else "", "Save ${fmtMins(b.optInt("minutes"))}", Kinds.of(topic ?: app) ?: "laptop") {
                        logTime(topic ?: app, b.optInt("minutes"), to) { e -> cheers.show(e ?: "Saved as focus", "", topic ?: app, if (e == null) green else red); if (e == null) load() }
                    })
                } })
            }
            // On the day itself the plan already lists these; in the evening they need a decision.
            val left = if (date == today && LocalTime.now().hour < 18) emptyList() else d.optJSONArray("open").rows()
            val known = left.mapNotNull { r -> tasks.firstOrNull { it.id == r.optJSONObject("task")?.optString("id") && it.open() }?.let { it to r.optString("to") } }
            if (known.isNotEmpty()) {
                val to = d.optString("to")
                head("Still open", if (known.size > 1) "Move all to $to" else null) { changeTasks(known.map { (t, due) -> t to t.copy(dueAt = due) }, "Moved to $to", "${known.size} tasks"); draw() }
                rowsInto(out, known.map { it.first })
            }
            val missed = d.optJSONArray("missed").rows()
            if (missed.isNotEmpty() && !running && date == today) {
                head("Not started yet")
                out.addView(group { missed.forEach { m -> addView(planRow(m.optString("title"), m.optString("next"), "Start ${m.optInt("minutes")} min") { startFocusOn(m.optString("title"), m.optInt("minutes")) }) } })
            }
        }
        head(if (rows.isEmpty()) "No sessions" else if (rows.size == 1) "1 session" else "${rows.size} sessions", "Add past time") { logSheet(date) { load() } }
        if (rows.isNotEmpty()) out.addView(group { rows.take(if (all) rows.size else 6).forEach { s -> addView(LinearLayout(context).apply {
            gravity = Gravity.CENTER_VERTICAL
            minimumHeight = dp(58)
            setPadding(0, dp(7), 0, dp(7))
            addView(View(context).apply { background = rounded(hue(s.kind), dp(2), Color.TRANSPARENT) }, LinearLayout.LayoutParams(dp(4), dp(32)).also { it.marginEnd = dp(14) })
            addView(LinearLayout(context).apply {
                orientation = LinearLayout.VERTICAL
                addView(label(s.title, 14.5f, textColor, false).apply { maxLines = 1; ellipsize = TextUtils.TruncateAt.END })
                addView(label("${clock(s.from)} to ${clock(s.to)}", 13f, muted, false))
            }, LinearLayout.LayoutParams(0, WRAP, 1f))
            addView(label(fmtMins(s.minutes), 14f, textColor, true).apply { setPadding(dp(12), 0, 0, 0) })
            oneVoice(this); contentDescription = "${went(s.kind).title}: ${s.title}, ${fmtMins(s.minutes)}, ${clock(s.from)} to ${clock(s.to)}"
        }) } })
        if (rows.size > 6 && !all) out.addView(linkText("${rows.size - 6} more") { all = true; draw() }.apply { setPadding(dp(4), dp(12), 0, dp(4)) })
        val done = saved.optJSONArray("done").rows()
        if (done.isNotEmpty()) {
            head(if (done.size == 1) "1 task finished" else "${done.size} tasks finished")
            out.addView(group { done.take(12).forEach { t -> addView(LinearLayout(context).apply {
                gravity = Gravity.CENTER_VERTICAL
                minimumHeight = dp(48)
                addView(CheckRing(context, faint, green, bg, 0f, true), LinearLayout.LayoutParams(dp(20), dp(20)).also { it.marginEnd = dp(14) })
                addView(label(t.optString("title"), 14.5f, textColor, false).apply { maxLines = 1; ellipsize = TextUtils.TruncateAt.END }, LinearLayout.LayoutParams(0, WRAP, 1f))
            }) } })
        }
    }
}

/** Time that passed without a timer. */
internal fun MainActivity.logSheet(day: LocalDate, done: () -> Unit) {
    val sheet = openSheet("Add past time")
    sheet.head.addView(label("Add past time", 17f, textColor, true).apply { setPadding(0, dp(4), 0, dp(12)) })
    val name = input("What was it?").apply { inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES }
    sheet.body.addView(name)
    var kind = "focus"; var minutes = 30
    var end = if (day == LocalDate.now()) LocalTime.now().withSecond(0).withNano(0) else LocalTime.of(18, 0)
    val rest = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
    fun draw() {
        rest.removeAllViews()
        if (!unlinked) rest.addView(LinearLayout(this).apply { listOf("focus" to "Focus", "rest" to "Break", "leisure" to "Leisure").forEach { (k, t) -> addView(segment(t, kind == k) { kind = k; draw() }) }; setPadding(0, dp(10), 0, 0) })
        rest.addView(chips((listOf(15, 30, 45, 60, 90, 120, 180) + minutes).distinct().sorted().map { m -> Triple(length(m), m == minutes) { minutes = m; draw() } }).apply { setPadding(0, dp(12), 0, 0) })
        rest.addView(LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, dp(8), 0, 0)
            addView(label("Ended ${midLine(dayName(day))} at", 14.5f, muted, false).apply { setPadding(0, 0, dp(12), 0) })
            addView(chips(listOf(Triple("%02d:%02d".format(end.hour, end.minute), true) { TimePickerDialog(this@logSheet, { _, h, m -> end = LocalTime.of(h, m); draw() }, end.hour, end.minute, true).show() })))
        })
    }
    draw()
    sheet.body.addView(rest)
    val wrong = label("", 13f, red, false).apply { visibility = View.GONE; setPadding(0, dp(6), 0, 0) }
    sheet.body.addView(wrong)
    sheet.foot.addView(LinearLayout(this).apply {
        gravity = Gravity.END
        setPadding(0, dp(4), 0, dp(12))
        addView(actionButton("Save") {
            val at = day.atTime(end).atZone(ZoneId.systemDefault()).toInstant().toEpochMilli()
            fun no(text: String) { wrong.text = text; wrong.visibility = View.VISIBLE }
            if (at > System.currentTimeMillis()) { no("That time has not come yet."); return@actionButton }
            logTime(name.text.toString().trim().ifBlank { kind.replaceFirstChar { it.uppercase() } }, minutes, at, kind) { e -> if (e != null) no(e) else { sheet.close(); cheers.show("Saved ${length(minutes)}", "", name.text.toString().trim(), green); done() } }
        })
    })
    sheet.show()
    focusAndType(name)
}

// ── protection ───────────────────────────────────────────────────────────────
private val MODES = listOf(Triple("off", "Off", "Nothing is blocked"), Triple("relaxed", "Remind", "A notification when you drift"), Triple("strict", "Block", "Covers the app until you go back"), Triple("locked", "Lock", "Blocks, and the timer cannot be stopped"))
internal fun shieldName(mode: String?) = MODES.firstOrNull { it.first == mode }?.second.orEmpty()

/** What is held back on the PC while a focus timer runs. */
internal fun MainActivity.openShield(changed: (String) -> Unit) {
    val sheet = openSheet("Protection on your PC")
    sheet.head.addView(label("Protection on your PC", 17f, textColor, true).apply { setPadding(0, dp(4), 0, dp(10)) })
    val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; minimumHeight = dp(300) }
    sheet.body.addView(box, LinearLayout.LayoutParams(MATCH, WRAP))
    var s: JSONObject? = null
    var apps: List<String>? = null
    var adding = false
    var said: String? = null
    lateinit var draw: () -> Unit
    fun save(change: JSONObject) { scope.launch {
        runCatching { pc("shield/save", change) }.onSuccess { s = it; said = null; changed(it.optString("mode")) }.onFailure { said = away(it) }
        if (sheet.isAttachedToWindow) draw()
    } }
    fun names(key: String) = s?.optJSONArray(key).let { arr -> (0 until (arr?.length() ?: 0)).map { arr!!.optString(it) } }
    draw = draw@{
        box.removeAllViews()
        val st = s ?: run { box.addView(label(said ?: "Asking your PC…", 14f, muted, false).apply { setPadding(0, dp(12), 0, 0) }); return@draw }
        val mode = st.optString("mode")
        val fixed = st.optString("fixed").takeIf { it.isNotBlank() && it != "null" }
        fun off(v: View) { if (fixed != null) { v.isEnabled = false; v.alpha = .5f } }
        box.addView(LinearLayout(this).apply { MODES.forEach { (k, t, _) -> addView(segment(t, mode == k) { if (mode != k) save(JSONObject().put("mode", k)) }.also { off(it) }) } })
        box.addView(label(if (fixed != null) "Locked until ${shortTime(fixed)}" else MODES.first { it.first == mode }.third, 13.5f, if (fixed != null) amber else muted, false).apply { setPadding(0, dp(8), 0, dp(8)) })
        said?.let { box.addView(label(it, 13.5f, red, false).apply { setPadding(0, 0, 0, dp(8)) }) }
        if (fixed == null && mode == "locked" && st.optBoolean("focusing") && st.optString("now") != "locked") box.addView(linkText("Lock the running timer too") { save(JSONObject().put("mode", "locked").put("lockNow", true)) })
        if (mode == "off") return@draw
        val only = st.optBoolean("only")
        box.addView(LinearLayout(this).apply {
            addView(segment("Block distractions", !only) { save(JSONObject().put("only", false)) }.also { off(it) })
            addView(segment("Only my apps", only) { save(JSONObject().put("only", true)) }.also { off(it) })
        })
        val groups = st.optJSONArray("groups").rows()
        if (!only) groups.forEach { g ->
            box.addView(LinearLayout(this).apply {
                gravity = Gravity.CENTER_VERTICAL
                minimumHeight = dp(52)
                addView(tile(mapOf("social" to "chat", "video" to "video", "games" to "pad")[g.optString("key")], !g.optBoolean("on")))
                addView(label(g.optString("label"), 14.5f, textColor, false), LinearLayout.LayoutParams(0, WRAP, 1f))
                addView(android.widget.Switch(context).apply {
                    isChecked = g.optBoolean("on"); tintSwitch(this); contentDescription = g.optString("label")
                    setOnCheckedChangeListener { v, on -> if (v.isPressed) save(JSONObject().put("skip", JSONArray(groups.filter { if (it.optString("key") == g.optString("key")) !on else !it.optBoolean("on") }.map { it.optString("key") }))) }
                    off(this)
                })
            })
        }
        val key = if (only) "allowed" else "blocked"
        val picked = names(key)
        fun set(next: List<String>) = save(JSONObject().put(key, JSONArray(next)))
        box.addView(LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, dp(8), 0, 0)
            addView(label(if (only) "Allowed apps" else "Also blocked", 13.5f, muted, true), LinearLayout.LayoutParams(0, WRAP, 1f))
            if (fixed == null) addView(linkText(if (adding) "Close" else "Add") {
                adding = !adding; draw()
                if (adding && apps == null) scope.launch { apps = runCatching { pc("shield/apps").optJSONArray("apps").rows().map { it.optString("app") } }.getOrDefault(emptyList()); if (sheet.isAttachedToWindow) draw() }
            })
        })
        picked.forEach { app -> box.addView(LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL
            minimumHeight = dp(44)
            addView(label(app.replaceFirstChar { it.uppercase() }, 14.5f, textColor, false), LinearLayout.LayoutParams(0, WRAP, 1f))
            if (fixed == null) addView(ImageView(context).apply { setImageResource(R.drawable.ic_close); imageTintList = ColorStateList.valueOf(faint); contentDescription = "Remove $app"; setPadding(dp(14), dp(14), dp(2), dp(14)); setOnClickListener { hapticTap(this); set(picked - app) } }, LinearLayout.LayoutParams(dp(36), dp(48)))
        }) }
        if (picked.isEmpty() && !adding) box.addView(label("None", 14f, faint, false))
        if (adding) {
            val found = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
            val field = input("App or website")
            fun list(q: String) {
                found.removeAllViews()
                val t = q.trim().lowercase()
                val rows = apps?.filter { it !in picked && (t.isBlank() || t in it) }
                (listOfNotNull(t.takeIf { it.length > 1 && rows?.contains(it) != true }) + rows.orEmpty().take(8)).distinct().forEach { app ->
                    found.addView(label(app.replaceFirstChar { it.uppercase() }, 14.5f, accent, false).apply { minHeight = dp(44); gravity = Gravity.CENTER_VERTICAL; role(); setOnClickListener { hapticTap(this); hideKeyboard(); adding = false; set(picked + app) } }, LinearLayout.LayoutParams(MATCH, WRAP))
                }
                if (rows == null) found.addView(label("Looking on your PC…", 13.5f, faint, false).apply { setPadding(0, dp(12), 0, dp(12)) })
            }
            field.onText { list(it) }
            box.addView(field); box.addView(found); list("")
        }
    }
    draw()
    sheet.show()
    scope.launch { runCatching { pc("shield/state") }.onSuccess { s = it }.onFailure { said = away(it) }; if (sheet.isAttachedToWindow) draw() }
}
