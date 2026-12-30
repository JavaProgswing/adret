package dev.adret.mobile

import android.graphics.Color
import android.text.TextUtils
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.time.Instant
import java.time.LocalTime
import java.time.ZoneId

private const val MATCH = ViewGroup.LayoutParams.MATCH_PARENT
private const val WRAP = ViewGroup.LayoutParams.WRAP_CONTENT

/** The focus card on Activity and its short form on Today: one block, wherever it runs. */
class FocusPanel(private val a: MainActivity) {
    val phone = PhoneFocus(a)
    private var card: LinearLayout? = null
    private var banner: LinearLayout? = null
    private var pc = PcFocus(null, null)
    private var pcTriedAt = 0L
    private var pcReached = false
    var draft = a.focusName
        private set
    private var forTask: String? = null
    private var minutes = phone.lastMinutes
    private var ringAt = 0f
    private var busy = false
    private var drawn = ""
    private val clocks = ArrayList<(LiveBlock) -> Unit>()

    val running get() = live != null
    /** What more time could be added to, and null when nothing here can be changed. */
    val open get() = live?.takeIf { it.inReach }?.title
    private val live: LiveBlock? get() = FocusDesk.live(a) ?: pc.block?.takeIf { it.left() > 0 }

    private val tick = object : Runnable {
        override fun run() {
            val block = live
            if (block == null) {
                // The PC's own block ran out; ask it what comes next.
                if (drawn.isNotEmpty()) { draw(); poll() }
                return
            }
            if (!block.onPc && block.left() <= 0) { ended(); return }
            clocks.forEach { it(block) }
            a.contentFrame.postDelayed(this, 1000)
        }
    }

    private val GUARDS = listOf(
        Triple("relaxed", "Remind", "A nudge when you drift"),
        Triple("strict", "Block", "Covers distracting apps"),
        Triple("locked", "Lock", "Covers them, and cannot be stopped"),
    )

    fun attachCard(body: LinearLayout) { card = body; draw() }
    fun attachBanner(view: LinearLayout) { banner = view; draw() }
    fun prepare(title: String, minutes: Int, taskId: String?) { draft = title; this.minutes = minutes.coerceIn(5, 120); forTask = taskId }

    /** Coming back to the app: the block may have ended, or changed from the notification. */
    fun resume() {
        FocusDesk.changed = { state -> a.runOnUiThread { state?.let { pc = it }; draw(); a.days.load() } }
        FocusDesk.ending = { a.runOnUiThread { ended() } }
        val r = phone.running
        if (r != null && r.remainingMs() <= 0) ended() else { if (r != null) FocusDesk.follow(a); draw() }
        poll()
    }
    fun leave() { FocusDesk.changed = null; FocusDesk.ending = null; a.contentFrame.removeCallbacks(tick) }

    /** What runs on the PC. In reach it can be changed; otherwise the server still says what runs. */
    fun poll() { if (!a.unlinked) a.scope.launch { look() } }

    private suspend fun look() {
        val before = pc
        val now = System.currentTimeMillis()
        // An absent PC is asked again only once a minute.
        if (a.lanLink.joined && (pcReached || now - pcTriedAt > 60_000)) {
            pcTriedAt = now
            val state = runCatching { FocusDesk.pc(a, FocusDesk.STATE) }.getOrNull()
            pcReached = state != null
            if (state != null) pc = state
        }
        if (!pcReached) {
            val seen = runCatching { a.client().focus() }.getOrNull() ?: return
            val ends = seen.endsAt?.let { runCatching { Instant.parse(it).toEpochMilli() }.getOrNull() }
            pc = PcFocus(if (seen.active && seen.mode != "phone" && ends != null) LiveBlock(
                true, false, seen.title ?: "Focus", now, ends, ((ends - now) / 60_000).toInt().coerceAtLeast(1),
                mode = seen.effectiveIntensity, locked = seen.effectiveIntensity == "locked", canBreak = false, inReach = false,
            ) else null, null)
        }
        if (!busy && shape(before) != shape(pc)) draw()
    }

