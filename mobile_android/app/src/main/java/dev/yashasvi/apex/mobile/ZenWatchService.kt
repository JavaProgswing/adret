package dev.yashasvi.apex.mobile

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
    private lateinit var store: ApexStore
    private lateinit var limits: PhoneLimits

    private var focusActive = false
    private var endsAt: Long = 0
    private var title: String = "Focus"
    private var intensity: String = "strict"
    private var lastNudgeAt = 0L
    private var lastNudgePkg = ""
    private val accentColor = Color.parseColor("#8FB8EF")

    private data class Enforcement(
        val bounce: Boolean,
        val bounceEveryCheck: Boolean,
        val cooldownMs: Long,
        val loud: Boolean,
        val label: String,
    )
    private fun enforcementFor(i: String): Enforcement = when (i) {
        "notify" -> Enforcement(false, false, 5 * 60_000L, false, "Focus timer")
        "relaxed" -> Enforcement(false, false, 90_000L, true, "Zen - relaxed")
        "strict" -> Enforcement(true, false, 30_000L, true, "Zen - strict")
        "locked" -> Enforcement(true, true, 15_000L, true, "Zen - locked")
        else -> Enforcement(true, false, 30_000L, true, "Zen")
    }

    private val watcher = object : Runnable {
        override fun run() {
            if (focusActive || (limits.enabled && isScreenOn())) checkForeground()
            // Snappy teardown: while the block card is up, re-check quickly so it
            // disappears the moment the user leaves for an allowed app / home.
            handler.postDelayed(this, if (blockOverlay != null) OVERLAY_CHECK_MS else CHECK_MS)
        }
    }
    private val poller = object : Runnable {
        override fun run() {
            if (mirrorsDesktop(store)) refreshFocus()
            // Adaptive: poll fast while a block is live (catch extends / early
            // stop within seconds), relaxed while idle (just waiting for the
            // next desktop block to start). Saves battery vs a flat fast poll.
            handler.postDelayed(this, if (focusActive) POLL_ACTIVE_MS else POLL_IDLE_MS)
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        store = ApexStore(this)
        limits = PhoneLimits(this)
        WellbeingReader.categoryOverrides = store.categoryOverrides // honour user overrides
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
        handler.removeCallbacks(watcher); handler.post(watcher)
        handler.removeCallbacks(poller); handler.post(poller) // poll immediately
        // STICKY: a focus guard the user opted into should come back if the OS
        // kills it.
        return START_STICKY
    }

    override fun onDestroy() {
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
                description = "Silent. Needed while Apex watches app limits"
                setShowBadge(false)
            },
        )
        manager.createNotificationChannel(
            NotificationChannel(NUDGE_CHANNEL_ID, "Blocked apps", NotificationManager.IMPORTANCE_HIGH),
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
            val enf = enforcementFor(intensity)
            val until = if (endsAt > 0) " until ${hhmm(endsAt)}" else ""
            val what = if (enf.bounce) "Distracting apps are blocked." else "Distracting apps send a reminder."
            // No Stop action — a focus block is ended from the Apex app or
            // desktop, not dismissed straight from the notification shade.
            baseBuilder(CHANNEL_ID)
                .setContentTitle(title)
                .setContentText("Focus$until. $what")
                .apply { if (endsAt > System.currentTimeMillis()) setWhen(endsAt).setShowWhen(true).setUsesChronometer(true).setChronometerCountDown(true) }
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
        // Not on a distraction app (or back in Apex) → tear the overlay down.
        val group = pkg?.let { limits.groupOf(it) }
        if (pkg == null || pkg == packageName || (group == null && WellbeingReader.categoryFor(pkg) != "distraction")) {
            hideBlockOverlay()
            return
        }

        val now = System.currentTimeMillis()
        val appLabel = try {
            packageManager.getApplicationLabel(packageManager.getApplicationInfo(pkg, 0)).toString()
        } catch (_: Exception) { pkg.substringAfterLast('.') }
        // Outside a focus block only the daily limits apply.
        if (group != null && limits.enabled && checkLimit(group, appLabel, now)) return
        if (!focusActive) { hideBlockOverlay(); return }

        val enf = enforcementFor(intensity)

        if (enf.bounce) {
            // The reliable enforcement: a full-screen overlay covering the
            // distraction app. startActivity(HOME) is silently denied from a
            // background service on aggressive OEMs (ColorOS/MIUI etc.) — the
            // overlay always renders because SYSTEM_ALERT_WINDOW is granted.
            if (Settings.canDrawOverlays(this)) {
                showBlockOverlay(appLabel, enf.label, locked = enf.bounceEveryCheck)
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

        val onCooldown = pkg == lastNudgePkg && now - lastNudgeAt < enf.cooldownMs
        if (onCooldown) return
        lastNudgePkg = pkg; lastNudgeAt = now
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val channel = if (enf.loud) NUDGE_CHANNEL_ID else REMIND_CHANNEL_ID
        val heading = "$appLabel can wait"
        manager.notify(NUDGE_ID, Alerts.dress(this, baseBuilder(channel), R.drawable.ic_kind_timer, 214f)
            .setContentTitle(heading)
            .setContentText("You are focusing on $title.")
            .setAutoCancel(true)
            .build())
    }

    // ── daily limits ─────────────────────────────────────────────────────────
    private var usageAt = 0L
    private var usage: Map<String, Double> = emptyMap()
    private var usageGroup = ""
    private val warnedFor = HashSet<String>()

    // Returns true when the limit is reached and the screen is covered.
    private fun checkLimit(group: String, appLabel: String, now: Long): Boolean {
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
            showBlockOverlay(appLabel, name, locked = false, limit = LimitCard(
                if (allowance == 0) "Blocked on this phone" else "${PhoneLimits.time(used.toInt())} used, limit ${PhoneLimits.time(allowance)}",
                left,
            ) { if (limits.extend(group)) hideBlockOverlay() })
        } else if (warnedFor.add("${java.time.LocalDate.now()}|$group|over|$allowance|${now / 300_000L}")) {
            manager.notify(NUDGE_ID + 2, Alerts.dress(this, baseBuilder(NUDGE_CHANNEL_ID), R.drawable.ic_kind_shield, 152f)
                .setContentTitle("$name: limit reached")
                .setContentText("Allow display over other apps so Apex can stop $appLabel.")
                .setContentIntent(PendingIntent.getActivity(this, 7405,
                    Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, android.net.Uri.parse("package:$packageName"))
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))
                .setAutoCancel(true).build())
        }
        return true
    }

    private class LimitCard(val detail: String, val extrasLeft: Int, val onExtend: () -> Unit)

    private fun isScreenOn() = (getSystemService(Context.POWER_SERVICE) as android.os.PowerManager).isInteractive

    // ── full-screen block overlay ────────────────────────────────────────────
    // Drawn over the distraction app via TYPE_APPLICATION_OVERLAY. Unlike a
    // background activity start, this is permitted from the background once
    // SYSTEM_ALERT_WINDOW is granted — so it actually works on locked-down
    // OEMs. Rebuilt only when the blocked app changes (avoids flicker). One
    // gesture surface: single tap → Home, double tap → end focus (unless
    // locked). The system blurs whatever is behind it.
    private var blockOverlay: View? = null
    private var overlayForApp: String = ""

    private fun showBlockOverlay(appLabel: String, modeLabel: String, locked: Boolean, limit: LimitCard? = null) {
        val key = appLabel + if (limit != null) "|limit" else ""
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

        // Tap anywhere (scrim or card) sends you Home. No "end" action here.
        val goHome = View.OnClickListener {
            it.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY)
            goHomeFromOverlay()
        }

        // Dim scrim. With cross-window blur the system also frosts the app
        // behind; the scrim alone carries it on older/limited devices.
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            // A spent limit hides the app fully, or a video could be watched through it.
            setBackgroundColor(Color.argb(if (limit != null) 250 else 120, 7, 8, 11))
            setPadding(dp(30), dp(30), dp(30), dp(30))
            isClickable = true
            setOnClickListener(goHome)
            alpha = 0f
        }

        // The card — left-aligned, calm, no gimmick emblem.
        val accentBar = View(this).apply {
            background = GradientDrawable().apply {
                setColor(accentColor); cornerRadius = dp(2).toFloat()
            }
            layoutParams = LinearLayout.LayoutParams(dp(32), dp(4))
        }
        val panel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.START
            setPadding(dp(26), dp(24), dp(26), dp(22))
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#161A20"))
                cornerRadius = dp(26).toFloat()
                setStroke(dp(1), Color.parseColor("#2A3038"))
            }
            isClickable = true
            setOnClickListener(goHome)
        }
        panel.addView(accentBar)
        panel.addView(text(modeLabel.uppercase(), 11f, accentColor, true).apply {
            gravity = Gravity.START; letterSpacing = 0.16f
            setPadding(0, dp(14), 0, 0)
        })
        panel.addView(text(appLabel, 22f, Color.parseColor("#F2F5F8"), true).apply {
            gravity = Gravity.START
            setPadding(0, dp(7), 0, 0)
        })
        val until = if (endsAt > 0) " · ends ${hhmm(endsAt)}" else ""
        panel.addView(text(
            if (limit != null) limit.detail else if (locked) "Locked focus$until" else "Back to \"$title\"$until",
            13f, Color.parseColor("#9AA6B4"),
        ).apply { gravity = Gravity.START; setPadding(0, dp(6), 0, 0) })
        panel.addView(text("Tap anywhere to go back", 11.5f, Color.parseColor("#5C6675")).apply {
            gravity = Gravity.START
            setPadding(0, dp(18), 0, 0)
        })
        if (limit != null && limit.extrasLeft > 0) {
            panel.addView(text("${PhoneLimits.EXTRA_MINUTES} more minutes (${limit.extrasLeft} left)", 14f, Color.parseColor("#D5DBE3"), true).apply {
                setPadding(dp(16), dp(13), dp(16), dp(13))
                background = GradientDrawable().apply { cornerRadius = dp(12).toFloat(); setStroke(dp(1), Color.parseColor("#3A424D")) }
                isClickable = true
                setOnClickListener { it.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY); limit.onExtend() }
            }, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(16) })
        }

        root.addView(panel, LinearLayout.LayoutParams(
            (resources.displayMetrics.widthPixels * 0.84f).toInt().coerceAtMost(dp(380)),
            LinearLayout.LayoutParams.WRAP_CONTENT,
        ))

        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED,
            PixelFormat.TRANSLUCENT,
        )
        applyBlurBehind(params)

        runCatching {
            wm.addView(root, params)
            blockOverlay = root
            overlayForApp = key
            // Count once per entry to a distraction app (this path only runs when
            // the overlay wasn't already up for it), not every re-check.
            store.bumpBlockedToday(java.time.LocalDate.now().toString())
            // Buzz so the user feels the block land, then a soft scale/fade-in.
            root.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS)
            panel.scaleX = 0.92f; panel.scaleY = 0.92f
            root.animate().alpha(1f).setDuration(160).start()
            panel.animate().scaleX(1f).scaleY(1f).setDuration(200).start()
        }
    }

    // Frost the distraction app behind the card (Android 12+). dimAmount is the
    // graceful fallback when the device has cross-window blur disabled.
    private fun applyBlurBehind(params: WindowManager.LayoutParams) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return
        params.flags = params.flags or WindowManager.LayoutParams.FLAG_DIM_BEHIND
        params.dimAmount = 0.5f
        val wm = getSystemService(WindowManager::class.java)
        if (wm?.isCrossWindowBlurEnabled == true) {
            params.flags = params.flags or WindowManager.LayoutParams.FLAG_BLUR_BEHIND
            params.blurBehindRadius = dp(24)
        }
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

    private fun refreshFocus() {
        scope.launch {
            val state = try {
                ApexApiClient.forStore(applicationContext, store).focus()
            } catch (_: Throwable) { return@launch } // offline: keep last known state

            val wasActive = focusActive
            if (state.active) {
                focusActive = true
                title = state.title ?: "Focus"
                // mode-derived: a plain focus timer (mode="timer") enforces as
                // "notify" (gentle), Zen modes as themselves. Fixes the bug
                // where every block behaved like strict.
                intensity = state.effectiveIntensity
                state.endsAt?.let { iso ->
                    val ms = runCatching { java.time.Instant.parse(iso).toEpochMilli() }
                        .getOrElse { runCatching { java.time.OffsetDateTime.parse(iso).toInstant().toEpochMilli() }.getOrDefault(0L) }
                    endsAt = if (ms > 0) ms else 0L
                } ?: run { endsAt = 0L }
                // A fresh block just started — enforce immediately rather than
                // waiting up to CHECK_MS.
                if (!wasActive) { updateNotification(); warnIfToothless(); checkForeground() }
                else updateNotification()
            } else if (wasActive) {
                focusActive = false
                hideBlockOverlay()
                updateNotification()
            }
        }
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
            noUsage -> "Grant usage access so Apex can see which app is on screen." to
                Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS)
            else -> "Allow display over other apps so Apex can send distractions home." to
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

    private fun baseBuilder(channel: String): Notification.Builder {
        val open = PendingIntent.getActivity(
            this, 7401, Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val b = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, channel)
        } else {
            @Suppress("DEPRECATION") Notification.Builder(this)
        }
        return b
            .setSmallIcon(R.drawable.ic_stat_apex)
            .setColor(Alerts.BLUE)
            .setOnlyAlertOnce(true)
            .setContentIntent(open)
    }

    private fun hhmm(ms: Long): String {
        val c = java.util.Calendar.getInstance().apply { timeInMillis = ms }
        return String.format("%02d:%02d", c.get(java.util.Calendar.HOUR_OF_DAY), c.get(java.util.Calendar.MINUTE))
    }

    companion object {
        // v2: recreated at IMPORTANCE_MIN. A channel's importance can't be
        // lowered after creation, so the quieter guard needs a fresh id.
        private const val CHANNEL_ID = "apex_zen_watch_v2"
        private const val NUDGE_CHANNEL_ID = "apex_zen_nudge"
        private const val REMIND_CHANNEL_ID = "apex_focus_remind"
        private const val FG_ID = 7402
        private const val NUDGE_ID = 7403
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

        private fun mirrorsDesktop(store: ApexStore) = store.blockerEnabled && !store.token.isNullOrBlank()

        private fun needed(context: Context): Boolean =
            mirrorsDesktop(ApexStore(context)) || (PhoneLimits(context).enabled && WellbeingReader.hasUsageAccess(context))

        // Start or stop the guard to match the current settings.
        fun ensure(context: Context) {
            if (needed(context)) start(context)
            else context.stopService(Intent(context, ZenWatchService::class.java))
        }
    }
}
