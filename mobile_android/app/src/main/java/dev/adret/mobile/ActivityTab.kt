package dev.adret.mobile

import android.content.Intent
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.provider.Settings
import android.text.TextUtils
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.time.LocalDate
import java.util.concurrent.ConcurrentHashMap
import kotlin.math.roundToInt

private const val MATCH = ViewGroup.LayoutParams.MATCH_PARENT
private const val WRAP = ViewGroup.LayoutParams.WRAP_CONTENT
private const val APPS = 7

/** One subject at a time: the timer, the days behind you, the phone, or the points. */
class ActivityTab(private val a: MainActivity) {
    var page = "Focus"
        private set
    private var numbers: LinearLayout? = null
    private var points: LinearLayout? = null
    private var phone: LinearLayout? = null
    private var recapBox: LinearLayout? = null
    private var recapLive: TextView? = null
    private var recapClear: View? = null

    fun build(): LinearLayout = a.tabColumn {
        with(a) {
            val pages = linkedMapOf<String, LinearLayout>()
            val bar = LinearLayout(context).apply { setPadding(dp(4), dp(4), dp(4), dp(4)); background = rounded(panel, dp(26), edge) }
            fun show() {
                bar.removeAllViews()
                pages.forEach { (name, box) ->
                    val on = name == page
                    bar.addView(segment(name, on) { if (page != name) { page = name; show(); box.pageTop() } }.apply { minHeight = dp(48); background = rippleRounded(if (on) accentSoft else Color.TRANSPARENT, dp(24), Color.TRANSPARENT) }.fits(1.2f))
                    box.visibility = if (on) View.VISIBLE else View.GONE
                }
            }
            addView(bar, LinearLayout.LayoutParams(MATCH, WRAP).also { it.bottomMargin = dp(12) })
            fun page(name: String, fill: LinearLayout.() -> Unit) = LinearLayout(context).apply { orientation = LinearLayout.VERTICAL; fill() }.also { pages[name] = it; addView(it) }

            page("Focus") {
                addView(card { setPadding(dp(16), dp(16), dp(16), dp(16)); (layoutParams as LinearLayout.LayoutParams).bottomMargin = dp(10); focus.attachCard(this) })
                numbers = LinearLayout(context).apply { orientation = LinearLayout.VERTICAL }.also { addView(it) }
                if (lanLink.joined) {
                    val mode = label("", 13f, muted, false)
                    addView(linkRow("Protection on your PC", mode, "shield") { openShield { mode.text = shieldName(it) } })
                    scope.launch { runCatching { pc("shield/state") }.onSuccess { mode.text = shieldName(it.optString("mode")) } }
                    val recaps = fold("activity.recaps", "Recaps", list = true)
                    recapLive = label("", 13.5f, accent, true).apply { visibility = View.GONE; setPadding(dp(4), dp(4), 0, dp(8)) }.also { recaps.body.addView(it) }
                    recapBox = LinearLayout(context).apply { orientation = LinearLayout.VERTICAL }.also { recaps.body.addView(it) }
                    recapClear = linkText("Delete all recaps", muted) { confirmClear() }.apply { visibility = View.GONE; setPadding(dp(4), dp(12), 0, dp(12)) }.also { recaps.body.addView(it) }
                    addView(recaps.view)
                }
            }
            page("Days") { days.attach(this) }
            page("Phone") { phone = this }
            page("Points") { points = this }
            show()
            drawNumbers(); drawPoints()
        }
    }

    // ── focus ────────────────────────────────────────────────────────────────
    /** Today, the week and the run of days, under the timer. */
    fun drawNumbers(): Unit = with(a) {
        val box = numbers ?: return@with
        box.removeAllViews()
        val today = maxOf(focus.phone.todayMinutes(), days.minutesToday)
        val row = progress()?.optJSONObject("streaks")?.optJSONObject("focus")?.optInt("current") ?: 0
        val week = maxOf(days.minutesWeek, today)
        if (week > 0) box.addView(stats(fmtMins(today) to "Today", fmtMins(week) to "7 days", "$row" to if (row == 1) "Day in a row" else "Days in a row"))
    }

