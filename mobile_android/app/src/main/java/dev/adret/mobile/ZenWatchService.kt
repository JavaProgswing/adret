package dev.adret.mobile

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.provider.Settings
import android.view.Gravity
import android.view.HapticFeedbackConstants
import android.view.View
import android.view.WindowManager
import android.widget.LinearLayout
import android.widget.TextView
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

// Persistent mobile focus guard. Runs as a foreground service the whole time
// the blocker is enabled (there is no push channel in this self-hosted setup,
// so the phone has to poll). Every poll tick it asks the sync API for the
// desktop's focus state; when a block is live it watches the foreground app
// every CHECK_MS and bounces / nudges distraction apps at the matching
// intensity. When idle it just keeps polling, so the NEXT desktop Zen is
// caught within ~30s instead of waiting for the app to be opened.
class ZenWatchService : Service() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private val handler = Handler(Looper.getMainLooper())
    private lateinit var store: AdretStore
    private lateinit var limits: PhoneLimits

    private var focusActive = false
        set(on) { field = on; focusing = on }
    private var endsAt: Long = 0
    private var startsAt: Long = 0
    private var title: String = "Focus"
    private var intensity: String = "strict"
    private var lastNudgeAt = 0L
    private var lastNudgePkg = ""
    // Apps the user answered about during this block, and until when they are left alone.
    private val excused = HashMap<String, Long>()
    private var strayPkg = ""
    private var straySince = 0L

    private data class Enforcement(
        val bounce: Boolean,
        val bounceEveryCheck: Boolean,
        val cooldownMs: Long,
        val loud: Boolean,
    )
    private fun enforcementFor(i: String): Enforcement = when (i) {
        "notify" -> Enforcement(false, false, 5 * 60_000L, false)
        "relaxed" -> Enforcement(false, false, 90_000L, true)
        "strict" -> Enforcement(true, false, 30_000L, true)
        "locked" -> Enforcement(true, true, 15_000L, true)
        else -> Enforcement(true, false, 30_000L, true)
    }

    private val watcher = object : Runnable {
        override fun run() {
            if (focusActive || (limits.enabled && isScreenOn())) checkForeground()
            // Snappy teardown: while the block card is up, re-check quickly so it
            // disappears the moment the user leaves for an allowed app / home.
            handler.postDelayed(this, if (blockOverlay != null) OVERLAY_CHECK_MS else if (inBrowser) BROWSER_CHECK_MS else CHECK_MS)
        }
    }
    private val poller = object : Runnable {
        override fun run() {
            refreshFocus()
            // Adaptive: poll fast while a block is live (catch extends / early
            // stop within seconds), relaxed while idle (just waiting for the
            // next desktop block to start). Saves battery vs a flat fast poll.
            handler.postDelayed(this, if (focusActive) POLL_ACTIVE_MS else POLL_IDLE_MS)
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        store = AdretStore(this)
        limits = PhoneLimits(this)
        WellbeingReader.categoryOverrides = store.categoryOverrides // honour user overrides
        // The phone may have closed the app in the middle of a block and taken its clock along.
        FocusDesk.restore(this)
        // Another window in a browser: look now, not at the next round.
        look = { if (focusActive || limits.enabled) { handler.removeCallbacks(watcher); handler.postDelayed(watcher, 400) } }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        // Guard is off when the user disabled the blocker or unpaired.
        if (!needed(this)) {
            // startForegroundService() must be answered even when stopping.
            startInForeground()
            stopSelf()
            return START_NOT_STICKY
        }
        startInForeground()
        if (intent?.action == ACTION_EXCUSE) {
            val pkg = intent.getStringExtra("pkg").orEmpty()
            val minutes = intent.getIntExtra("minutes", 0)
            excused[pkg] = if (minutes > 0) System.currentTimeMillis() + minutes * 60_000L else Long.MAX_VALUE
            clearNudge()
        }
        handler.removeCallbacks(watcher); handler.post(watcher)
        handler.removeCallbacks(poller); handler.post(poller) // poll immediately
        // STICKY: a focus guard the user opted into should come back if the OS
        // kills it.
        return START_STICKY
    }

    override fun onDestroy() {
        look = null
        handler.removeCallbacksAndMessages(null)
        hideBlockOverlay()
        scope.cancel()
        super.onDestroy()
    }

    private fun ensureChannels(manager: NotificationManager) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        manager.createNotificationChannel(
            // MIN so the always-on guard notification collapses to the bottom of
            // the shade with no status-bar icon while idle — it must stay a
            // foreground service to poll, but shouldn't nag. Alerting during a
            // block rides the separate NUDGE/REMIND channels below.
            NotificationChannel(CHANNEL_ID, "Focus and limits status", NotificationManager.IMPORTANCE_MIN).apply {
                description = "Silent. Needed while app limits are watched"
                setShowBadge(false)
            },
        )
        manager.createNotificationChannel(
            NotificationChannel(NUDGE_CHANNEL_ID, "Focus check-ins and blocked apps", NotificationManager.IMPORTANCE_HIGH),
        )
        manager.createNotificationChannel(
            NotificationChannel(REMIND_CHANNEL_ID, "Focus reminders", NotificationManager.IMPORTANCE_DEFAULT),
        )
    }

    private fun startInForeground() {
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        ensureChannels(manager)
        val notification = guardNotification()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(FG_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        } else {
            startForeground(FG_ID, notification)
        }
    }

    // The ongoing notification reflects whether a block is live right now.
    private fun guardNotification(): Notification {
        return if (focusActive) {
            // The block itself has its own notification, with the clock and the buttons.
            baseBuilder(CHANNEL_ID)
                .setContentTitle("Focus guard on")
                .setContentText(if (enforcementFor(intensity).bounce) "Distracting apps are blocked." else "You get a nudge if you drift.")
                .setOngoing(true)
                .build()
        } else {
            baseBuilder(CHANNEL_ID)
                .setContentTitle(if (limits.enabled) "Daily limits on" else "Focus guard on")
                .setContentText(if (limits.enabled) "Games, feeds, videos and movies stop at their limit." else "Starts when you focus on the desktop.")
                .setOngoing(true)
                .build()
        }
    }

    private fun updateNotification() {
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        manager.notify(FG_ID, guardNotification())
    }

    private fun checkForeground() {
        if (focusActive && endsAt > 0 && System.currentTimeMillis() > endsAt) {
            // Block elapsed locally; stay running (idle) and let the next poll
            // confirm — but stop enforcing now.
            focusActive = false
            hideBlockOverlay()
            updateNotification()
            return
        }
        if (!WellbeingReader.hasUsageAccess(this)) return
        // Wide window so an app the user is ALREADY sitting on (its last
        // foreground event may be many minutes old) is still detected, not
        // just freshly-opened apps.
        val pkg = WellbeingReader.currentForegroundPackage(this, FG_WINDOW_MS)
        // Not on a distraction app (or back in Adret) → tear the overlay down.
        inBrowser = pkg != null && Sites.isBrowser(pkg)
        val site = if (inBrowser) BrowserWatch.site(pkg!!) else null
        val group = if (site != null) site.group else pkg?.let { limits.groupOf(it) }
        countSite(site)
        if (pkg == null || pkg == packageName || (site == null && group == null && WellbeingReader.categoryFor(pkg) != "distraction")) {
            hideBlockOverlay()
            strayPkg = ""
            clearNudge()
            return
        }

        val now = System.currentTimeMillis()
        // One site in a browser is in the way, not the browser and the other pages in it.
        val place = if (site != null) "$pkg|${site.name}" else pkg
        val leave: () -> Unit = if (site != null) ({ leaveSite(pkg) }) else ({ goHomeFromOverlay() })
        val appLabel = site?.name ?: try {
            packageManager.getApplicationLabel(packageManager.getApplicationInfo(pkg, 0)).toString()
        } catch (_: Exception) { pkg.substringAfterLast('.') }
        // Outside a focus block only the daily limits apply.
        if (group != null && limits.enabled && checkLimit(group, appLabel, now, leave)) return
        if (!focusActive) { hideBlockOverlay(); return }

        val enf = enforcementFor(intensity)

        if (enf.bounce) {
            if (!enf.bounceEveryCheck && (excused[place] ?: 0L) > now) { hideBlockOverlay(); return }
            // The reliable enforcement: a full-screen overlay covering the
            // distraction app. startActivity(HOME) is silently denied from a
            // background service on aggressive OEMs (ColorOS/MIUI etc.) — the
            // overlay always renders because SYSTEM_ALERT_WINDOW is granted.
            if (Settings.canDrawOverlays(this)) {
                showBlockOverlay(appLabel, locked = enf.bounceEveryCheck, leave = leave, way = if (enf.bounceEveryCheck) null else WayOut(
                    "Open it for 5 minutes", Puzzle.needed(0),
                ) { excused[place] = System.currentTimeMillis() + 5 * 60_000L; hideBlockOverlay() })
                return // overlay IS the nudge; no need for a notification too
            }
            // Best-effort legacy bounce when overlay isn't granted (works on
            // lenient OEMs); falls through to the notification below.
            try {
                startActivity(Intent(Intent.ACTION_MAIN).apply {
                    addCategory(Intent.CATEGORY_HOME)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                })
            } catch (_: Throwable) { /* fall through to nudge */ }
        }

        if (!enf.bounce) {
            if ((excused[place] ?: 0L) > now) return
            // A quick look at something is fine. Ask once it has gone on for a bit.
            if (strayPkg != place) { strayPkg = place; straySince = now }
            if (now - straySince < if (enf.loud) 10_000L else 40_000L) return
        }
        val onCooldown = place == lastNudgePkg && now - lastNudgeAt < enf.cooldownMs
        if (onCooldown) return
        lastNudgePkg = place; lastNudgeAt = now
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        // It has to alert again, even when the last one is still in the shade.
        manager.cancel(NUDGE_ID)
        manager.notify(NUDGE_ID, Alerts.dress(this, baseBuilder(NUDGE_CHANNEL_ID), R.drawable.ic_kind_timer, 214f)
            .setContentTitle("Still on $title?")
            .setContentText("You are in $appLabel. " + if (endsAt > now) "${((endsAt - now) / 60_000L).coerceAtLeast(1)} min left in this block." else "This block is still running.")
            .setCategory(Notification.CATEGORY_REMINDER)
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .apply {
                // Home is opened by the notification itself: a service may not start screens.
                addAction(answer("Back to it", PendingIntent.getActivity(this@ZenWatchService, 7406,
                    Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)))
                if (!enf.bounce) {
                    addAction(answer("5 more min", excuse(place, 5, 7407)))
                    addAction(answer("It’s for this", excuse(place, 0, 7408)))
                }
            }
            .setAutoCancel(true)
            .build())
        nudgeShown = true
    }

    private var nudgeShown = false
    private fun clearNudge() {
        if (!nudgeShown) return
        nudgeShown = false
        (getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).cancel(NUDGE_ID)
    }

    private fun answer(label: String, tap: PendingIntent) =
        Notification.Action.Builder(android.graphics.drawable.Icon.createWithResource(this, R.drawable.ic_stat_adret), label, tap).build()

    private fun excuse(pkg: String, minutes: Int, code: Int): PendingIntent = PendingIntent.getService(this, code,
        Intent(this, ZenWatchService::class.java).setAction(ACTION_EXCUSE).putExtra("pkg", pkg).putExtra("minutes", minutes),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)

    // ── daily limits ─────────────────────────────────────────────────────────
    private var usageAt = 0L
    private var usage: Map<String, Double> = emptyMap()
    private var usageGroup = ""
    private val warnedFor = HashSet<String>()

    // Returns true when the limit is reached and the screen is covered.
    private fun checkLimit(group: String, appLabel: String, now: Long, leave: () -> Unit): Boolean {
        val allowance = limits.allowance(group)
        if (allowance == PhoneLimits.NONE) return false
        // Reading the day's events is the expensive part, so once a minute and
        // time on the clock in between.
        if (group != usageGroup || now - usageAt > 60_000L) {
            usage = limits.usedMinutes(); usageAt = now; usageGroup = group
        }
        val used = (usage[group] ?: 0.0) + (now - usageAt) / 60_000.0
        val name = PhoneLimits.GROUPS.first { it.key == group }.label
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (used < allowance) {
            val key = "${java.time.LocalDate.now()}|$group|$allowance"
            if (allowance > 5 && allowance - used <= 5 && warnedFor.add(key)) {
                manager.notify(NUDGE_ID + 2, Alerts.dress(this, baseBuilder(REMIND_CHANNEL_ID), R.drawable.ic_kind_shield, 152f)
                    .setContentTitle("$name: ${kotlin.math.ceil(allowance - used).toInt()} min left today")
                    .setContentText("Finish what you are on.")
                    .setAutoCancel(true).build())
            }
            return false
        }
        if (Settings.canDrawOverlays(this)) {
            val left = limits.extrasLeft(group)
            showBlockOverlay(appLabel, locked = false, leave = leave,
                spent = if (allowance == 0) "Blocked on this phone" else "${PhoneLimits.time(used.toInt())} used, limit ${PhoneLimits.time(allowance)}",
                way = if (left == 0) null else WayOut("${PhoneLimits.EXTRA_MINUTES} more minutes ($left left)", Puzzle.needed(PhoneLimits.EXTRA_MAX - left)) {
                    if (limits.extend(group)) hideBlockOverlay()
                })
        } else if (warnedFor.add("${java.time.LocalDate.now()}|$group|over|$allowance|${now / 300_000L}")) {
            manager.notify(NUDGE_ID + 2, Alerts.dress(this, baseBuilder(NUDGE_CHANNEL_ID), R.drawable.ic_kind_shield, 152f)
                .setContentTitle("$name: limit reached")
                .setContentText("Allow display over other apps so $appLabel can be stopped.")
                .setContentIntent(PendingIntent.getActivity(this, 7405,
                    Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, android.net.Uri.parse("package:$packageName"))
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))
                .setAutoCancel(true).build())
        }
        return true
    }

    /** How to get past the screen: what it gives, how many puzzles it costs, and what happens then. */
    private class WayOut(val label: String, val puzzles: Int, val open: () -> Unit)

    private fun isScreenOn() = (getSystemService(Context.POWER_SERVICE) as android.os.PowerManager).isInteractive

    // ── full-screen block overlay ────────────────────────────────────────────
    // Drawn over the distraction app via TYPE_APPLICATION_OVERLAY. Unlike a
    // background activity start, this is permitted from the background once
    // SYSTEM_ALERT_WINDOW is granted — so it actually works on locked-down
    // OEMs. Rebuilt only when the blocked app changes (avoids flicker). The
    // screen covers the app fully; its button is the way home.
    private var blockOverlay: View? = null
    private var overlayForApp: String = ""

    private fun showBlockOverlay(appLabel: String, locked: Boolean, leave: () -> Unit, spent: String? = null, way: WayOut? = null) {
        val key = appLabel + if (spent != null) "|limit" else ""
        if (blockOverlay != null && overlayForApp == key) return // already up for this app
        hideBlockOverlay()
        val wm = getSystemService(Context.WINDOW_SERVICE) as WindowManager
        fun text(value: String, sp: Float, color: Int, bold: Boolean = false): TextView =
            TextView(this).apply {
                this.text = value
                setTextColor(color)
                textSize = sp
                gravity = Gravity.CENTER
                if (bold) typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
                setLineSpacing(dp(2).toFloat(), 1f)
            }
        val soft = Color.parseColor("#D3DBEA")
        val now = System.currentTimeMillis()
        // Up the mountain: this block, or today's points when a daily limit is spent.
        val share = if (spent == null) (now - startsAt).toFloat() / (endsAt - startsAt).coerceAtLeast(1) else pointsShare()
        val (line, by) = Quotes.next(this)

        val panel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.BOTTOM
            setPadding(dp(26), dp(40), dp(26), dp(36))
        }
        fun say(view: TextView, top: Int) = panel.addView(view.apply { gravity = Gravity.START; setPadding(0, dp(top), 0, 0) })
        say(text(if (spent != null) "$appLabel · $spent" else if (locked) "$appLabel opens when this block ends" else "$appLabel is not part of this block", 14f, soft), 0)
        val quote = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            addView(text(line, if (line.length > 70) 24f else 28f, Color.WHITE, true).apply { gravity = Gravity.START; setPadding(0, dp(8), 0, 0) })
            addView(text(by, 14f, soft).apply { gravity = Gravity.START; setPadding(0, dp(8), 0, 0) })
        }
        panel.addView(quote)
        if (spent == null) {
            val left = ((endsAt - now) / 60_000L).coerceAtLeast(0) + 1
            say(text(if (endsAt > now) "$title · $left min to the top" else title, 15f, Color.WHITE, true), 18)
        }
        panel.addView(LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            way?.let { drawWayOut(this, it, quote, ::text) }
        }, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT))
        panel.addView(text("Leave $appLabel", 15f, Color.parseColor("#101A38"), true).apply {
            minHeight = dp(50)
            background = GradientDrawable().apply { cornerRadius = dp(14).toFloat(); setColor(Color.WHITE) }
            setOnClickListener {
                it.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY)
                isEnabled = false
                leave()
            }
            role()
        }, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(10) })

        val full = android.widget.FrameLayout.LayoutParams.MATCH_PARENT
        val root = android.widget.FrameLayout(this).apply {
            isClickable = true
            alpha = 0f
            val view = SummitView(context, share.coerceIn(0f, 1f))
            addView(view, full, full)
            panel.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ -> view.wordsTop = panel.getChildAt(0).top }
            // Large text scrolls instead of being cut off.
            addView(android.widget.ScrollView(context).apply {
                isFillViewport = true
                isVerticalScrollBarEnabled = false
                addView(panel, full, full)
            }, full, full)
        }

        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED,
            PixelFormat.TRANSLUCENT,
        )
        params.title = "$appLabel is blocked"

        runCatching {
            wm.addView(root, params)
            blockOverlay = root
            overlayForApp = key
            // Count once per entry to a distraction app (this path only runs when
            // the overlay wasn't already up for it), not every re-check.
            store.bumpBlockedToday(java.time.LocalDate.now().toString())
            // Buzz so the user feels the block land, then a soft scale/fade-in.
            root.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS)
            root.animate().alpha(1f).setDuration(220).start()
            for (i in 0 until panel.childCount) panel.getChildAt(i).apply {
                alpha = 0f; translationY = dp(18).toFloat()
                animate().alpha(1f).translationY(0f).setStartDelay(120L + 70 * i).setDuration(360).start()
            }
        }.onFailure { android.util.Log.w("AdretBlock", "Could not cover $appLabel", it) }
    }

    // The way past: one button, then a few short puzzles in its place.
    private fun drawWayOut(box: LinearLayout, way: WayOut, quote: View, text: (String, Float, Int, Boolean) -> TextView) {
        val ink = Color.parseColor("#EEF1F5")
        val wide = LinearLayout.LayoutParams.MATCH_PARENT
        val tall = LinearLayout.LayoutParams.WRAP_CONTENT
        fun choice(label: String, size: Float, run: (View) -> Unit) = text(label, size, ink, true).apply {
            minHeight = dp(48)
            setPadding(dp(8), dp(10), dp(8), dp(10))
            background = GradientDrawable().apply { cornerRadius = dp(14).toFloat(); setColor(Color.parseColor("#6B0A1230")); setStroke(dp(1), Color.parseColor("#7A8FB0E0")) }
            setOnClickListener { it.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY); run(it) }
            role()
        }
        var right = 0
        fun ask(note: String?) {
            val puzzle = Puzzle.next()
            box.removeAllViews()
            quote.visibility = View.GONE
            box.addView(text(note ?: "Puzzle ${right + 1} of ${way.puzzles}", 13f, Color.parseColor(if (note == null) "#B4BECA" else "#EDB4AE"), false).apply {
                gravity = Gravity.START; setPadding(0, dp(18), 0, 0)
                accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
            })
            box.addView(text(puzzle.ask, 21f, ink, true).apply { gravity = Gravity.START; setPadding(0, dp(4), 0, dp(4)) })
            val answers = ArrayList<View>()
            puzzle.choices.chunked(2).forEach { pair ->
                box.addView(LinearLayout(this).apply {
                    pair.forEachIndexed { i, c ->
                        addView(choice(c, 17f) {
                            if (c == puzzle.answer) { right++; if (right >= way.puzzles) way.open() else ask(null) }
                            else { right = 0; ask("Not quite. Here is a new one.") }
                        }.also { answers += it }, LinearLayout.LayoutParams(0, tall, 1f).apply { if (i > 0) marginStart = dp(8) })
                    }
                }, LinearLayout.LayoutParams(wide, tall).apply { topMargin = dp(8) })
            }
            // Guessing should be slower than solving.
            if (note != null) {
                answers.forEach { it.isEnabled = false; it.alpha = .4f }
                handler.postDelayed({ answers.forEach { it.isEnabled = true; it.alpha = 1f } }, 4_000)
            }
        }
        box.addView(choice(way.label, 15f) { if (limits.puzzle) ask(null) else way.open() }, LinearLayout.LayoutParams(wide, tall).apply { topMargin = dp(18) })
    }

    /** Today's points against the goal, as last heard from the PC. */
    private fun pointsShare(): Float = runCatching {
        val json = org.json.JSONObject(getSharedPreferences("adret_progress", Context.MODE_PRIVATE).getString("json", null) ?: return 0f)
        val today = json.getJSONObject("today")
        if (today.optString("date") == java.time.LocalDate.now().toString()) today.optInt("total").toFloat() / json.optInt("goal", 80).coerceAtLeast(1) else 0f
    }.getOrDefault(0f)

    // Back, page by page, until the site is gone. The browser and its other tabs stay.
    private fun leaveSite(pkg: String, tries: Int = 8) {
        if (!BrowserWatch.back()) { goHomeFromOverlay(); return }
        handler.postDelayed({
            if (BrowserWatch.front() != pkg || BrowserWatch.site(pkg) == null) hideBlockOverlay()
            else if (tries > 1) leaveSite(pkg, tries - 1)
            else goHomeFromOverlay()
        }, 450)
    }

    private var inBrowser = false
    private var siteGroup: String? = null
    private var siteAt = 0L
    // Android counts this as time in the browser, so the limits count it themselves.
    private fun countSite(site: Site?) {
        val now = System.currentTimeMillis()
        val group = site?.group?.takeIf { blockOverlay == null && isScreenOn() }
        if (group != null && group == siteGroup && now - siteAt in 1..30_000L) limits.addWeb(group, (now - siteAt) / 60_000.0)
        siteGroup = group; siteAt = now
    }

    private fun goHomeFromOverlay() {
        hideBlockOverlay()
        try {
            startActivity(Intent(Intent.ACTION_MAIN).apply {
                addCategory(Intent.CATEGORY_HOME)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            })
        } catch (_: Throwable) {}
    }

    private fun hideBlockOverlay() {
        val v = blockOverlay ?: return
        blockOverlay = null
        overlayForApp = ""
        runCatching { (getSystemService(Context.WINDOW_SERVICE) as WindowManager).removeView(v) }
    }

    private fun dp(v: Int): Int = (v * resources.displayMetrics.density).toInt()


    /** A block to keep an eye on. */
    private data class Watched(val title: String, val mode: String, val startsAt: Long, val endsAt: Long)
    private var onPc: Watched? = null

    private fun refreshFocus() {
        // A block timed here needs no connection to be guarded.
        val own = FocusDesk.live(this)
        // The end alarm was lost with the app, so the block is closed here.
        if (own != null && System.currentTimeMillis() - own.endsAt > 3_000) { FocusDesk.restore(this); return }
        val here = own?.takeIf { !it.isBreak }?.let { Watched(it.title, if (it.guarded) it.mode else "relaxed", it.startedAt, it.endsAt) }
        if (!mirrorsDesktop(this, store)) { onPc = null; watch(here); return }
        if (onPc == null) FocusLock.onPc(this).takeIf { it > 0 }?.let { onPc = Watched("Focus", "locked", System.currentTimeMillis(), it) }
        watch(stricter(here, onPc))
        scope.launch {
            val state = try {
                AdretApiClient.forStore(applicationContext, store).focus()
            } catch (_: Throwable) { return@launch } // offline: keep last known state
            showPc(state)
            if (limits.follow(state.limitsAt)) { hideBlockOverlay(); updateNotification() }
            // A phone block is over once this phone has none, even when the server has not heard yet.
            onPc = if (state.active && state.mode != "phone") Watched(
                state.title ?: "Focus",
                // A plain focus timer enforces as "notify" (gentle), protected blocks as themselves.
                state.effectiveIntensity, onPc?.startsAt ?: System.currentTimeMillis(),
                state.endsAt?.let { iso ->
                    runCatching { java.time.Instant.parse(iso).toEpochMilli() }
                        .getOrElse { runCatching { java.time.OffsetDateTime.parse(iso).toInstant().toEpochMilli() }.getOrDefault(0L) }
                } ?: 0L,
            ) else null
            FocusLock.fromPc(this@ZenWatchService, onPc?.takeIf { it.mode == "locked" }?.endsAt ?: 0L)
            watch(stricter(here, onPc))
        }
    }

    // A gentle timer here does not soften a protected block on the PC, nor the other way round.
    private fun stricter(a: Watched?, b: Watched?): Watched? {
        val order = listOf("notify", "relaxed", "strict", "locked")
        return listOfNotNull(a, b).maxByOrNull { order.indexOf(it.mode) }
    }

    private fun watch(block: Watched?) {
        val wasActive = focusActive
        if (block == null) {
            if (wasActive) { focusActive = false; hideBlockOverlay(); clearNudge(); updateNotification() }
            return
        }
        val changed = !wasActive || block.mode != intensity || block.title != title
        focusActive = true
        title = block.title; intensity = block.mode; startsAt = block.startsAt; endsAt = block.endsAt
        // A fresh block just started: act on it now instead of at the next look.
        if (!wasActive) { excused.clear(); strayPkg = ""; warnIfToothless(); checkForeground() }
        if (changed) updateNotification()
    }

    // When a bounce-level block (strict/locked) starts but overlay permission
    // is missing OR usage access is off, the guard can only nudge — which
    // reads as "the blocker doesn't work". Tell the user exactly what to grant,
    // with a tap target. Once per block start.
    private fun warnIfToothless() {
        val enf = enforcementFor(intensity)
        val noOverlay = enf.bounce && !Settings.canDrawOverlays(this)
        val noUsage = !WellbeingReader.hasUsageAccess(this)
        if (!noOverlay && !noUsage) return
        val (msg, intent) = when {
            noUsage -> "Grant usage access to see which app is on screen." to
                Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS)
            else -> "Allow display over other apps to send distractions home." to
                Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, android.net.Uri.parse("package:$packageName"))
        }
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        val pi = PendingIntent.getActivity(
            this, 7404, intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        manager.notify(NUDGE_ID + 1, baseBuilder(NUDGE_CHANNEL_ID)
            .setContentTitle("One permission is missing")
            .setContentText(msg)
            .setContentIntent(pi)
            .setAutoCancel(true)
            .build())
    }

    // The PC's block, with buttons when the PC can hear them.
    private var pcShown = true // one may be left from before a restart
    private suspend fun showPc(state: FocusState) {
        val running = state.active && state.mode != "phone"
        if (!running && !pcShown) return
        val linked = LanLink(this).joined
        val pc = if (linked) runCatching { FocusDesk.pc(this, FocusDesk.STATE) }.getOrNull() else null
        val block = if (pc != null) pc.block else state.endsAt?.takeIf { running }?.let { iso ->
            runCatching { java.time.Instant.parse(iso).toEpochMilli() }.getOrNull()?.let {
                LiveBlock(true, false, state.title ?: "Focus", 0, it, 0, state.effectiveIntensity, state.effectiveIntensity == "locked", false, inReach = false)
            }
        }
        if (FocusDesk.live(this) != null) return
        if (block != null) { FocusDesk.show(this, block); pcShown = true } else { FocusDesk.hide(this); pcShown = false }
    }

    private fun baseBuilder(channel: String): Notification.Builder {
        val open = PendingIntent.getActivity(
            this, 7401, MainActivity.opened(this),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val b = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, channel)
        } else {
            @Suppress("DEPRECATION") Notification.Builder(this)
        }
        return b
            .setSmallIcon(R.drawable.ic_stat_adret)
            .setColor(Alerts.BLUE)
            .setOnlyAlertOnce(true)
            .setContentIntent(open)
    }

    private fun hhmm(ms: Long): String {
        val c = java.util.Calendar.getInstance().apply { timeInMillis = ms }
        return String.format("%02d:%02d", c.get(java.util.Calendar.HOUR_OF_DAY), c.get(java.util.Calendar.MINUTE))
    }

    companion object {
        /** A block runs, here or on the PC. */
        @Volatile internal var focusing = false
            private set
        /** Asks the running guard to look at the screen now. */
        @Volatile internal var look: (() -> Unit)? = null
        // v2: recreated at IMPORTANCE_MIN. A channel's importance can't be
        // lowered after creation, so the quieter guard needs a fresh id.
        private const val ACTION_EXCUSE = "dev.adret.EXCUSE"
        private const val CHANNEL_ID = "adret_zen_watch_v2"
        private const val NUDGE_CHANNEL_ID = "adret_zen_nudge"
        private const val REMIND_CHANNEL_ID = "adret_focus_remind"
        private const val FG_ID = 7402
        private const val NUDGE_ID = 7403
        private const val BROWSER_CHECK_MS = 2_500L  // one tap away from another site
        private const val CHECK_MS = 5_000L          // foreground-app scan while active
        private const val OVERLAY_CHECK_MS = 700L    // fast re-check while the card is up
        private const val POLL_ACTIVE_MS = 10_000L   // /focus poll while a block is live
        private const val POLL_IDLE_MS = 25_000L     // /focus poll while waiting for one
        private const val FG_WINDOW_MS = 10 * 60_000L // detect already-open apps
        // Start (or keep alive) the persistent guard. No-op-ish if already
        // running — onStartCommand just re-validates. Call whenever the blocker
        // is enabled: app open, toggle, boot, periodic worker.
        fun start(context: Context) {
            val intent = Intent(context, ZenWatchService::class.java)
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    context.startForegroundService(intent)
                } else {
                    context.startService(intent)
                }
            } catch (_: Throwable) {
                // Android 12+ can block starting a foreground service from the
                // background. The most reliable starts are app-open / boot /
                // overlay-granted; a blocked attempt just retries next tick.
            }
        }

        private fun mirrorsDesktop(context: Context, store: AdretStore) = store.blockerEnabled && (!store.token.isNullOrBlank() || LanLink(context).linked)

        private fun needed(context: Context): Boolean =
            mirrorsDesktop(context, AdretStore(context)) || (WellbeingReader.hasUsageAccess(context) && (PhoneLimits(context).enabled || PhoneFocus(context).running != null))

        // Start or stop the guard to match the current settings.
        fun ensure(context: Context) {
            if (needed(context)) start(context)
            else context.stopService(Intent(context, ZenWatchService::class.java))
        }
    }
}