    // Everything that needs a new picture; the running clock does not.
    private fun shape(p: PcFocus) = p.block?.let { "${it.title}${it.endsAt / 1000}${it.isBreak}${it.mode}${it.inReach}" }.orEmpty() + p.paused

    // ── drawing ──────────────────────────────────────────────────────────────
    fun draw() {
        a.contentFrame.removeCallbacks(tick)
        clocks.clear()
        val block = live
        val key = if (block == null) "" else "${block.onPc}${block.isBreak}${block.title}"
        val fresh = key != drawn
        drawn = key
        card?.let { box ->
            box.removeAllViews()
            if (block != null) drawRunning(box, block) else drawIdle(box)
            a.activityTab.drawNumbers()
            if (fresh && Motion.on && box.isAttachedToWindow) { box.alpha = 0f; box.animate().alpha(1f).setDuration(220).start() }
        }
        banner?.let { box ->
            val was = box.visibility == View.VISIBLE
            val paused = if (block == null) phone.paused?.let { it to false } ?: pc.paused?.let { it to true } else null
            val show = block != null || paused != null
            if (show) { box.removeAllViews(); if (block != null) drawBanner(box, block) else drawPaused(box, paused!!.first, paused.second) }
            if (show != was) Motion.expand(box, show)
        }
        if (block != null) tick.run()
        a.renderLocks()
    }

    private fun clock(ms: Long): String {
        val s = (ms / 1000).toInt()
        return if (s >= 3600) "%d:%02d:%02d".format(s / 3600, s % 3600 / 60, s % 60) else "%d:%02d".format(s / 60, s % 60)
    }
    private fun at(ms: Long) = Instant.ofEpochMilli(ms).atZone(ZoneId.systemDefault()).toLocalTime().let { "%02d:%02d".format(it.hour, it.minute) }
    private fun spoken(b: LiveBlock) = "${if (b.isBreak) "Break" else b.title}${if (b.onPc) " on your PC" else ""}. ${(b.left() + 59_999) / 60_000} minutes left, ends at ${at(b.endsAt)}"

    // The flag climbs the peak as the timer runs.
    private fun drawRunning(box: LinearLayout, block: LiveBlock) = with(a) {
        val scene = DayScene(this).apply { turn = 2; task = if (block.isBreak) "rest" else Kinds.of(block.title) }
        val clock = label("", 46f, Color.WHITE, true).apply { letterSpacing = -0.02f; includeFontPadding = false }.fits(1.5f)
        val picture = FrameLayout(this).apply {
            layoutParams = LinearLayout.LayoutParams(MATCH, WRAP)
            minimumHeight = dp(172)
            addView(scene, FrameLayout.LayoutParams(MATCH, MATCH))
            addView(LinearLayout(context).apply {
                orientation = LinearLayout.VERTICAL
                gravity = Gravity.CENTER_VERTICAL
                setPadding(dp(18), dp(16), dp(18), dp(16))
                addView(label(if (block.isBreak) "Break" else block.title, 15f, Color.WHITE, true).apply { maxLines = 2; ellipsize = TextUtils.TruncateAt.END })
                addView(space(4))
                addView(clock)
                addView(space(6))
                addView(label((if (block.locked) "Locked until " else if (block.onPc) "On your PC until " else "Until ") + at(block.endsAt), 13f, 0xE6FFFFFF.toInt(), false))
            }, FrameLayout.LayoutParams(MATCH, WRAP, Gravity.TOP)) // clear of what stands in the lower half of the scenes
        }
        // One sentence for a screen reader in place of a clock that changes every second.
        oneVoice(picture)
        clocks += { b ->
            clock.text = clock(b.left())
            scene.climbTo(1f - b.left().toFloat() / (b.endsAt - b.startedAt).coerceAtLeast(1), animate = false)
            val say = spoken(b)
            if (picture.contentDescription != say) picture.contentDescription = say
        }
        box.addView(picture)
        box.addView(space(12))
        box.addView(controls(block, compact = false))
    }

