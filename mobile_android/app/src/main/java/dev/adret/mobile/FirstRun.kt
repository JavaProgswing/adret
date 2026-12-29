package dev.adret.mobile

import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Color
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import java.time.LocalDate

private const val MATCH = ViewGroup.LayoutParams.MATCH_PARENT
private const val WRAP = ViewGroup.LayoutParams.WRAP_CONTENT

/** The first minutes with the app: where it is used, the day's times, one task. */
class FirstRun(private val a: MainActivity) {
    private val prefs = prefs(a)
    private var page: String
        get() = prefs.getString("page", null) ?: "where"
        set(value) = prefs.edit().putString("page", value).apply()
    private lateinit var root: FrameLayout
    private lateinit var body: LinearLayout
    private lateinit var foot: LinearLayout
    private lateinit var scene: DayScene
    private var due: String? = LocalDate.now().toString()
    private var typed = ""

    private val pages get() = listOfNotNull("where", "link".takeIf { page == "link" || !a.unlinked }, "view", "day", "task")
    private lateinit var dots: LinearLayout

    fun show(): Unit = with(a) {
        scene = DayScene(this, 0, false).apply { lift = 26 }
        body = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        foot = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        dots = LinearLayout(this).apply { gravity = Gravity.CENTER; setPadding(0, dp(16), 0, 0); importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS }
        // The picture fills the top, up to the clock; a card with the question overlaps it.
        val card = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = android.graphics.drawable.GradientDrawable().apply { setColor(bg); val r = dp(28).toFloat(); cornerRadii = floatArrayOf(r, r, r, r, 0f, 0f, 0f, 0f) }
            addView(dots, LinearLayout.LayoutParams(MATCH, WRAP))
            addView(ScrollView(context).apply { isVerticalScrollBarEnabled = false; isFillViewport = true; addView(body, FrameLayout.LayoutParams(MATCH, WRAP)) }, LinearLayout.LayoutParams(MATCH, 0, 1f))
            addView(foot, LinearLayout.LayoutParams(MATCH, WRAP))
        }
        val metrics = resources.displayMetrics
        val side = (metrics.widthPixels - dp(520)).coerceAtLeast(0) / 2 + dp(22)
        val tall = (metrics.heightPixels * if (metrics.heightPixels < dp(640)) .26f else .40f).toInt()
        root = FrameLayout(this).apply {
            setBackgroundColor(bg)
            isClickable = true
            addView(scene, FrameLayout.LayoutParams(MATCH, tall))
            addView(card, FrameLayout.LayoutParams(MATCH, MATCH).also { it.topMargin = tall - dp(28) })
        }
        ViewCompat.setOnApplyWindowInsetsListener(root) { _, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom
            card.setPadding(bars.left + side, 0, bars.right + side, maxOf(bars.bottom, ime) + dp(12))
            // The keyboard needs the room.
            val top = if (ime > 0) bars.top + dp(56) else tall - dp(28)
            (card.layoutParams as FrameLayout.LayoutParams).let { if (it.topMargin != top) { it.topMargin = top; card.requestLayout() } }
            insets
        }
        stage.addView(root, 1, FrameLayout.LayoutParams(MATCH, MATCH))
        ViewCompat.requestApplyInsets(root)
        lightClock(true)
        behind(false)
        draw()
    }

    private fun lightClock(on: Boolean) { androidx.core.view.WindowCompat.getInsetsController(a.window, a.window.decorView).isAppearanceLightStatusBars = if (on) false else a.paper; @Suppress("DEPRECATION") a.window.run { statusBarColor = if (on) Color.TRANSPARENT else clock } }
    @Suppress("DEPRECATION") private val clock = a.window.statusBarColor

    private fun drawDots() = with(a) {
        dots.removeAllViews()
        val at = pages.indexOf(page)
        pages.indices.forEach { i ->
            dots.addView(View(this).apply { background = rounded(if (i == at) accent else if (i < at) tint(accent, 130) else border2, dp(4), Color.TRANSPARENT) }, LinearLayout.LayoutParams(dp(if (i == at) 24 else 7), dp(7)).also { it.marginStart = dp(3); it.marginEnd = dp(3) })
        }
    }

    // The app waits underneath: no keyboard focus and nothing read out from it.
    private fun behind(on: Boolean) = (a.stage.getChildAt(0) as ViewGroup).let {
        it.descendantFocusability = if (on) ViewGroup.FOCUS_BEFORE_DESCENDANTS else ViewGroup.FOCUS_BLOCK_DESCENDANTS
        it.importantForAccessibility = if (on) View.IMPORTANT_FOR_ACCESSIBILITY_AUTO else View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
    }

    /** True when there was a page to go back to. */
    fun back(): Boolean { val i = pages.indexOf(page); if (i <= 0) return false; go(pages[i - 1]); return true }

    private fun go(next: String) {
        a.hideKeyboard()
        page = next
        if (!Motion.on) { draw(); return }
        listOf(body, foot).forEach { it.animate().alpha(0f).setDuration(110).start() }
        body.postDelayed({ draw(); listOf(body, foot).forEach { it.animate().alpha(1f).setDuration(200).start() }; body.translationY = a.dp(14).toFloat(); body.animate().translationY(0f).setDuration(240).start() }, 115)
    }

    /** Linked, by whichever way: carry on from here. */
    fun linked() { page = "view" }

    fun draw(): Unit = with(a) {
        body.removeAllViews(); foot.removeAllViews()
        drawDots()
        scene.climbTo(mapOf("where" to .1f, "link" to .3f, "view" to .5f, "day" to .7f, "task" to .95f)[page] ?: 0f)
        scene.hour = mapOf("where" to 6.4f, "link" to 9f, "view" to 13f, "day" to 18.2f, "task" to 21.5f)[page]
        scene.scene = when (page) { "where" -> "peak"; "link" -> "city"; "day" -> "camp"; "task" -> "newyear"; else -> null }
        fun title(text: String) = body.addView(label(text, 25f, textColor, true).apply { setPadding(0, dp(24), 0, dp(14)); if (android.os.Build.VERSION.SDK_INT >= 28) isAccessibilityHeading = true })
        fun later(text: String, run: () -> Unit) = foot.addView(quietButton(text, run).apply { background = rippleRounded(Color.TRANSPARENT, dp(14), Color.TRANSPARENT); setTextColor(muted) }, LinearLayout.LayoutParams(MATCH, WRAP).also { it.topMargin = dp(4) })
        /** Back and Next share one row, in the same place on every page. */
        fun onward(text: String, run: () -> Unit): android.widget.Button = wideButton(text, run).also { next ->
            foot.addView(LinearLayout(this).apply {
                if (pages.indexOf(page) > 0) addView(quietButton("Back") { this@FirstRun.back() }.apply { minHeight = dp(48) }, LinearLayout.LayoutParams(0, WRAP, 1f).also { it.marginEnd = dp(10) })
                addView(next, LinearLayout.LayoutParams(0, WRAP, 2f))
            }, LinearLayout.LayoutParams(MATCH, WRAP).also { it.topMargin = dp(8) })
        }
        when (page) {
            "link" -> {
                title("Link your PC")
                body.addView(label("On your PC open Settings, Phone, and press Show code.", 15f, muted, false))
                foot.addView(wideButton("Scan the code") { launchScan() })
                foot.addView(quietButton("Type it instead") { showLanCodeDialog() }, LinearLayout.LayoutParams(MATCH, WRAP).also { it.topMargin = dp(8) })
                later("Later") { go("view") }
            }
            "view" -> {
                title("Pick your view")
                val now = Scenes.one(this)
                val each = (resources.displayMetrics.widthPixels.coerceAtMost(dp(520)) - dp(44) - dp(16)) / 3
                (listOf<String?>(null, "peak", "sea", "camp", "city", "island", "balloon", "train", "cabin")).chunked(3).forEach { row ->
                    body.addView(LinearLayout(this).apply {
                        setPadding(0, 0, 0, dp(10))
                        row.forEachIndexed { i, key -> addView(sceneTile(key, now == key, each, dp(80), 18.3f) { Scenes.setOne(context, key); scene.scene = key; draw() }, LinearLayout.LayoutParams(each, WRAP).also { if (i > 0) it.marginStart = dp(8) }) }
                    })
                }
                onward("Next") { go("day") }
            }
            "day" -> {
                title("Your day")
                body.addView(routineRows { draw() })
                if (!notificationsOn()) body.addView(choice("bell", "Allow notifications", "Reminders and alarms") { askNotifications() })
                onward("Next") { keepTimes(); go("task") }
            }
            "task" -> {
                title(if (tasks.any { it.open() }) "Anything to add?" else "One thing to get done")
                val field = input("Finish the lab report").apply {
                    setText(typed); inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
                    imeOptions = EditorInfo.IME_ACTION_DONE or EditorInfo.IME_FLAG_NO_EXTRACT_UI
                    setOnEditorActionListener { _, _, _ -> finish(text.toString()); true }
                }
                body.addView(field, LinearLayout.LayoutParams(MATCH, WRAP))
                val days = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(0, dp(12), 0, 0) }
                fun drawDays() {
                    days.removeAllViews()
                    val today = LocalDate.now()
                    days.addView(chips(listOf("Today" to "$today", "Tomorrow" to "${today.plusDays(1)}", "No date" to null).map { (t, d) -> Triple(t, due == d) { due = d; drawDays() } }))
                }
                drawDays()
                body.addView(days)
                val start = onward("Skip") { finish(field.text.toString()) }
                field.onText { typed = it; start.text = if (it.isBlank()) "Skip" else "Add and start" }
            }
            else -> {
                title("Where will you use it?")
                body.addView(choice("phone", "Just this phone", "Everything stays here") { go("view") })
                body.addView(choice("laptop", "With my PC", "Tasks, focus and notes on both") { go("link") })
            }
        }
    }

    private fun choice(icon: String, title: String, sub: String, run: () -> Unit): View = with(a) {
        LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL
            minimumHeight = dp(76)
            setPadding(dp(16), dp(12), dp(14), dp(12))
            background = rippleRounded(panel, dp(18), border)
            addView(tile(icon))
            addView(LinearLayout(context).apply {
                orientation = LinearLayout.VERTICAL
                addView(label(title, 16f, textColor, true))
                addView(label(sub, 13f, muted, false))
            }, LinearLayout.LayoutParams(0, WRAP, 1f))
            addView(ImageView(context).apply { setImageResource(R.drawable.ic_chevron); rotation = -90f; imageTintList = ColorStateList.valueOf(muted) }, LinearLayout.LayoutParams(dp(20), dp(20)))
            role(); pressable(.98f)
            setOnClickListener { hapticTap(this); run() }
            layoutParams = LinearLayout.LayoutParams(MATCH, WRAP).also { it.bottomMargin = dp(12) }
        }
    }

    private fun finish(task: String) {
        a.hideKeyboard()
        done(a)
        a.firstRun = null
        behind(true)
        lightClock(false)
        root.animate().alpha(0f).setDuration(if (Motion.on) 260L else 0L).withEndAction { a.stage.removeView(root) }.start()
        if (task.isNotBlank()) a.addTaskFromText(task.trim()) { it.dueOr(due) }
    }

    companion object {
        private fun prefs(c: Context) = c.getSharedPreferences("welcome", Context.MODE_PRIVATE)
        fun done(c: Context) = prefs(c).edit().putBoolean("done", true).remove("page").apply()
        /** Only somebody with nothing here yet; a half finished welcome goes on where it was. */
        fun needed(a: MainActivity, empty: Boolean): Boolean {
            val p = prefs(a)
            if (p.getBoolean("done", false)) return false
            if (p.contains("page") || (empty && a.unlinked)) return true
            done(a)
            return false
        }
    }
}
