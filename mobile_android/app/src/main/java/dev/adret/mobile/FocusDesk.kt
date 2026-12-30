package dev.adret.mobile

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.graphics.drawable.Icon
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import android.widget.Toast
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.time.Instant

data class PausedBlock(val title: String, val minutes: Int)

/** A block or a break that is running, here or on the PC. */
data class LiveBlock(
    val onPc: Boolean, val isBreak: Boolean, val title: String,
    val startedAt: Long, val endsAt: Long, val minutes: Int,
    val mode: String = "timer", val locked: Boolean = false, val canBreak: Boolean = true,
    // False when only the server could be reached: then it can be stopped, not changed.
    val inReach: Boolean = true,
) {
    val guarded get() = mode == "relaxed" || mode == "strict" || mode == "locked"
    /** Ending it needs a second question. */
    val asks get() = locked || (onPc && guarded) || !inReach
    fun left(now: Long = System.currentTimeMillis()) = (endsAt - now).coerceAtLeast(0)
}

data class PcFocus(val block: LiveBlock?, val paused: PausedBlock?) {
    companion object {
        fun from(json: JSONObject): PcFocus {
            fun time(value: String) = runCatching { Instant.parse(value).toEpochMilli() }.getOrDefault(0L)
            return PcFocus(
                json.optJSONObject("running")?.let {
                    LiveBlock(
                        onPc = true, isBreak = it.optString("kind") == "break", title = it.optString("title", "Focus"),
                        startedAt = time(it.optString("started_at")), endsAt = time(it.optString("ends_at")), minutes = it.optInt("minutes", 25),
                        mode = it.optString("mode", "timer"), locked = it.optBoolean("locked"), canBreak = it.optBoolean("can_break"),
                    )
                },
                json.optJSONObject("paused")?.let { PausedBlock(it.optString("title", "Focus"), it.optInt("minutes", 25)) },
            )
        }
    }
}

/**
 * Everything that can be done to a focus block, in one place, so the app, the
 * notification and the quick settings tile all do the same thing.
 */
object FocusDesk {
    const val EXTEND = "extend"
    const val BREAK = "break"
    const val RESUME = "resume"
    const val STOP = "stop"
    const val STATE = "state"
    private const val TIME_UP = "time_up"
    private const val LIVE_ID = 7420
    private const val DONE_ID = 7421
    private const val LIVE_CHANNEL = "adret_focus_now"
    private const val DONE_CHANNEL = "adret_focus_done"

    /** The open screen, told when something changed from outside it. */
    @Volatile var changed: ((PcFocus?) -> Unit)? = null
    /** The open screen again: it ends a block itself, with its own message. */
    @Volatile var ending: (() -> Unit)? = null

    fun live(context: Context): LiveBlock? = PhoneFocus(context).running?.let {
        LiveBlock(false, it.isBreak, it.title, it.startedAt, it.endsAt, it.minutes,
            mode = if (it.isBreak || it.mode == "relaxed") "timer" else it.mode, locked = it.mode == "locked", canBreak = !it.isBreak && it.mode != "locked")
    }

    // ── on this phone ────────────────────────────────────────────────────────
    fun start(context: Context, title: String, minutes: Int) { PhoneFocus(context).start(title, minutes); follow(context) }

    fun act(context: Context, action: String, minutes: Int = 5): Int {
        val focus = PhoneFocus(context)
        var logged = 0
        when (action) {
            EXTEND -> focus.extend(minutes)
            BREAK -> focus.takeBreak(5)
            RESUME -> focus.resume()
            // A locked block ends by the clock, or by an emergency stop, which unlocks it first.
            STOP -> if (focus.running?.mode != "locked" || focus.running?.remainingMs() == 0L) { logged = focus.finish(focus.running?.remainingMs() == 0L); focus.forgetPaused() }
        }
        follow(context)
        return logged
    }

    /** Ends a locked block of this phone. False when today's emergency stops are used up. */
    fun emergencyStop(context: Context): Int? {
        if (!FocusLock.spendStop(context)) return null
        val focus = PhoneFocus(context)
        val logged = focus.finish(false)
        focus.forgetPaused()
        follow(context)
        return logged
    }