    private fun drawBanner(box: LinearLayout, block: LiveBlock) = with(a) {
        val detail = label("", 13f, muted, false)
        box.addView(LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            minimumHeight = dp(48)
            addView(tile(if (block.isBreak) "sun" else "timer"))
            addView(LinearLayout(context).apply {
                orientation = LinearLayout.VERTICAL
                addView(label(if (block.isBreak) "Break" else block.title, 15f, textColor, true).apply { maxLines = 2; ellipsize = TextUtils.TruncateAt.END })
                addView(detail)
            }, LinearLayout.LayoutParams(0, WRAP, 1f))
            oneVoice(this)
            clocks += { b ->
                detail.text = clock(b.left()) + " left" + if (b.onPc) " on your PC" else ""
                val say = spoken(b)
                if (contentDescription != say) contentDescription = say
            }
            setOnClickListener { hapticTap(this); selectTab("activity") }
        })
        box.addView(controls(block, compact = true))
    }

    private fun drawPaused(box: LinearLayout, p: PausedBlock, onPc: Boolean) = with(a) {
        box.addView(LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            minimumHeight = dp(48)
            addView(tile("timer"))
            addView(LinearLayout(context).apply {
                orientation = LinearLayout.VERTICAL
                addView(label(p.title, 15f, textColor, true).apply { maxLines = 2; ellipsize = TextUtils.TruncateAt.END })
                addView(label("${p.minutes} min left", 13f, muted, false))
            }, LinearLayout.LayoutParams(0, WRAP, 1f))
            addView(linkText("Back to work") { act(FocusDesk.RESUME, onPc) }.apply { setPadding(dp(12), dp(12), dp(4), dp(12)) })
        })
    }

    private fun controls(block: LiveBlock, compact: Boolean): LinearLayout = with(a) {
        val picks = ArrayList<Pair<String, () -> Unit>>()
        if (block.inReach) {
            picks += "5 more min" to { act(FocusDesk.EXTEND, block.onPc) }
            if (block.isBreak) picks += "Back to work" to { act(FocusDesk.RESUME, block.onPc) }
            else if (block.canBreak) picks += "Break" to { act(FocusDesk.BREAK, block.onPc) }
        }
        picks += (if (block.isBreak) "End" else if (block.asks) "End block" else "Finish") to {
            if (block.asks) confirmStop(block) else act(FocusDesk.STOP, block.onPc)
        }
        LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            isBaselineAligned = false
            picks.forEachIndexed { i, (text, run) ->
                if (compact) addView(linkText(text) { run() }.apply { gravity = Gravity.CENTER; minHeight = dp(48); setPadding(dp(4), dp(8), dp(4), dp(8)) }.fits(1.4f), LinearLayout.LayoutParams(0, MATCH, 1f))
                else addView(quietButton(text, run).apply { setPadding(dp(6), 0, dp(6), 0) }.fits(1.4f), LinearLayout.LayoutParams(0, WRAP, 1f).also { if (i > 0) it.marginStart = dp(8) })
            }
        }
    }

    /** Tasks a block could be about, the nearest first. */
    private fun nextTasks(): List<AdretTask> {
        val soon = "${java.time.LocalDate.now().plusDays(7)}"
        return a.tasks.filter { it.open() && (it.dueAt?.take(10) ?: soon) <= soon }.sortedWith(compareBy({ it.dueAt ?: "9999" }, { it.priority ?: 3 })).take(8)
    }

    private fun drawIdle(box: LinearLayout) = with(a) {
        val paused = phone.paused?.let { it to false } ?: pc.paused?.let { it to true }
        if (paused != null) {
            box.addView(LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; drawPaused(this, paused.first, paused.second) })
            box.addView(space(12))
        }
        val ring = RingView(this, tint(accent, 34), accent, 10f, Kinds.ink(262f, paper))
        val number = label("", 46f, textColor, true).apply { gravity = Gravity.CENTER; includeFontPadding = false; letterSpacing = -0.03f }.fits(1.2f)
        val lengths = LinearLayout(this)
        // Changing the length changes only the dial, so what is being typed stays.
        fun length(m: Int) {
            minutes = m.coerceIn(5, 120)
            number.text = "$minutes"
            ringAt = (minutes / 60f).coerceAtMost(1f)
            ring.post { ring.setProgress(ringAt) }
            lengths.removeAllViews()
            listOf(15, 25, 45, 60).forEach { n -> lengths.addView(segment("$n", minutes == n) { length(n) }.apply { contentDescription = "$n minutes" }) }
        }
        fun step(text: String, by: Int, says: String) = label(text, 26f, textColor, false).apply {
            gravity = Gravity.CENTER; includeFontPadding = false
            background = rippleRounded(panel2, dp(26), Color.TRANSPARENT)
            contentDescription = says; role()
            setOnClickListener { hapticTap(this); length((minutes / 5 + by) * 5) }
        }.fits(1.1f)
        ring.setProgress(ringAt, animate = false)
        // A narrow screen gets a smaller dial, so both buttons stay on it.
        val room = minOf(resources.displayMetrics.widthPixels, dp(MainActivity.WIDEST)) - dp(72 + 2 * 52)
        val gap = ((room - dp(164)) / 2).coerceIn(dp(10), dp(22))
        val dial = (room - 2 * gap).coerceIn(dp(96), dp(164))
        box.addView(LinearLayout(this).apply {
            gravity = Gravity.CENTER
            setPadding(0, dp(4), 0, dp(12))
            addView(step("\u2212", -1, "5 minutes less"), LinearLayout.LayoutParams(dp(52), dp(52)))
            addView(FrameLayout(context).apply {
                addView(ring, FrameLayout.LayoutParams(MATCH, MATCH))
                addView(LinearLayout(context).apply {
                    orientation = LinearLayout.VERTICAL
                    gravity = Gravity.CENTER
                    addView(number)
                    addView(label("min", 14f, muted, false).apply { gravity = Gravity.CENTER; includeFontPadding = false; setPadding(0, dp(4), 0, 0) }.fits(1.2f))
                }, FrameLayout.LayoutParams(MATCH, MATCH))
            }, LinearLayout.LayoutParams(dial, dial).also { it.marginStart = gap; it.marginEnd = gap })
            addView(step("+", 1, "5 minutes more"), LinearLayout.LayoutParams(dp(52), dp(52)))
        })
        box.addView(lengths)
        length(minutes)
        box.addView(space(8))
        // Typing a name and picking a task are one field.
        val next = nextTasks()
        box.addView(LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL
            background = rounded(panel2, dp(14), Color.TRANSPARENT)
            val field = input("What are you working on?").apply {
                setText(draft)
                background = null
                setOnFocusChangeListener { _, has -> (parent as? View)?.background = rounded(panel2, dp(14), if (has) accent else Color.TRANSPARENT) }
                onText { typed -> if (typed != draft) forTask = null; draft = typed }
            }
            addView(field, LinearLayout.LayoutParams(0, WRAP, 1f))
            if (next.isNotEmpty()) addView(iconImage(R.drawable.ic_chevron, "Pick a task") { at ->
                hideKeyboard()
                menu(at, next.map { t -> Pick(t.title, t.dueAt?.let { dueLabel(it) }.orEmpty(), on = t.id == forTask) { prepare(t.title, t.minutes ?: minutes, t.id); draw() } })
            }.apply { background = rippleRounded(Color.TRANSPARENT, dp(14), Color.TRANSPARENT); imageTintList = android.content.res.ColorStateList.valueOf(muted) })
        })
        box.addView(space(10))
        box.addView(LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL
            if (lanLink.joined) addView(chooser(if (phone.onPc) "PC" else "Phone") { at ->
                menu(at, listOf(Pick("This phone", on = !phone.onPc) { phone.onPc = false; draw() }, Pick("Your PC", on = phone.onPc) { phone.onPc = true; draw() }))
            }.apply { minimumHeight = dp(48); background = rippleRounded(panel2, dp(14), Color.TRANSPARENT); contentDescription = if (phone.onPc) "Runs on your PC" else "Runs on this phone" })
            // The PC follows its own protection rules.
            if (!(phone.onPc && lanLink.joined)) addView(chooser(GUARDS.first { it.first == phone.guard }.second) { at ->
                menu(at, GUARDS.map { (key, name, what) -> Pick(name, what, on = key == phone.guard) { chooseGuard(key) } })
            }.apply { minimumHeight = dp(48); background = rippleRounded(panel2, dp(14), Color.TRANSPARENT) })
            addView(wideButton("Start focus") { start() }, LinearLayout.LayoutParams(0, WRAP, 1f))
        })
    }

    private fun chooseGuard(key: String) {
        phone.guard = key
        draw()
        if (key == "relaxed") return
        // A cover needs to know which app is open, and to be drawn over it.
        if (!WellbeingReader.hasUsageAccess(a)) a.openSettings(android.provider.Settings.ACTION_USAGE_ACCESS_SETTINGS, own = false)
        else if (!android.provider.Settings.canDrawOverlays(a)) a.openSettings(android.provider.Settings.ACTION_MANAGE_OVERLAY_PERMISSION)
    }

    // ── doing ────────────────────────────────────────────────────────────────
    fun start() {
        if (live != null) { a.cheers.show("A block is already running", "", live!!.title); return }
        val name = draft.trim().ifBlank { "Focus" }
        a.hideKeyboard()
        if (phone.onPc && a.lanLink.joined) {
            phone.lastMinutes = minutes
            onPc("start", JSONObject().put("title", name).put("task_id", forTask ?: JSONObject.NULL).put("minutes", minutes)) {
                a.hapticConfirm(); a.cheers.show("Focus on", "🎯", "$minutes minutes on your PC", a.green)
            }
            return
        }
        FocusDesk.start(a, name, minutes)
        a.hapticConfirm()
        draw()
        a.cheers.show("Focus on", "🎯", when (phone.guard) { "strict" -> "$minutes minutes. Distracting apps are covered."; "locked" -> "$minutes minutes, locked"; else -> "$minutes minutes. You get a nudge if you drift." }, a.green)
        publish()
    }

    /** Asked for in words: more time on what is running, wherever it runs. */
    fun extend(minutes: Int) {
        val block = live ?: return
        val done = { a.cheers.show("$minutes min added", tone = a.accent) }
        if (block.onPc) return onPc(FocusDesk.EXTEND, JSONObject().put("minutes", minutes), done)
        FocusDesk.act(a, FocusDesk.EXTEND, minutes)
        draw(); publish(); done()
    }

    private fun act(action: String, onPc: Boolean) {
        if (onPc) { onPc(action) { if (action == FocusDesk.STOP) a.cheers.show("Block finished", "", "Saved on your PC", a.sky) }; return }
        val logged = FocusDesk.act(a, action)
        if (action == FocusDesk.STOP && logged > 0) a.cheers.show("Logged $logged min", "⏱", "Partial blocks still count.", a.sky)
        draw()
        publish()
    }

    private fun onPc(action: String, more: JSONObject = JSONObject(), done: () -> Unit = {}) {
        if (busy) return
        busy = true
        a.scope.launch {
            runCatching { FocusDesk.pc(a, action, more) }
                .onSuccess { pc = it; pcReached = true; done() }
                .onFailure {
                    val away = it is java.io.IOException
                    if (away) pcReached = false
                    a.cheers.show(if (away) "Your PC can't be reached" else "That did not work", "", it.message.orEmpty(), a.red)
                }
            busy = false
            draw()
        }
    }

    private fun publish() { a.scope.launch { FocusDesk.publish(a); a.days.load() } }

    private fun ended() {
        a.contentFrame.removeCallbacks(tick)
        val was = phone.running
        // The alarm and this clock both see the end; the first one takes it. Five more minutes may have come in between.
        if (was == null || was.remainingMs() > 1_500) { FocusDesk.follow(a); draw(); return }
        val minutes = phone.finish(true)
        FocusDesk.follow(a)
        draw()
        // The phone may lie on the desk with this page open.
        runCatching { android.media.RingtoneManager.getRingtone(a, android.media.RingtoneManager.getDefaultUri(android.media.RingtoneManager.TYPE_NOTIFICATION))?.play() }
        if (was.isBreak) a.cheers.show("Break is over", "", phone.paused?.let { "${it.minutes} min left on ${it.title}" }.orEmpty(), a.accent)
        else if (minutes > 0) {
            a.hapticConfirm()
            a.confetti.post { a.confetti.cannons() }
            val (head, sub) = CheerLines.focus(minutes)
            a.cheers.show(head, "🎯", sub, a.green)
        }
        publish()
    }

    /** A protected block ends only after a second question. This also ends a locked one. */
    private fun confirmStop(block: LiveBlock) {
        if (!block.onPc) {
            val left = FocusLock.stopsLeft(a)
            if (left == 0) { a.cheers.show(FocusLock.says(block.endsAt), "", "No emergency stops left today", a.red); return }
            android.app.AlertDialog.Builder(a).setTitle(if (block.title == "Focus") "End this block?" else "End ${block.title}?")
                .setMessage("This block is locked. Ending it uses one of today’s $left emergency stop${if (left == 1) "" else "s"}.")
                .setPositiveButton("End") { _, _ -> FocusDesk.emergencyStop(a)?.let { if (it > 0) a.cheers.show("Logged $it min", "⏱", "Partial blocks still count.", a.sky) }; draw(); publish() }
                .setNegativeButton("Keep going", null).show()
            return
        }
        android.app.AlertDialog.Builder(a)
            .setTitle(if (block.title == "Focus") "End this block?" else "End ${block.title}?")
            .setMessage(if (block.locked) "This block is locked. Ending it uses one of today’s emergency stops." else "It ends on your PC too.")
            .setPositiveButton("End") { _, _ ->
                a.hapticConfirm()
                a.scope.launch {
                    val ended = runCatching { stopOnPc(block) }
                        .getOrElse { a.cheers.show("The block is still running", "", a.friendly(it), a.red); poll(); return@launch }
                    pc = PcFocus(null, null)
                    draw()
                    if (ended) { a.cheers.show("Block ended", "", "", a.sky); return@launch }
                    a.cheers.show("Sent to your PC", "", "The block ends there once it hears this", a.sky)
                    // A PC that refuses puts its block back within a few seconds.
                    kotlinx.coroutines.delay(15_000)
                    look()
                    if (pc.block?.onPc == true && kotlin.math.abs(pc.block!!.endsAt - block.endsAt) < 5_000) a.cheers.show("The block is still running", "", "Your PC did not end it", a.red)
                }
            }
            .setNegativeButton("Keep going", null).show()
    }

    /** True once the PC itself ended it, which it may refuse. The server can only pass the wish on. */
    private suspend fun stopOnPc(block: LiveBlock): Boolean {
        if (block.inReach) try {
            kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) { a.lanLink.stopBlock() }
            return true
        } catch (_: java.io.IOException) { /* It just went out of reach. */ }
        a.client().stopFocus()
        return false
    }
}
