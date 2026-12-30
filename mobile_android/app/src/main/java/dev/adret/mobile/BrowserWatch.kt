package dev.adret.mobile

import android.accessibilityservice.AccessibilityService
import android.content.ComponentName
import android.content.Context
import android.provider.Settings
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo

/**
 * Tells which site a browser shows, so a blocked site is blocked there too and not only as an app. It reads the address
 * field, only when ZenWatchService asks during a block or while daily limits are on. Never the page, and nothing is kept.
 */
class BrowserWatch : AccessibilityService() {
    override fun onServiceConnected() { here = this }
    override fun onAccessibilityEvent(event: AccessibilityEvent?) { ZenWatchService.look?.invoke() }
    override fun onInterrupt() {}
    override fun onUnbind(intent: android.content.Intent?): Boolean { here = null; return super.onUnbind(intent) }
    override fun onDestroy() { here = null; super.onDestroy() }

    private var seen: Site? = null
    private var seenIn = ""
    private var seenAt = 0L

    private fun read(pkg: String): Site? {
        val root = rootInActiveWindow?.takeIf { it.packageName == pkg } ?: return kept(pkg, LONG_MS)
        val known = root.findAccessibilityNodeInfosByViewId("$pkg:id/${Sites.BARS[pkg]}")?.firstOrNull()
        val text = if (known != null) known.text.takeUnless { known.isFocused } else find(root) ?: return kept(pkg, SHORT_MS)
        seen = Sites.host(text)?.let { Sites.of(it) }
        seenIn = pkg; seenAt = System.currentTimeMillis()
        return seen
    }
    // Scrolling down hides the address, so the last one counts a little longer.
    private fun kept(pkg: String, ms: Long) = seen?.takeIf { seenIn == pkg && System.currentTimeMillis() - seenAt < ms }

    // A browser whose field has another name: the first address outside the page itself.
    private fun find(root: AccessibilityNodeInfo): CharSequence? {
        val next = ArrayDeque(listOf(root))
        var left = 200
        while (next.isNotEmpty() && left-- > 0) {
            val n = next.removeFirst()
            if (n.className?.let { it.contains("WebView") || it.contains("GeckoView") } == true) continue
            if (!n.isFocused) listOf(n.text, n.contentDescription).firstOrNull { Sites.host(it) != null }?.let { return it }
            for (i in 0 until n.childCount) n.getChild(i)?.let(next::add)
        }
        return null
    }

    companion object {
        private const val LONG_MS = 10 * 60_000L
        private const val SHORT_MS = 20_000L
        @Volatile private var here: BrowserWatch? = null

        /** The distracting site that is open in this browser, or null. */
        fun site(pkg: String): Site? = runCatching { here?.read(pkg) }.getOrNull()?.takeUnless { it.allowed() }
        /** One step back in the browser. */
        fun back(): Boolean = here?.performGlobalAction(GLOBAL_ACTION_BACK) == true
        fun front(): String? = runCatching { here?.rootInActiveWindow?.packageName?.toString() }.getOrNull()

        fun on(context: Context): Boolean {
            val me = ComponentName(context, BrowserWatch::class.java)
            return Settings.Secure.getString(context.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES).orEmpty()
                .split(':').any { ComponentName.unflattenFromString(it) == me }
        }
    }
}