    /** Puts the notification and the end-of-block alarm in step with what runs. */
    fun follow(context: Context) {
        val block = live(context)
        val alarms = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val end = PendingIntent.getBroadcast(context, 7430, Intent(context, FocusReceiver::class.java).setAction(TIME_UP), FLAGS)
        if (block == null) { alarms.cancel(end); hide(context) }
        else {
            val open = open(context)
            // An alarm-clock alarm is the one kind every phone fires on the minute.
            runCatching { alarms.setAlarmClock(AlarmManager.AlarmClockInfo(block.endsAt, open), end) }
                .onFailure { alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, block.endsAt, end) }
            notices(context).cancel(DONE_ID)
            show(context, block)
        }
        FocusTile.refresh(context)
        // The guard watches this block too, with or without a connection.
        ZenWatchService.ensure(context)
    }

    /** Brings the clock and the end alarm back after the app was killed, or ends a block that ran out meanwhile. */
    fun restore(context: Context) {
        val block = PhoneFocus(context).running ?: return
        if (block.remainingMs() > 0) { follow(context); return }
        timeUp(context)
        CoroutineScope(Dispatchers.IO).launch { publish(context.applicationContext) }
    }

    /** Tells the server, so the PC and this phone's own guard know. */
    suspend fun publish(context: Context) {
        val client = AdretApiClient.forStore(context, AdretStore(context))
        val block = live(context)?.takeIf { !it.isBreak }
        // Ending something here must not end what the PC has said about its own block since.
        if (block == null && runCatching { client.focus() }.getOrNull()?.let { it.active && it.mode != "phone" } == true) { runCatching { PhoneFocus(context).sync(client) }; return }
        runCatching { client.setFocus(block != null, block?.title, block?.let { Instant.ofEpochMilli(it.endsAt).toString() }) }
        runCatching { PhoneFocus(context).sync(client) }
    }

    // ── on the PC ────────────────────────────────────────────────
    suspend fun pc(context: Context, action: String, more: JSONObject = JSONObject()): PcFocus = withContext(Dispatchers.IO) {
        if (action == EXTEND && !more.has("minutes")) more.put("minutes", 5)
        PcFocus.from(LanLink(context).focus(more.put("action", action)))
    }

    // ── notifications ────────────────────────────────────────────────────────
    private const val FLAGS = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    private fun notices(context: Context) = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

    private fun open(context: Context) = PendingIntent.getActivity(
        context, 7431, MainActivity.opened(context, "activity"), FLAGS,
    )

    private fun button(context: Context, label: String, action: String, onPc: Boolean, code: Int) = Notification.Action.Builder(
        Icon.createWithResource(context, R.drawable.ic_stat_adret), label,
        PendingIntent.getBroadcast(context, code + if (onPc) 10 else 0,
            Intent(context, FocusReceiver::class.java).setAction(action).putExtra("pc", onPc), FLAGS),
    ).build()

    private fun builder(context: Context, channel: String): Notification.Builder {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            notices(context).createNotificationChannel(
                if (channel == LIVE_CHANNEL) NotificationChannel(channel, "Running focus block", NotificationManager.IMPORTANCE_DEFAULT).apply { setShowBadge(false); setSound(null, null); enableVibration(false) }
                else NotificationChannel(channel, "Focus block finished", NotificationManager.IMPORTANCE_HIGH),
            )
        }
        // Without a group of its own Android folds the clock into one bundle as soon as a few alerts are up.
        return Notification.Builder(context, channel).setSmallIcon(R.drawable.ic_stat_adret).setColor(Alerts.BLUE).setContentIntent(open(context)).setGroup(channel)
    }

    fun show(context: Context, block: LiveBlock) {
        val left = block.left()
        if (left <= 0) { hide(context); return }
        val until = "Until " + clockTime(block.endsAt)
        val b = builder(context, LIVE_CHANNEL)
            .setContentTitle(if (block.isBreak) "Break" else block.title)
            .setContentText(if (block.onPc) "$until, on your PC" else until)
            .setOngoing(true).setOnlyAlertOnce(true)
            .setCategory(Notification.CATEGORY_PROGRESS).setVisibility(Notification.VISIBILITY_PUBLIC)
            .setWhen(block.endsAt).setShowWhen(true).setUsesChronometer(true).setChronometerCountDown(true)
            .setTimeoutAfter(left + 2_000)
        if (block.inReach) {
            b.addAction(button(context, "5 more min", EXTEND, block.onPc, 7440))
            if (block.isBreak) b.addAction(button(context, "Back to work", RESUME, block.onPc, 7441))
            else if (block.canBreak) b.addAction(button(context, "Break", BREAK, block.onPc, 7442))
            if (!block.asks) b.addAction(button(context, if (block.isBreak) "End" else "Finish", STOP, block.onPc, 7443))
        }
        notices(context).notify(LIVE_ID, b.build())
    }

    fun hide(context: Context) = notices(context).cancel(LIVE_ID)

    internal fun timeUp(context: Context) {
        val focus = PhoneFocus(context)
        val was = focus.running ?: return
        if (was.remainingMs() > 1_500) { follow(context); return }
        val minutes = focus.finish(true)
        val paused = focus.paused
        follow(context)
        val b = Alerts.dress(context, builder(context, DONE_CHANNEL), if (was.isBreak) R.drawable.ic_kind_timer else R.drawable.ic_kind_medal, if (was.isBreak) 214f else 152f)
            .setAutoCancel(true).setCategory(Notification.CATEGORY_ALARM)
        if (was.isBreak) {
            b.setContentTitle("Break is over")
            if (paused != null) b.setContentText("${paused.minutes} min left on ${paused.title}.").addAction(button(context, "Back to work", RESUME, false, 7444))
        } else b.setContentTitle("Time is up").setContentText(if (was.title == "Focus") "$minutes min done." else "$minutes min on ${was.title}.")
        notices(context).notify(DONE_ID, b.build())
    }

    internal suspend fun fromOutside(context: Context, intent: Intent) {
        val action = intent.action ?: return
        if (intent.getBooleanExtra("pc", false)) {
            val now = runCatching { pc(context, action) }
            val state = now.getOrNull()
            if (state == null) {
                val why = now.exceptionOrNull()
                val text = if (why is java.io.IOException) why.message ?: "Your PC can't be reached." else why?.message ?: "That did not work."
                Handler(Looper.getMainLooper()).post { Toast.makeText(context, text, Toast.LENGTH_LONG).show() }
                return
            }
            if (state.block != null) show(context, state.block) else hide(context)
            changed?.invoke(state)
            return
        }
        if (action == TIME_UP) {
            val here = ending
            if (here != null) { here(); return }
            timeUp(context)
        } else act(context, action)
        notices(context).takeIf { action == RESUME }?.cancel(DONE_ID)
        changed?.invoke(null)
        withContext(Dispatchers.IO) { publish(context) }
        // The numbers on screen count the block only once it was sent.
        changed?.invoke(null)
    }

    fun clockTime(ms: Long): String = java.time.format.DateTimeFormatter.ofPattern("HH:mm").format(Instant.ofEpochMilli(ms).atZone(java.time.ZoneId.systemDefault()))
}

class FocusReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val result = goAsync()
        CoroutineScope(Dispatchers.Main).launch {
            try { FocusDesk.fromOutside(context.applicationContext, intent) } finally { result.finish() }
        }
    }
}

/** Quick settings: start a block without opening the app, or see the one that runs. */
class FocusTile : TileService() {
    override fun onStartListening() = draw()

    private fun draw() {
        val tile = qsTile ?: return
        val live = FocusDesk.live(this)
        tile.state = if (live != null) Tile.STATE_ACTIVE else Tile.STATE_INACTIVE
        tile.label = if (live?.isBreak == true) "Break" else "Focus"
        val line = if (live != null) "Until " + FocusDesk.clockTime(live.endsAt) else "${PhoneFocus(this).lastMinutes} min"
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) tile.subtitle = line
        tile.contentDescription = "${tile.label}, $line"
        tile.updateTile()
    }

    override fun onClick() {
        // A locked block on the PC is not replaced by one that only reminds.
        if (FocusDesk.live(this) == null && FocusLock.onPc(this) == 0L) {
            FocusDesk.start(this, "Focus", PhoneFocus(this).lastMinutes)
            draw()
            CoroutineScope(Dispatchers.IO).launch { FocusDesk.publish(applicationContext) }
            return
        }
        val intent = MainActivity.opened(this, "activity")
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
            startActivityAndCollapse(PendingIntent.getActivity(this, 7432, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))
        else @Suppress("DEPRECATION") startActivityAndCollapse(intent)
    }

    companion object {
        fun refresh(context: Context) = runCatching { requestListeningState(context, android.content.ComponentName(context, FocusTile::class.java)) }
    }
}
