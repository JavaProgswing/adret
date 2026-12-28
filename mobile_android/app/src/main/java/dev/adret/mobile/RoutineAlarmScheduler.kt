package dev.adret.mobile

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import java.time.LocalTime
import java.time.ZonedDateTime

const val ADRET_ALARM_ACTION = "dev.adret.mobile.ROUTINE_ALARM"
// Sent by the pre-alarm reminder's "Skip today" action.
const val ADRET_SKIP_WAKE_ACTION = "dev.adret.mobile.SKIP_WAKE_TODAY"
const val EXTRA_ROUTINE_KIND = "routine_kind"
private const val REQ_WAKE_ALARM = 7101
private const val REQ_SLEEP_REMINDER = 7102
private const val REQ_SNOOZE = 7103
private const val REQ_WAKE_PRE = 7104
const val WAKE_PRE_KIND = "wake_pre"

object RoutineAlarmScheduler {
    fun scheduleWakeAndSleep(context: Context, routine: AdretRoutine) {
        scheduleConfigured(context, routine)
    }

    fun scheduleConfigured(context: Context, routine: AdretRoutine) {
        val store = AdretStore(context)
        // Persist the times so the fired receiver can reschedule tomorrow's
        // alarm without the app being opened or the network being up.
        store.lastWakeTime = routine.wakeTime
        store.lastSleepTime = routine.sleepTime
        if (store.wakeAlarmEnabled && !routine.wakeTime.isNullOrBlank()) {
            scheduleDaily(context, "wake_alarm", routine.wakeTime, REQ_WAKE_ALARM)
        } else {
            cancelDaily(context, "wake_alarm", REQ_WAKE_ALARM)
        }

        // Optional gentle heads-up before the wake alarm.
        val preMin = store.wakePreReminderMinutes
        if (store.wakeAlarmEnabled && preMin > 0 && !routine.wakeTime.isNullOrBlank()) {
            scheduleDaily(context, WAKE_PRE_KIND, shiftHhmm(routine.wakeTime, -preMin), REQ_WAKE_PRE)
        } else {
            cancelDaily(context, WAKE_PRE_KIND, REQ_WAKE_PRE)
        }

        if (store.sleepReminderEnabled && !routine.sleepTime.isNullOrBlank()) {
            scheduleDaily(context, "sleep_reminder", routine.sleepTime, REQ_SLEEP_REMINDER)
        } else {
            cancelDaily(context, "sleep_reminder", REQ_SLEEP_REMINDER)
        }
        scheduleCustomAlarms(context)
    }

    // Called by the receiver after an alarm fires: arm the same alarm for its
    // next occurrence (times persisted in AdretStore).
    fun rescheduleAfterFire(context: Context, kind: String) {
        val store = AdretStore(context)
        if (kind == "wake_alarm" && store.wakeAlarmEnabled) {
            store.lastWakeTime?.let { scheduleDaily(context, kind, it, REQ_WAKE_ALARM) }
        }
        if (kind == "sleep_reminder" && store.sleepReminderEnabled) {
            store.lastSleepTime?.let { scheduleDaily(context, kind, it, REQ_SLEEP_REMINDER) }
        }
        if (kind == WAKE_PRE_KIND && store.wakeAlarmEnabled && store.wakePreReminderMinutes > 0) {
            store.lastWakeTime?.let {
                scheduleDaily(context, kind, shiftHhmm(it, -store.wakePreReminderMinutes), REQ_WAKE_PRE)
            }
        }
        if (kind.startsWith(CUSTOM_PREFIX)) {
            val id = kind.removePrefix(CUSTOM_PREFIX)
            val alarm = store.alarmById(id) ?: return
            if (alarm.once) {
                // One-shot: disable instead of delete, so it stays in the list
                // ready to re-arm.
                store.upsertAlarm(alarm.copy(enabled = false))
            } else if (alarm.enabled) {
                scheduleCustom(context, alarm)
            }
        }
    }

    // ── custom alarms ──────────────────────────────────────────────────────
    const val CUSTOM_PREFIX = "custom:"

    private fun customRequestCode(id: String): Int = 0x7C00000 or (id.hashCode() and 0xFFFF)

    fun scheduleCustomAlarms(context: Context) {
        AdretStore(context).customAlarms.forEach { alarm ->
            if (alarm.enabled) scheduleCustom(context, alarm) else cancelCustom(context, alarm.id)
        }
    }

    fun scheduleCustom(context: Context, alarm: CustomAlarm) {
        scheduleDaily(
            context,
            CUSTOM_PREFIX + alarm.id,
            alarm.hhmm,
            customRequestCode(alarm.id),
            alarm.days,
        )
    }

