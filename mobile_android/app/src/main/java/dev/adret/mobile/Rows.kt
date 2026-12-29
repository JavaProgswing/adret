package dev.adret.mobile

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.drawable.GradientDrawable
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.LinearLayout
import android.widget.ScrollView

private const val WRAP = ViewGroup.LayoutParams.WRAP_CONTENT
private const val MATCH = ViewGroup.LayoutParams.MATCH_PARENT

/**
 * A list in one shape: filled rows with a small gap between them, round on the outside and
 * almost square inside. Material calls it a segmented list and asks for it in place of divider lines.
 */
@SuppressLint("ViewConstructor")
class RowGroup(context: Context, fill: Int, side: Int) : LinearLayout(context) {
    private val d = resources.displayMetrics.density
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = fill }
    private val shape = Path()

    init {
        orientation = VERTICAL
        setWillNotDraw(false)
        setPadding(side, 0, side, 0)
        dividerDrawable = GradientDrawable().apply { setSize(0, (2 * d).toInt()); setColor(Color.TRANSPARENT) }
        showDividers = SHOW_DIVIDER_MIDDLE
        layoutParams = LayoutParams(MATCH, WRAP)
    }

    override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) { super.onLayout(changed, l, t, r, b); invalidate() }

    override fun onDraw(canvas: Canvas) {
        val shown = (0 until childCount).map { getChildAt(it) }.filter { it.visibility == View.VISIBLE && it.height > 0 }
        val big = 20 * d; val small = 5 * d
        shown.forEachIndexed { i, v ->
            val up = if (i == 0) big else small; val down = if (i == shown.lastIndex) big else small
            shape.reset()
            shape.addRoundRect(0f, v.top.toFloat(), width.toFloat(), v.bottom.toFloat(), floatArrayOf(up, up, up, up, down, down, down, down), Path.Direction.CW)
            canvas.drawPath(shape, paint)
        }
    }
}

/** An empty list. Rows bring their own height; `side` is the room left and right of them. */
internal fun MainActivity.group(side: Int = 16, fill: RowGroup.() -> Unit = {}): RowGroup = RowGroup(this, panel, dp(side)).apply { fill() }

/** What the next group or card is about, with at most one thing to do about it. */
internal fun MainActivity.sectionTitle(text: String, action: String? = null, run: () -> Unit = {}): LinearLayout = LinearLayout(this).apply {
    gravity = Gravity.CENTER_VERTICAL
    minimumHeight = dp(48)
    setPadding(dp(4), dp(6), dp(4), 0)
    addView(label(text, 15.5f, textColor, true).heading(), LinearLayout.LayoutParams(0, WRAP, 1f))
    if (action != null) addView(linkText(action) { run() }.apply { setPadding(dp(12), dp(12), 0, dp(12)) })
}

/** One number with its name, for the few that matter on a page. They share a row evenly. */
internal fun MainActivity.stats(vararg items: Pair<String, String>): LinearLayout = LinearLayout(this).apply {
    layoutParams = LinearLayout.LayoutParams(MATCH, WRAP).also { it.bottomMargin = dp(10) }
    items.forEachIndexed { i, (value, name) ->
        addView(LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(14), dp(12), dp(8), dp(12))
            background = rounded(panel, dp(18), edge)
            addView(label(value, 20f, textColor, true).apply { maxLines = 1; ellipsize = android.text.TextUtils.TruncateAt.END; includeFontPadding = false }.fits(1.25f))
            addView(label(name, 13f, muted, false).apply { maxLines = 1; setPadding(0, dp(3), 0, 0) }.fits(1.25f))
            oneVoice(this); contentDescription = "$name: $value"
        }, LinearLayout.LayoutParams(0, MATCH, 1f).also { if (i > 0) it.marginStart = dp(8) })
    }
}

/** Something could not be fetched. Says so in one line, with the way to ask again beside it. */
internal fun MainActivity.awayRow(problem: String, again: () -> Unit): View = LinearLayout(this).apply {
    gravity = Gravity.CENTER_VERTICAL
    setPadding(dp(16), dp(4), dp(12), dp(4))
    background = rounded(panel, dp(18), edge)
    layoutParams = LinearLayout.LayoutParams(MATCH, WRAP).also { it.bottomMargin = dp(10) }
    addView(label(problem, 13.5f, muted, false), LinearLayout.LayoutParams(0, WRAP, 1f))
    addView(linkText("Try again") { LanLink.moved(); again() }.apply { setPadding(dp(14), dp(12), dp(4), dp(12)) })
}

/** Back to the start of the page this view is on. */
internal fun View.pageTop() {
    var up = parent
    while (up != null && up !is ScrollView) up = up.parent
    (up as? ScrollView)?.let { if (Motion.on) it.smoothScrollTo(0, 0) else it.scrollTo(0, 0) }
}