    // ── recaps ───────────────────────────────────────────────────────────────
    fun loadRecaps() {
        val box = recapBox ?: return
        if (a.unlinked) return
        if (box.childCount == 0) box.addView(a.label("Loading…", 14f, a.faint, false).apply { setPadding(a.dp(4), a.dp(8), 0, a.dp(8)) })
        a.scope.launch {
            val live = runCatching { a.client().recallLive() }.getOrNull()
            recapLive?.apply {
                visibility = if (live?.active == true) View.VISIBLE else View.GONE
                text = "Recording on your PC" + live?.task?.takeIf { it.isNotBlank() }?.let { ", $it" }.orEmpty()
            }
        }
        a.scope.launch {
            val rows = runCatching { a.client().recall(30) }.getOrNull()
            recapClear?.visibility = if (rows.isNullOrEmpty()) View.GONE else View.VISIBLE
            box.removeAllViews()
            when {
                rows == null -> box.addView(a.awayRow("Recaps can't be loaded right now.") { loadRecaps() })
                rows.isEmpty() -> box.addView(a.label("No recaps yet", 14f, a.muted, false).apply { setPadding(a.dp(4), a.dp(8), 0, a.dp(8)) })
                else -> showRecaps(box, rows, 5)
            }
        }
    }

    private fun showRecaps(box: LinearLayout, rows: List<RecallRecap>, count: Int): Unit = with(a) {
        box.removeAllViews()
        box.addView(group { rows.take(count).forEach { addView(recap(it)) } })
        if (rows.size > count) box.addView(linkText("${rows.size - count} older") { showRecaps(box, rows, rows.size) }.apply { setPadding(dp(4), dp(12), 0, dp(12)) })
    }

