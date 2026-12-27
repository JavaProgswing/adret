package dev.yashasvi.apex.mobile

import android.content.Context
import android.os.Build
import android.util.TypedValue
import android.view.View
import android.view.ViewGroup
import android.view.accessibility.AccessibilityManager
import android.widget.Button
import android.widget.TextView
import androidx.core.view.AccessibilityDelegateCompat
import androidx.core.view.ViewCompat
import androidx.core.view.accessibility.AccessibilityNodeInfoCompat

// What a screen reader, switch or voice control is told about views that are drawn by hand.

/** Reads as one thing: the description of the group, not each part of it. */
internal fun oneVoice(group: ViewGroup) {
    for (i in 0 until group.childCount) group.getChildAt(i).importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
    group.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_YES
    ViewCompat.setScreenReaderFocusable(group, true)
}

internal fun <T : View> T.heading(): T = apply { ViewCompat.setAccessibilityHeading(this, true) }

internal fun <T : View> T.state(text: String): T = apply { ViewCompat.setStateDescription(this, text) }

/** Says "button" (or tab, or checkbox) for a plain view that acts like one. */
internal fun <T : View> T.role(name: String = Button::class.java.name, selected: Boolean? = null, checked: Boolean? = null, tap: String? = null): T = apply {
    ViewCompat.setAccessibilityDelegate(this, object : AccessibilityDelegateCompat() {
        override fun onInitializeAccessibilityNodeInfo(host: View, info: AccessibilityNodeInfoCompat) {
            super.onInitializeAccessibilityNodeInfo(host, info)
            info.className = name
            if (selected != null) info.isSelected = selected
            if (checked != null) { info.isCheckable = true; info.isChecked = checked }
            if (tap != null) info.addAction(AccessibilityNodeInfoCompat.AccessibilityActionCompat(AccessibilityNodeInfoCompat.ACTION_CLICK, tap))
        }
    })
}

/** A swipe or a long press, offered by name to people who can't do it. */
internal fun <T : View> T.alsoCan(label: String, run: () -> Unit): T = apply { ViewCompat.addAccessibilityAction(this, label) { _, _ -> run(); true } }

/** How long a message stays: longer for people who told the phone they need more time. */
internal fun readingTime(context: Context, usual: Long, hasButton: Boolean = false): Long {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return usual
    val kinds = AccessibilityManager.FLAG_CONTENT_TEXT or if (hasButton) AccessibilityManager.FLAG_CONTENT_CONTROLS else 0
    return context.getSystemService(AccessibilityManager::class.java).getRecommendedTimeoutMillis(usual.toInt(), kinds).toLong()
}

/** Text inside a shape of a fixed size follows the phone's text size only up to [most]. */
internal fun <T : TextView> T.fits(most: Float): T = apply {
    val scale = resources.configuration.fontScale
    if (scale > most) setTextSize(TypedValue.COMPLEX_UNIT_PX, textSize * most / scale)
}
