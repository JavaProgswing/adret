package dev.adret.mobile

import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.PopupWindow
import android.widget.ScrollView

private const val WRAP = ViewGroup.LayoutParams.WRAP_CONTENT
private const val MATCH = ViewGroup.LayoutParams.MATCH_PARENT

/** One choice in a menu: its words, what it stands at, whether it is the current one, and a line above it. */
internal class Pick(val title: String, val detail: String = "", val on: Boolean = false, val dot: Int? = null, val line: Boolean = false, val run: () -> Unit)

/** A card of choices next to what was tapped, in the colours of the theme. */
internal fun MainActivity.menu(anchor: View, rows: List<Pick>) {
    lateinit var window: PopupWindow
    val list = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(6), dp(6), dp(6), dp(6)) }
    val dots = rows.any { it.dot != null }
    rows.forEach { pick ->
        if (pick.line) list.addView(hairline().apply { (layoutParams as LinearLayout.LayoutParams).setMargins(dp(10), dp(4), dp(10), dp(4)) })
        list.addView(LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL
            minimumHeight = dp(48)
            setPadding(dp(12), dp(6), dp(12), dp(6))
            background = rippleRounded(if (pick.on) accentSoft else Color.TRANSPARENT, dp(12), Color.TRANSPARENT)
            // Every title starts at the same place, also where there is no colour to show.
            if (dots) addView(View(context).apply { pick.dot?.let { background = rounded(it, dp(6), if (it == look.bg) border2 else Color.TRANSPARENT) } }, LinearLayout.LayoutParams(dp(12), dp(12)).also { p -> p.marginEnd = dp(12) })
            // A sentence goes under its title; a short value stays beside it.
            val under = pick.detail.length > 14
            addView(LinearLayout(context).apply {
                orientation = LinearLayout.VERTICAL
                addView(label(pick.title, 15f, if (pick.on) accent else textColor, pick.on))
                if (under) addView(label(pick.detail, 13f, muted, false).apply { setPadding(0, dp(1), 0, dp(1)) })
            }, LinearLayout.LayoutParams(0, WRAP, 1f))
            if (pick.detail.isNotBlank() && !under) addView(label(pick.detail, 13.5f, muted, false).apply { setPadding(dp(12), 0, 0, 0) })
            role(selected = if (pick.on) true else null)
            setOnClickListener { hapticTap(this); window.dismiss(); pick.run() }
        }, LinearLayout.LayoutParams(MATCH, WRAP))
    }
    val card = ScrollView(this).apply { background = rounded(panel2, dp(18), border2); clipToOutline = true; isVerticalScrollBarEnabled = false; addView(list) }
    val wide = dp(248)
    card.measure(View.MeasureSpec.makeMeasureSpec(wide, View.MeasureSpec.EXACTLY), View.MeasureSpec.UNSPECIFIED)
    val tall = minOf(card.measuredHeight, resources.displayMetrics.heightPixels / 2)
    window = PopupWindow(card, wide, tall, true).apply { setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT)); elevation = dp(12).toFloat(); isOutsideTouchable = true }
    val at = IntArray(2).also { anchor.getLocationInWindow(it) }
    val screen = resources.displayMetrics
    // Under what was tapped, or above it when there is no room; a wide row opens it on the right, where its value is.
    val x = (if (anchor.width > screen.widthPixels / 2) at[0] + anchor.width - wide else at[0]).coerceIn(dp(12), maxOf(dp(12), screen.widthPixels - wide - dp(12)))
    val below = at[1] + anchor.height + dp(6)
    val up = below + tall > screen.heightPixels - dp(24)
    window.showAtLocation(anchor, Gravity.NO_GRAVITY, x, if (up) maxOf(dp(24), at[1] - tall - dp(6)) else below)
    if (Motion.on) { card.alpha = 0f; card.translationY = dp(if (up) 6 else -6).toFloat(); card.animate().alpha(1f).translationY(0f).setDuration(160).setInterpolator(Motion.ease).start() }
}

/** What a page is showing now. Tapping it opens the menu that changes it. */
internal fun MainActivity.chooser(text: String, dot: Int? = null, onClick: (View) -> Unit): LinearLayout = LinearLayout(this).apply {
    gravity = Gravity.CENTER_VERTICAL
    minimumHeight = dp(44)
    setPadding(dp(14), 0, dp(10), 0)
    background = rippleRounded(panel, dp(14), border)
    dot?.let { addView(View(context).apply { background = rounded(it, dp(5), Color.TRANSPARENT) }, LinearLayout.LayoutParams(dp(10), dp(10)).also { p -> p.marginEnd = dp(8) }) }
    addView(label(text, 14.5f, textColor, true).apply { maxLines = 1; ellipsize = android.text.TextUtils.TruncateAt.END; maxWidth = dp(170) })
    addView(ImageView(context).apply { setImageResource(R.drawable.ic_chevron); imageTintList = ColorStateList.valueOf(faint) }, LinearLayout.LayoutParams(dp(18), dp(18)).also { it.marginStart = dp(6) })
    layoutParams = LinearLayout.LayoutParams(WRAP, WRAP).also { it.marginEnd = dp(8) }
    role(tap = "choose")
    setOnClickListener { hapticTap(this); onClick(this) }
}