    fun cancelCustom(context: Context, id: String) {
        cancelDaily(context, CUSTOM_PREFIX + id, customRequestCode(id))
        // Also drop any pending snooze for this alarm, plus stop it if it is
        // ringing right now — otherwise a deleted/disabled alarm can still go
        // off via an outstanding snooze or the live ring service.
        AlarmRingService.stopIfRinging(context, CUSTOM_PREFIX + id)
    }

    // Human summary for the alarm list: "daily", "Mon Wed Fri", "once".
    fun describeDays(alarm: CustomAlarm): String = when {
        alarm.once -> "once"
        alarm.days.isEmpty() || alarm.days.size == 7 -> "daily"
        else -> alarm.days.sorted().joinToString(" ") {
            java.time.DayOfWeek.of(it).name.take(3).lowercase().replaceFirstChar(Char::uppercase)
        }
    }

    // Re-arm the same kind N minutes from now (snooze button on the ringing
    // alarm). Request code derives from the kind so concurrent snoozes of
    // different alarms can't cancel each other; offset from the daily codes
    // so a snooze can't replace the standing schedule.
    fun snooze(context: Context, kind: String, minutes: Int) {
        val alarm = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val req = REQ_SNOOZE xor (kind.hashCode() and 0x7FFF)
        val intent = Intent(context, RoutineAlarmReceiver::class.java)
            .setAction(ADRET_ALARM_ACTION)
            .putExtra(EXTRA_ROUTINE_KIND, kind)
        val pending = PendingIntent.getBroadcast(
            context, req,
            intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val at = System.currentTimeMillis() + minutes * 60_000L
        // Snoozes ride setAlarmClock too — a snoozed wake-up that fires 40
        // minutes late defeats the point.
        val show = PendingIntent.getActivity(
            context, req + 100,
            Intent(context, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        alarm.setAlarmClock(AlarmManager.AlarmClockInfo(at, show), pending)
    }

    private fun scheduleDaily(context: Context, kind: String, hhmm: String, requestCode: Int, days: List<Int> = emptyList()) {
        val alarm = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val target = nextOccurrence(hhmm, days)
        val intent = Intent(context, RoutineAlarmReceiver::class.java)
            .setAction(ADRET_ALARM_ACTION)
            .putExtra(EXTRA_ROUTINE_KIND, kind)
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        val pending = PendingIntent.getBroadcast(context, requestCode, intent, flags)

        // setAlarmClock(): the one alarm API that is always exact, fires
        // through Doze, and survives OEM windowing heuristics (the plain
        // exact path was being widened to a 1-hour window on this ROM).
        // Loud vs quiet is decided at fire time, not here.
        val show = PendingIntent.getActivity(
            context, requestCode + 100,
            Intent(context, MainActivity::class.java),
            flags,
        )
        alarm.setAlarmClock(
            AlarmManager.AlarmClockInfo(target.toInstant().toEpochMilli(), show),
            pending,
        )
    }

    private fun cancelDaily(context: Context, kind: String, requestCode: Int) {
        val alarm = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val intent = Intent(context, RoutineAlarmReceiver::class.java)
            .setAction(ADRET_ALARM_ACTION)
            .putExtra(EXTRA_ROUTINE_KIND, kind)
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        val pending = PendingIntent.getBroadcast(context, requestCode, intent, flags)
        alarm.cancel(pending)
        // Cancelling the standing schedule must also cancel any outstanding
        // snooze for the same kind, or a snoozed alarm keeps ringing after the
        // alarm itself was turned off — the classic "stale alarm".
        cancelSnooze(context, kind)
    }

    // Cancel a pending snooze for `kind`. Mirrors the request-code derivation in
    // snooze() exactly so the right PendingIntent is matched and dropped.
    fun cancelSnooze(context: Context, kind: String) {
        val alarm = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val req = REQ_SNOOZE xor (kind.hashCode() and 0x7FFF)
        val intent = Intent(context, RoutineAlarmReceiver::class.java)
            .setAction(ADRET_ALARM_ACTION)
            .putExtra(EXTRA_ROUTINE_KIND, kind)
        val pending = PendingIntent.getBroadcast(
            context, req, intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        alarm.cancel(pending)
    }

    // True when an alarm of this kind should still be allowed to (auto-)snooze
    // and re-ring: wake/sleep must be enabled, and a custom alarm must still
    // exist and be enabled. One-shot alarms disable themselves on fire, so they
    // return false here — preventing the auto-snooze loop from resurrecting an
    // alarm that is no longer set in the UI.
    fun shouldStillRing(context: Context, kind: String): Boolean {
        val store = AdretStore(context)
        return when {
            kind.startsWith(CUSTOM_PREFIX) -> {
                val id = kind.removePrefix(CUSTOM_PREFIX)
                store.alarmById(id)?.enabled == true
            }
            kind == "sleep_reminder" -> store.sleepReminderEnabled
            kind == "wake_alarm" -> store.wakeAlarmEnabled
            else -> false
        }
    }

    // Re-apply the full schedule from persisted state and drop anything that is
    // no longer enabled. Safe to call on every app open / boot to guarantee the
    // scheduled alarms match exactly what the UI shows.
    fun reconcile(context: Context) {
        val store = AdretStore(context)
        scheduleConfigured(
            context,
            AdretRoutine(
                id = null,
                date = java.time.LocalDate.now().toString(),
                wakeTime = store.lastWakeTime,
                sleepTime = store.lastSleepTime,
                objective = null,
                linkedTaskId = null,
            ),
        )
    }

    // Shift "HH:mm" by deltaMinutes (may be negative), wrapping around midnight.
    fun shiftHhmm(hhmm: String, deltaMinutes: Int): String {
        val parts = hhmm.split(":")
        val base = LocalTime.of(
            parts.getOrNull(0)?.toIntOrNull() ?: 7,
            parts.getOrNull(1)?.toIntOrNull() ?: 0,
        )
        val shifted = base.plusMinutes(deltaMinutes.toLong())
        return String.format("%02d:%02d", shifted.hour, shifted.minute)
    }

    // The date (yyyy-MM-dd) the wake alarm will next ring — target for a
    // one-day skip requested from the pre-alarm reminder.
    fun nextWakeDate(context: Context): String {
        val t = AdretStore(context).lastWakeTime ?: return java.time.LocalDate.now().toString()
        return nextOccurrence(t).toLocalDate().toString()
    }

    // Next occurrence of hh:mm, optionally restricted to ISO weekdays
    // (1 = Monday … 7 = Sunday). Empty list = any day.
    private fun nextOccurrence(hhmm: String, days: List<Int> = emptyList()): ZonedDateTime {
        val parts = hhmm.split(":")
        val localTime = LocalTime.of(
            parts.getOrNull(0)?.toIntOrNull() ?: 7,
            parts.getOrNull(1)?.toIntOrNull() ?: 0,
        )
        var target = ZonedDateTime.now()
            .withHour(localTime.hour)
            .withMinute(localTime.minute)
            .withSecond(0)
            .withNano(0)
        if (!target.isAfter(ZonedDateTime.now())) target = target.plusDays(1)
        if (days.isNotEmpty()) {
            var guard = 0
            while (target.dayOfWeek.value !in days && guard++ < 8) target = target.plusDays(1)
        }
        return target
    }
}

class RoutineAlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        // "Skip today" tapped on the pre-alarm reminder: mark the next wake
        // date to skip and dismiss the heads-up. The alarm still fires (and
        // re-arms tomorrow) but the receiver suppresses the ring below.
        if (intent.action == ADRET_SKIP_WAKE_ACTION) {
            AdretStore(context).wakeSkipDate = RoutineAlarmScheduler.nextWakeDate(context)
            RoutineNotificationBridge.cancelWakePreReminder(context)
            return
        }
        if (intent.action != ADRET_ALARM_ACTION) return
        val kind = intent.getStringExtra(EXTRA_ROUTINE_KIND) ?: return
        // Arm tomorrow's occurrence first — alarms must survive the app never
        // being reopened.
        RoutineAlarmScheduler.rescheduleAfterFire(context, kind)
        val store = AdretStore(context)

        // Pre-alarm heads-up is always a quiet notification, never a ring.
        if (kind == WAKE_PRE_KIND) {
            RoutineNotificationBridge.showWakePreReminder(context)
            return
        }
        // Honour a one-day skip requested from the pre-alarm reminder.
        if (kind == "wake_alarm" && store.wakeSkipDate == java.time.LocalDate.now().toString()) {
            store.wakeSkipDate = null
            return
        }
        val loud = when {
            // Custom alarms are always real alarms — quiet ones are what the
            // sync-API reminders already cover.
            kind.startsWith(RoutineAlarmScheduler.CUSTOM_PREFIX) -> true
            kind == "sleep_reminder" -> store.sleepStyle == "alarm"
            else -> store.wakeStyle == "alarm"
        }
        if (loud) {
            // Real alarm: looping ringtone + vibration + full-screen notification.
            AlarmRingService.ring(context, kind)
        } else {
            RoutineNotificationBridge.showRoutineNotification(context, kind)
        }
    }
}

object RoutineNotificationBridge {
    private const val SLEEP_CHANNEL_ID = "adret_sleep_quiet"
    private const val QUIET_BUZZ_CHANNEL_ID = "adret_quiet_buzz"

    fun showRoutineNotification(context: Context, kind: String) {
        val store = AdretStore(context)
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val wakeSound = store.wakeRingtoneUri?.let { runCatching { Uri.parse(it) }.getOrNull() }
            ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
        val isSleep = kind == "sleep_reminder"
        // Each can be a loud alarm or a quiet reminder — user picks per row.
        val loud = if (isSleep) store.sleepStyle == "alarm" else store.wakeStyle == "alarm"
        val channelId = if (loud) {
            "adret_loud_${wakeSound.toString().hashCode().toString().replace("-", "n")}"
        } else if (store.quietVibrate) {
            QUIET_BUZZ_CHANNEL_ID
        } else {
            SLEEP_CHANNEL_ID
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = if (!loud) {
                NotificationChannel(
                    channelId,
                    if (store.quietVibrate) "Quiet reminders (vibrate)" else "Quiet reminders",
                    NotificationManager.IMPORTANCE_DEFAULT,
                ).apply {
                    description = "Wake and wind-down reminders without sound"
                    setSound(null, null)
                    enableVibration(store.quietVibrate)
                    if (store.quietVibrate) vibrationPattern = longArrayOf(0, 250, 150, 250)
                }
            } else {
                NotificationChannel(
                    channelId,
                    "Alarms",
                    NotificationManager.IMPORTANCE_HIGH,
                ).apply {
                    description = "Wake and wind-down alarms with sound"
                    setSound(
                        wakeSound,
                        AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_ALARM)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                            .build(),
                    )
                    enableVibration(true)
                }
            }
            manager.createNotificationChannel(channel)
        }

        val openIntent = Intent(context, MainActivity::class.java)
        val pending = PendingIntent.getActivity(
            context,
            7201,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val title = if (isSleep) "Wind down" else "Wake up"
        val body = if (isSleep) {
            "Screens off soon. Set up tomorrow first."
        } else {
            "Good morning. Today's plan is ready."
        }

        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(context, channelId)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(context).apply {
                if (loud) setSound(wakeSound) else setSound(null)
            }
        }

        val picture = if (isSleep) R.drawable.ic_kind_moon else R.drawable.ic_kind_sun
        val notification = Alerts.dress(context, builder, picture, if (isSleep) 250f else 38f)
            .setSmallIcon(R.drawable.ic_stat_alarm)
            .setContentTitle(title)
            .setContentText(body)
            .setContentIntent(pending)
            .setAutoCancel(true)
            .setOnlyAlertOnce(false)
            .build()

        manager.notify(if (isSleep) REQ_SLEEP_REMINDER else REQ_WAKE_ALARM, notification)
    }

    private const val WAKE_PRE_CHANNEL_ID = "adret_wake_pre"
    private const val WAKE_PRE_NOTIF_ID = 7105

    // Silent heads-up posted `wakePreReminderMinutes` before the wake alarm.
    // Sits quietly in the shade with a "Skip today" action so an early riser
    // can cancel that morning's alarm without it ever ringing.
    fun showWakePreReminder(context: Context) {
        val store = AdretStore(context)
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            manager.createNotificationChannel(
                NotificationChannel(
                    WAKE_PRE_CHANNEL_ID,
                    "Before the wake alarm",
                    NotificationManager.IMPORTANCE_LOW,
                ).apply {
                    description = "Lets you skip the alarm when you are already up"
                    setSound(null, null)
                    enableVibration(false)
                },
            )
        }
        val wake = store.lastWakeTime ?: "--:--"
        val mins = store.wakePreReminderMinutes
        val open = PendingIntent.getActivity(
            context, 7205,
            Intent(context, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val skip = PendingIntent.getBroadcast(
            context, 7206,
            Intent(context, RoutineAlarmReceiver::class.java).setAction(ADRET_SKIP_WAKE_ACTION),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(context, WAKE_PRE_CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION") Notification.Builder(context).setSound(null)
        }
        manager.notify(
            WAKE_PRE_NOTIF_ID,
            Alerts.dress(context, builder, R.drawable.ic_kind_sun, 38f, Alerts.AMBER)
                .setSmallIcon(R.drawable.ic_stat_alarm)
                .setContentTitle("Wake alarm at $wake")
                .setContentText("Rings in about $mins min. Already up? Skip it.")
                .setContentIntent(open)
                .addAction(Notification.Action.Builder(null, "Skip today", skip).build())
                .setAutoCancel(true)
                .build(),
        )
    }

    fun cancelWakePreReminder(context: Context) {
        (context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager)
            .cancel(WAKE_PRE_NOTIF_ID)
    }
}
