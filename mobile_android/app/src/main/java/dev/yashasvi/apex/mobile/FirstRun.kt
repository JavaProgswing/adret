package dev.yashasvi.apex.mobile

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

    private val pages get() = listOfNotNull("where", "link".takeIf { page == "link" || !a.unlinked }, "day", "task")

    fun show(): Unit = with(a) {
        scene = DayScene(this)
        body = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        foot = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val column = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            addView(scene, LinearLayout.LayoutParams(MATCH, dp(170)))
            addView(ScrollView(context).apply { isVerticalScrollBarEnabled = false; isFillViewport = true; addView(body, FrameLayout.LayoutParams(MATCH, WRAP)) }, LinearLayout.LayoutParams(MATCH, 0, 1f))
            addView(foot, LinearLayout.LayoutParams(MATCH, WRAP))
        }
        root = FrameLayout(this).apply {
            setBackgroundColor(bg)
            isClickable = true
            // A phone on its side or a tablet keeps one readable column.
            addView(column, FrameLayout.LayoutParams(if (resources.displayMetrics.widthPixels > dp(560)) dp(520) else MATCH, MATCH, Gravity.CENTER_HORIZONTAL))
        }
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom
            v.setPadding(bars.left + dp(20), bars.top + dp(16), bars.right + dp(20), maxOf(bars.bottom, ime) + dp(12))
            scene.visibility = if (ime > 0) View.GONE else View.VISIBLE
            insets
        }
        stage.addView(root, 1, FrameLayout.LayoutParams(MATCH, MATCH))
        ViewCompat.requestApplyInsets(root)
        behind(false)
        draw()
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
    fun linked() { page = "day" }

    fun draw(): Unit = with(a) {
        body.removeAllViews(); foot.removeAllViews()
        scene.climbTo(mapOf("where" to .12f, "link" to .35f, "day" to .6f, "task" to .9f)[page] ?: 0f)
        fun title(text: String) = body.addView(label(text, 25f, textColor, true).apply { setPadding(0, dp(24), 0, dp(14)); if (android.os.Build.VERSION.SDK_INT >= 28) isAccessibilityHeading = true })
        fun later(text: String, run: () -> Unit) = foot.addView(quietButton(text, run).apply { background = rippleRounded(Color.TRANSPARENT, dp(14), Color.TRANSPARENT); setTextColor(muted) }, LinearLayout.LayoutParams(MATCH, WRAP).also { it.topMargin = dp(4) })
        when (page) {
            "link" -> {
                title("Link your PC")
                body.addView(label("On your PC open Apex, then Settings, Phone, and press Show code.", 15f, muted, false))
                foot.addView(wideButton("Scan the code") { launchScan() })
                foot.addView(quietButton("Type it instead") { showLanCodeDialog() }, LinearLayout.LayoutParams(MATCH, WRAP).also { it.topMargin = dp(8) })
                later("Later") { go("day") }
            }
            "day" -> {
                title("Your day")
                body.addView(routineRows { draw() })
                if (!notificationsOn()) body.addView(choice("bell", "Allow notifications", "Reminders and alarms") { askNotifications() })
                foot.addView(wideButton("Next") { keepTimes(); go("task") })
            }
            "task" -> {
                title(if (tasks.any { it.open() }) "Anything to add?" else "One thing to get done")
                val field = input("Finish the lab report").apply {
                    setText(typed); inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
                    imeOptions = EditorInfo.IME_ACTION_DONE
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
                val start = wideButton("Skip") { finish(field.text.toString()) }
                field.onText { typed = it; start.text = if (it.isBlank()) "Skip" else "Add and start" }
                foot.addView(start)
            }
            else -> {
                title("Welcome to Apex")
                body.addView(choice("phone", "Just this phone", "Everything stays here") { go("day") })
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
        root.animate().alpha(0f).setDuration(if (Motion.on) 260L else 0L).withEndAction { a.stage.removeView(root) }.start()
        if (task.isNotBlank()) a.addTaskFromText(task.trim(), "Task added", due)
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