    private fun recap(r: RecallRecap): LinearLayout = with(a) {
        LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(0, dp(12), 0, dp(12))
            val failed = r.summary.startsWith("Summary failed")
            val span = listOfNotNull(r.startedAt, r.endedAt).joinToString(" to ") { shortTime(it) }
            addView(label("${prettyDay(r.date)}, $span", 13f, faint, false))
            val words = label(if (failed) "No summary. The AI model on your PC could not run." else r.summary, 14.5f, if (failed) muted else textColor, false).apply { maxLines = 2; ellipsize = TextUtils.TruncateAt.END; setPadding(0, dp(3), 0, 0) }
            addView(words)
            setOnClickListener { hapticTap(this); words.maxLines = if (words.maxLines == 2) Int.MAX_VALUE else 2 }
            if (r.frames.isNotEmpty()) { addView(space(10)); addView(pictures(r.frames)) }
            r.transcript?.takeIf { it.isNotBlank() }?.let { said ->
                val body = label(said, 13f, muted, false).apply { visibility = View.GONE; setPadding(0, 0, 0, dp(4)) }
                addView(linkText("Transcript") { v -> val open = body.visibility == View.GONE; body.visibility = if (open) View.VISIBLE else View.GONE; (v as TextView).text = if (open) "Hide transcript" else "Transcript" })
                addView(body)
            }
        }
    }

    private fun pictures(frames: List<RecallFrame>) = with(a) {
        android.widget.HorizontalScrollView(this).apply {
            isHorizontalScrollBarEnabled = false
            addView(LinearLayout(context).apply {
                frames.forEach { f ->
                    val picture = runCatching { android.util.Base64.decode(f.b64, android.util.Base64.DEFAULT).let { android.graphics.BitmapFactory.decodeByteArray(it, 0, it.size) } }.getOrNull() ?: return@forEach
                    addView(ImageView(context).apply { setImageBitmap(picture); scaleType = ImageView.ScaleType.CENTER_CROP; background = rounded(panel2, dp(10), Color.TRANSPARENT); clipToOutline = true }, LinearLayout.LayoutParams(dp(150), dp(94)).also { it.marginEnd = dp(8) })
                }
            })
        }
    }

    private fun confirmClear(): Unit = with(a) {
        if (store.token.isNullOrBlank()) { statusText.text = "Pair first to manage recaps."; return@with }
        android.app.AlertDialog.Builder(this).setTitle("Delete all recaps?").setMessage("They are deleted on your PC too, and can't be brought back.")
            .setPositiveButton("Delete") { _, _ -> runTask("Deleting recaps…") { client().clearRecalls(); loadRecaps(); statusText.text = "All recaps deleted." } }
            .setNegativeButton("Cancel", null).show()
    }

    // ── this phone ───────────────────────────────────────────────────────────
    private var day: LocalDate = LocalDate.now()
    private var kind: Went? = null
    private var byOpens = false
    private var limit = APPS
    private val past = ConcurrentHashMap<LocalDate, PhoneDay>()
    private var seen: Map<LocalDate, PhoneDay> = emptyMap()
    private var reading: Job? = null

    /** `again` forgets the days already read, for when an app was hidden or moved to another kind. */
    fun loadPhone(again: Boolean = false) {
        val box = phone ?: return
        if (!WellbeingReader.hasUsageAccess(a)) { askAccess(box); return }
        if (again) past.clear()
        reading?.cancel()
        reading = a.scope.launch {
            val today = LocalDate.now()
            if (day < today.minusDays(6)) day = today
            fun read(d: LocalDate) = runCatching { WellbeingReader.readDay(a, d) }.getOrElse { PhoneDay(d, emptyList(), emptyMap()) }
            // Today is there at once; the days before it follow.
            val now = withContext(Dispatchers.IO) { read(today) }
            seen = past + (today to now)
            drawPhone()
            if ((1..6L).any { !past.containsKey(today.minusDays(it)) }) {
                withContext(Dispatchers.IO) { (1..6L).map { today.minusDays(it) }.forEach { d -> past.getOrPut(d) { read(d) } } }
                seen = past + (today to now)
                drawPhone()
            }
        }
    }

    private fun askAccess(box: LinearLayout): Unit = with(a) {
        box.removeAllViews()
        box.addView(card {
            gravity = Gravity.CENTER_HORIZONTAL
            addView(ImageView(context).apply { setImageResource(R.drawable.spot_camp); importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO }, LinearLayout.LayoutParams(WRAP, WRAP).also { it.topMargin = dp(8) })
            addView(label("Where your phone time goes", 17f, textColor, true).apply { gravity = Gravity.CENTER; setPadding(0, dp(16), 0, dp(4)) })
            addView(label("Android asks you to allow this once.", 14f, muted, false).apply { gravity = Gravity.CENTER; setPadding(0, 0, 0, dp(18)) })
            addView(wideButton("Allow screen time") { openSettings(Settings.ACTION_USAGE_ACCESS_SETTINGS, own = false) })
        })
    }

    private fun drawPhone(): Unit = with(a) {
        val box = phone ?: return@with
        box.removeAllViews()
        val today = LocalDate.now()
        val at = seen[day] ?: PhoneDay(day, emptyList(), emptyMap())
        val before = seen.values.filter { it.date < today && it.apps.isNotEmpty() }
        box.addView(weekCard(today, day, { seen[it]?.minutes ?: 0 }, if (before.size > 1) "${fmtMins(before.sumOf { it.minutes } / before.size)} a day before today" else "", false, null) { day = it; limit = APPS; drawPhone() })
        if (at.apps.isEmpty()) {
            box.addView(emptyState(if (day == today) "Nothing used yet today" else "Android kept nothing for that day", R.drawable.spot_camp))
            hidden(box); return@with
        }
        val apps = at.apps.map { it.copy(category = Went.of(it.category).key) }
        val rank = UsageRanking(apps, kind?.key.orEmpty(), byOpens, limit)
        if (rank.category.isEmpty()) kind = null
        val shares = Went.entries.mapNotNull { k -> rank.groups[k.key]?.sumOf { it.minutes }?.roundToInt()?.let { k to it } }.filter { it.second > 0 }

        // The day by the hour, and what it went to.
        val hours = HashMap<Went, IntArray>()
        at.hours.forEach { (key, row) -> hours.getOrPut(Went.of(key)) { IntArray(24) }.let { sum -> row.forEachIndexed { i, m -> sum[i] += m } } }
        box.addView(card {
            setPadding(dp(16), dp(14), dp(16), dp(8))
            (layoutParams as LinearLayout.LayoutParams).bottomMargin = dp(10)
            if (hours.isNotEmpty()) {
                fun told(h: Int?): String = if (h == null) "By hour" else "%02d:00 to %02d:00".format(h, (h + 1) % 24) + ", " + hours.entries.filter { it.value[h] > 0 }.sortedBy { it.key }.joinToString(", ") { "${it.key.title.lowercase()} ${fmtMins(it.value[h])}" }.ifBlank { "nothing" }
                val says = label(told(null), 13.5f, muted, false).apply { maxLines = 1; ellipsize = TextUtils.TruncateAt.END }
                addView(says)
                addView(HourBars(context, hours, paper, faint, panel2) { says.text = told(it) }.apply {
                    val top = (0..23).maxByOrNull { h -> hours.values.sumOf { it[h] } } ?: 0
                    contentDescription = "Time by hour. Most between ${told(top)}"
                }, LinearLayout.LayoutParams(MATCH, WRAP).also { it.topMargin = dp(8) })
                addView(space(6))
            }
            shares.forEach { (k, m) ->
                val on = k == kind
                addView(LinearLayout(context).apply {
                    gravity = Gravity.CENTER_VERTICAL
                    minimumHeight = dp(48)
                    background = rippleRounded(if (on) accentSoft else Color.TRANSPARENT, dp(12), Color.TRANSPARENT)
                    if (on) setPadding(dp(10), 0, dp(10), 0)
                    addView(View(context).apply { background = rounded(k.color(paper), dp(5), Color.TRANSPARENT) }, LinearLayout.LayoutParams(dp(10), dp(10)).also { it.marginEnd = dp(12) })
                    addView(label(k.title, 14.5f, if (on) accent else textColor, on), LinearLayout.LayoutParams(0, WRAP, 1f))
                    addView(label(fmtMins(m), 13.5f, muted, false))
                    role(selected = on, tap = if (on) "show every app" else "show only these apps")
                    setOnClickListener { hapticTap(this); kind = if (on) null else k; limit = APPS; drawPhone() }
                })
            }
        })

        box.addView(sectionTitle(kind?.title ?: "Apps").apply {
            addView(chooser(if (byOpens) "By opens" else "By time") { v -> menu(v, listOf(Pick("By time", on = !byOpens) { byOpens = false; drawPhone() }, Pick("By opens", on = byOpens) { byOpens = true; drawPhone() })) }.apply { (layoutParams as LinearLayout.LayoutParams).marginEnd = 0 })
        }, LinearLayout.LayoutParams(MATCH, WRAP).also { it.bottomMargin = dp(8) })
        val most = rank.matching.maxOf { if (byOpens) it.launches.toDouble() else it.minutes }.coerceAtLeast(1.0)
        box.addView(group { rank.visible.forEach { addView(app(it, most)) } })
        if (rank.matching.size > limit || limit > APPS) box.addView(linkText(if (rank.matching.size > limit) "More apps" else "Show fewer") { limit = if (rank.matching.size > limit) limit + 10 else APPS; drawPhone() }.apply { setPadding(dp(4), dp(12), 0, dp(12)) })
        hidden(box)
    }

    private fun hidden(box: LinearLayout): Unit = with(a) {
        val n = store.ignoredPkgs.size
        if (n > 0) box.addView(linkText("Show $n hidden app${if (n == 1) "" else "s"}", muted) { store.ignoredPkgs = emptySet(); loadPhone(true); statusText.text = "All hidden apps restored." }.apply { setPadding(dp(4), dp(12), 0, dp(12)) })
    }

    private fun app(s: WellbeingSession, most: Double): LinearLayout = with(a) {
        val name = s.appName ?: s.packageName.substringAfterLast('.')
        val color = Went.of(s.category).color(paper)
        val opens = if (s.launches == 1) "1 open" else "${s.launches} opens"
        val time = fmtMins(s.minutes.roundToInt())
        LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, dp(10), 0, dp(11))
            role(tap = "sort or hide it")
            setOnClickListener { hapticTap(this); options(s.packageName, name) }
            // The app's own icon; a letter when it has been uninstalled.
            val icon = runCatching { packageManager.getApplicationIcon(s.packageName) }.getOrNull()
            addView(if (icon != null) ImageView(context).apply { setImageDrawable(icon) }
                else label(name.take(1).uppercase(), 15f, color, true).apply { gravity = Gravity.CENTER; background = rounded(tint(color, 40), dp(12), Color.TRANSPARENT) },
                LinearLayout.LayoutParams(dp(38), dp(38)).also { it.marginEnd = dp(14) })
            addView(LinearLayout(context).apply {
                orientation = LinearLayout.VERTICAL
                addView(LinearLayout(context).apply {
                    gravity = Gravity.CENTER_VERTICAL
                    addView(LinearLayout(context).apply {
                        orientation = LinearLayout.VERTICAL
                        addView(label(name, 14.5f, textColor, false).apply { maxLines = 1; ellipsize = TextUtils.TruncateAt.END })
                        if (s.launches > 0) addView(label(if (byOpens) time else opens, 13f, muted, false))
                    }, LinearLayout.LayoutParams(0, WRAP, 1f))
                    addView(label(if (byOpens) opens else time, 14f, textColor, true).apply { setPadding(dp(10), 0, 0, 0) })
                })
                addView(space(7))
                addView(thinBar(((if (byOpens) s.launches.toDouble() else s.minutes) / most).toFloat(), color))
            }, LinearLayout.LayoutParams(0, WRAP, 1f))
        }
    }

    /** The automatic sorting gets some apps wrong. A choice here also counts on the PC after the next sync. */
    private fun options(pkg: String, name: String): Unit = with(a) {
        val now = store.categoryOverrides[pkg]
        val sheet = openSheet(name)
        sheet.head.addView(label(name, 17f, textColor, true).apply { setPadding(0, dp(4), 0, dp(10)) })
        fun use(said: String, change: () -> Unit) { change(); sheet.close(); statusText.text = said; loadPhone(true) }
        val picked = now ?: WellbeingReader.categoryFor(pkg)
        sheet.body.addView(LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            Went.entries.forEach { k ->
                val on = Went.of(picked) == k
                addView(LinearLayout(context).apply {
                    gravity = Gravity.CENTER_VERTICAL
                    minimumHeight = dp(52)
                    setPadding(dp(12), 0, dp(12), 0)
                    background = rippleRounded(if (on) accentSoft else Color.TRANSPARENT, dp(14), Color.TRANSPARENT)
                    addView(View(context).apply { background = rounded(k.color(paper), dp(5), Color.TRANSPARENT) }, LinearLayout.LayoutParams(dp(10), dp(10)).also { it.marginEnd = dp(14) })
                    addView(label(k.title, 15f, if (on) accent else textColor, on), LinearLayout.LayoutParams(0, WRAP, 1f))
                    role(selected = on)
                    setOnClickListener { hapticTap(this); use("$name counts as ${k.title.lowercase()}.") { store.setCategoryOverride(pkg, if (k == Went.OTHER) "neutral" else k.key) } }
                })
            }
        })
        sheet.foot.addView(LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(12), dp(4), dp(12), dp(10))
            addView(linkText("Hide from screen time", red) { use("$name is hidden from screen time.") { store.ignoredPkgs = store.ignoredPkgs + pkg } })
            addView(View(context), LinearLayout.LayoutParams(0, 1, 1f))
            if (now != null) addView(linkText("Sort it for me", muted) { use("$name is sorted automatically again.") { store.setCategoryOverride(pkg, null) } })
        })
        sheet.show()
    }

    // ── points ───────────────────────────────────────────────────────────────
    private fun progress() = a.progressPrefs.getString("json", null)?.let { runCatching { JSONObject(it) }.getOrNull() }
    private val badgeIcons = mapOf(
        "first-steps" to "spark", "journal-7" to "pen", "journal-30" to "book", "practice-7" to "flame", "solves-50" to "dsa", "tasks-100" to "task",
        "focus-10h" to "timer", "focus-50h" to "moon", "active-14" to "calendar", "peers-5" to "link", "followups-10" to "chat", "big-day" to "sun",
    )
    private val partIcons = mapOf("tasks" to "task", "focus" to "timer", "journal" to "book", "notes" to "pen", "solves" to "dsa", "peers" to "chat", "streaks" to "flame")

    fun drawPoints(): Unit = with(a) {
        val box = points ?: return@with
        drawNumbers()
        box.removeAllViews()
        val json = progress()
        if (json == null) { box.addView(emptyState(if (unlinked) "Points are counted on your PC. Link it in Settings." else "Shows after the first sync", R.drawable.spot_summit)); return@with }
        val level = json.optJSONObject("level") ?: JSONObject()
        val span = level.optInt("span", 100).coerceAtLeast(1)
        val into = level.optInt("into")
        val now = json.optJSONObject("today")?.takeIf { it.optString("date") == "${LocalDate.now()}" }
        val total = now?.optInt("total") ?: 0
        val goal = json.optInt("goal", 80).coerceAtLeast(1)

        box.addView(card {
            setPadding(dp(16), dp(16), dp(16), dp(16))
            (layoutParams as LinearLayout.LayoutParams).bottomMargin = dp(10)
            addView(LinearLayout(context).apply {
                gravity = Gravity.CENTER_VERTICAL
                val ring = RingView(context, tint(accent, 46), accent, 8f)
                addView(FrameLayout(context).apply {
                    addView(ring, FrameLayout.LayoutParams(MATCH, MATCH))
                    addView(LinearLayout(context).apply {
                        orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER
                        addView(label("${level.optInt("level", 1)}", 26f, textColor, true).apply { gravity = Gravity.CENTER; includeFontPadding = false }.fits(1.2f))
                        addView(label("Level", 13f, muted, false).apply { gravity = Gravity.CENTER; includeFontPadding = false }.fits(1.1f))
                    }, FrameLayout.LayoutParams(MATCH, MATCH))
                }, LinearLayout.LayoutParams(dp(88), dp(88)).also { it.marginEnd = dp(18) })
                ring.post { ring.setProgress(into.toFloat() / span) }
                addView(LinearLayout(context).apply {
                    orientation = LinearLayout.VERTICAL
                    addView(label("$total of $goal points", 18f, textColor, true))
                    addView(space(8)); addView(thinBar(total.toFloat() / goal, if (total >= goal) green else accent)); addView(space(8))
                    addView(label("${span - into} to level ${level.optInt("level", 1) + 1}", 13f, muted, false))
                }, LinearLayout.LayoutParams(0, WRAP, 1f))
            })
        })

        now?.optJSONArray("parts").rows().filter { it.optInt("points") > 0 }.takeIf { it.isNotEmpty() }?.let { parts ->
            box.addView(sectionTitle("Earned today"))
            box.addView(group { parts.forEach { p -> addView(LinearLayout(context).apply {
                gravity = Gravity.CENTER_VERTICAL
                minimumHeight = dp(56)
                addView(tile(partIcons[p.optString("key")]))
                addView(label(p.optString("label"), 14.5f, textColor, false), LinearLayout.LayoutParams(0, WRAP, 1f))
                addView(label("${p.optInt("points")}", 15f, textColor, true))
            }) } })
        }

        val rows = json.optJSONObject("streaks")
        fun run(key: String) = rows?.optJSONObject(key)?.optInt("current") ?: 0
        val runs = listOf("active" to "Active", "focus" to "Focus", "journal" to "Journal", "practice" to "Practice")
        if (runs.any { run(it.first) > 0 }) {
            box.addView(sectionTitle("Days in a row"))
            box.addView(stats(*runs.map { "${run(it.first)}" to it.second }.toTypedArray()))
        }

        json.optJSONArray("days").rows().takeIf { d -> d.any { it.optInt("total") > 0 } }?.let { d ->
            box.addView(sectionTitle("Two weeks"))
            box.addView(card {
                setPadding(dp(16), dp(16), dp(16), dp(12))
                val bars = MiniBars(context, accent, tint(accent, 90))
                addView(bars, LinearLayout.LayoutParams(MATCH, dp(64)))
                bars.post { bars.setValues(d.map { it.optInt("total") }) }
                bars.contentDescription = d.joinToString(", ") { "${dayLabel(it.optString("date"))} ${it.optInt("total")}" }
                addView(LinearLayout(context).apply {
                    setPadding(0, dp(8), 0, 0)
                    addView(label(dayLabel(d.first().optString("date")), 13f, faint, false), LinearLayout.LayoutParams(0, WRAP, 1f))
                    addView(label("${json.optInt("week")} points in 7 days", 13f, muted, false))
                })
            })
        }

        val badges = json.optJSONArray("achievements").rows()
        if (badges.isNotEmpty()) {
            val got = badges.count { it.optBoolean("earned") }
            box.addView(sectionTitle("Milestones").apply { addView(label("$got of ${badges.size}", 13.5f, muted, false)) })
            box.addView(LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                badges.sortedByDescending { it.optBoolean("earned") }.chunked(3).forEachIndexed { r, row ->
                    addView(LinearLayout(context).apply {
                        row.forEachIndexed { i, b -> addView(badge(b), LinearLayout.LayoutParams(0, MATCH, 1f).also { if (i > 0) it.marginStart = dp(8) }) }
                        repeat(3 - row.size) { addView(View(context), LinearLayout.LayoutParams(0, MATCH, 1f).also { it.marginStart = dp(8) }) }
                    }, LinearLayout.LayoutParams(MATCH, WRAP).also { if (r > 0) it.topMargin = dp(8) })
                }
            })
        }
    }

    private fun badge(b: JSONObject): View = with(a) {
        val got = b.optBoolean("earned")
        LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            setPadding(dp(8), dp(14), dp(8), dp(12))
            background = rippleRounded(panel, dp(18), edge)
            addView(FrameLayout(context).apply {
                background = GradientDrawable().apply { shape = GradientDrawable.OVAL; setColor(if (got) Kinds.fill(42f, paper) else panel2) }
                addView(ImageView(context).apply { setImageResource(Kinds.look(badgeIcons[b.optString("id")] ?: "medal").icon); imageTintList = android.content.res.ColorStateList.valueOf(if (got) Kinds.ink(42f, paper) else faint) }, FrameLayout.LayoutParams(dp(22), dp(22), Gravity.CENTER))
            }, LinearLayout.LayoutParams(dp(44), dp(44)))
            addView(label(b.optString("label"), 13f, if (got) textColor else muted, got).apply { gravity = Gravity.CENTER; maxLines = 2; ellipsize = TextUtils.TruncateAt.END; setPadding(0, dp(8), 0, 0) }.fits(1.2f))
            contentDescription = "${b.optString("label")}, ${if (got) "earned" else "not yet"}. ${b.optString("detail")}"
            role(tap = "how to earn it")
            setOnClickListener { hapticTap(this); cheers.show(b.optString("label"), "", b.optString("detail"), if (got) amber else accent) }
        }
    }
}
