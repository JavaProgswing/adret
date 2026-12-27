package dev.yashasvi.apex.mobile

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/** Quiet deadline notifications, deliberately separate from loud/locked alarms. */
object TaskReminderScheduler {
    private const val PREFS = "apex_task_reminders"
    private const val KEY_TASKS = "scheduled_tasks"
    private const val FIRED_PREFIX = "fired_"
    private const val ACTION_FIRE = "dev.yashasvi.apex.mobile.TASK_REMINDER"
    private const val ACTION_SNOOZE = "dev.yashasvi.apex.mobile.TASK_REMINDER_SNOOZE"
    const val CHANNEL_ID = "apex_task_deadlines"

    private const val CONTEST = "contest-"
    private const val CONTEST_LEAD_MINUTES = 45

    /** Contests use the same quiet alarms as tasks. Null keeps the ones already armed. */
    fun reconcile(context: Context, open: List<ApexTask>, contests: List<ApexContest>? = null) {
        val rounds = contests?.map { ApexTask(CONTEST + it.id, it.title, "open", it.start, it.url) }
            ?: cached(context).filter { it.id?.startsWith(CONTEST) == true && open.none { t -> t.id == it.id } }
        val tasks = open + rounds
        val store = ApexStore(context)
        if (!store.taskRemindersEnabled) { cancelAll(context); return }
        val eligible = tasks.filter {
            !it.id.isNullOrBlank() && !it.dueAt.isNullOrBlank() && it.status != "done" && it.status != "archived"
        }
        val previous = cached(context)
        val liveIds = eligible.mapNotNull { it.id }.toSet()
        previous.filter { it.id !in liveIds }.forEach {
            cancel(context, it.id ?: return@forEach)
            prefs(context).edit().remove(FIRED_PREFIX + it.id).apply()
        }
        persist(context, eligible)
        eligible.forEach { schedule(context, it, store.taskReminderLeadMinutes) }
    }

    fun rearmCached(context: Context) {
        if (ApexStore(context).taskRemindersEnabled) reconcile(context, cached(context))
    }

    fun cancelAll(context: Context) {
        cached(context).forEach { cancel(context, it.id ?: return@forEach) }
        prefs(context).edit().remove(KEY_TASKS).apply()
    }

    private fun schedule(context: Context, task: ApexTask, leadMinutes: Int) {
        val id = task.id ?: return
        val dueAt = task.dueAt ?: return
        if (prefs(context).getString(FIRED_PREFIX + id, null) == dueAt) return
        val dueMillis = parseDue(dueAt) ?: return
        val now = System.currentTimeMillis()
        if (dueMillis < now - 24 * 60 * 60_000L) return
        val contest = id.startsWith(CONTEST)
        if (contest && dueMillis <= now) return
        cancel(context, id)
        val lead = task.remind ?: leadMinutes.coerceIn(0, 1440)
        if (lead < 0) return
        val requested = dueMillis - (if (contest) CONTEST_LEAD_MINUTES else lead) * 60_000L
        setAlarm(context, if (requested <= now) now + 3_000L else requested, fireIntent(context, task), contest)
    }

    fun snooze(context: Context, id: String, title: String, dueAt: String?) {
        setAlarm(context, System.currentTimeMillis() + 10 * 60_000L,
            fireIntent(context, ApexTask(id, title, "open", dueAt, "mobile")))
    }

    private fun fireIntent(context: Context, task: ApexTask): PendingIntent {
        val id = task.id ?: task.title
        return PendingIntent.getBroadcast(
            context, requestCode(id),
            Intent(context, TaskReminderReceiver::class.java).setAction(ACTION_FIRE)
                .putExtra("task_id", id).putExtra("title", task.title).putExtra("due_at", task.dueAt)
                .putExtra("url", task.source?.takeIf { it.startsWith("https://") }),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }

    private fun setAlarm(context: Context, at: Long, pending: PendingIntent, onTime: Boolean = false) {
        val manager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        if (onTime) {
            // This phone widens other exact alarms to an hour, which can miss a contest start.
            val show = PendingIntent.getActivity(
                context, 17_999, Intent(context, MainActivity::class.java),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            manager.setAlarmClock(AlarmManager.AlarmClockInfo(at, show), pending)
            return
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || manager.canScheduleExactAlarms())
                manager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending)
            else manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending)
        } else {
            @Suppress("DEPRECATION") manager.setExact(AlarmManager.RTC_WAKEUP, at, pending)
        }
    }

    private fun cancel(context: Context, id: String) {
        val pending = PendingIntent.getBroadcast(
            context, requestCode(id), Intent(context, TaskReminderReceiver::class.java).setAction(ACTION_FIRE),
            PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE,
        ) ?: return
        (context.getSystemService(Context.ALARM_SERVICE) as AlarmManager).cancel(pending)
        pending.cancel()
    }

    private fun requestCode(id: String): Int = 18_000 + (id.hashCode() and 0x3fffffff) % 100_000
    internal fun isContest(id: String) = id.startsWith(CONTEST)
    internal fun parseDue(value: String): Long? = runCatching {
        when {
            value.endsWith("Z") || Regex("[+-]\\d\\d:\\d\\d$").containsMatchIn(value) -> Instant.parse(value).toEpochMilli()
            value.length == 10 -> LocalDate.parse(value).atTime(9, 0).atZone(ZoneId.systemDefault()).toInstant().toEpochMilli()
            else -> LocalDateTime.parse(value.take(19)).atZone(ZoneId.systemDefault()).toInstant().toEpochMilli()
        }
    }.getOrNull()

    private fun cached(context: Context): List<ApexTask> = runCatching {
        val arr = JSONArray(prefs(context).getString(KEY_TASKS, "[]"))
        (0 until arr.length()).mapNotNull { i ->
            val item = arr.optJSONObject(i) ?: return@mapNotNull null
            val id = item.optString("id").ifBlank { return@mapNotNull null }
            ApexTask(id, item.optString("title", "Task due"), "open", item.optString("dueAt").ifBlank { null },
                item.optString("url").ifBlank { null }, remind = if (item.has("remind")) item.optInt("remind") else null)
        }
    }.getOrDefault(emptyList())

    private fun persist(context: Context, tasks: List<ApexTask>) {
        val arr = JSONArray()
        tasks.forEach { arr.put(JSONObject().put("id", it.id).put("title", it.title).put("dueAt", it.dueAt).put("remind", it.remind)
            .put("url", it.source?.takeIf { s -> s.startsWith("https://") } ?: "")) }
        prefs(context).edit().putString(KEY_TASKS, arr.toString()).apply()
    }
    private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    internal fun markFired(context: Context, id: String, dueAt: String?) {
        if (!dueAt.isNullOrBlank()) prefs(context).edit().putString(FIRED_PREFIX + id, dueAt).apply()
    }
    internal fun snoozeIntent(context: Context, id: String, title: String, dueAt: String?): PendingIntent =
        PendingIntent.getBroadcast(
            context, requestCode("snooze-$id"),
            Intent(context, TaskReminderReceiver::class.java).setAction(ACTION_SNOOZE)
                .putExtra("task_id", id).putExtra("title", title).putExtra("due_at", dueAt),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
}

class TaskReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val id = intent.getStringExtra("task_id") ?: return
        val title = intent.getStringExtra("title") ?: "Task due"
        val dueAt = intent.getStringExtra("due_at")
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (intent.action?.endsWith("SNOOZE") == true) {
            manager.cancel(id.hashCode()); TaskReminderScheduler.snooze(context, id, title, dueAt); return
        }
        TaskReminderScheduler.markFired(context, id, dueAt)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) manager.createNotificationChannel(
            NotificationChannel(TaskReminderScheduler.CHANNEL_ID, "Task deadlines", NotificationManager.IMPORTANCE_DEFAULT)
                .apply { description = "Tasks that are due and contests to register for" },
        )
        val contest = TaskReminderScheduler.isContest(id)
        val url = intent.getStringExtra("url")
        val open = if (contest && url != null) PendingIntent.getActivity(
            context, id.hashCode(),
            Intent(Intent.ACTION_VIEW, android.net.Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        ) else PendingIntent.getActivity(
            context, id.hashCode(),
            Intent(context, MainActivity::class.java).putExtra(MainActivity.EXTRA_OPEN_TAB, "tasks")
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val dueText = dueAt?.let { raw -> runCatching {
            val local = if (raw.length == 10) LocalDate.parse(raw).atTime(9, 0) else LocalDateTime.parse(raw.take(19))
            local.format(DateTimeFormatter.ofPattern("EEE, d MMM 'at' HH:mm"))
        }.getOrNull() }
        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O)
            Notification.Builder(context, TaskReminderScheduler.CHANNEL_ID)
        else @Suppress("DEPRECATION") Notification.Builder(context)
        val startText = dueAt?.takeIf { contest }?.let(TaskReminderScheduler::parseDue)?.let {
            java.time.Instant.ofEpochMilli(it).atZone(java.time.ZoneId.systemDefault()).format(DateTimeFormatter.ofPattern("HH:mm"))
        }
        manager.notify(id.hashCode(), (when {
            !contest -> Alerts.dress(context, builder, R.drawable.ic_kind_task, 220f)
            url.orEmpty().contains("leetcode") -> builder.setColor(Alerts.BLUE).setLargeIcon(Alerts.brand(context, R.drawable.ic_kind_leetcode))
            else -> builder.setColor(Alerts.BLUE).setLargeIcon(Alerts.brand(context, R.drawable.ic_kind_codeforces))
        }).setSmallIcon(R.drawable.ic_stat_apex)
            .setContentTitle(title).setContentText(startText?.let { "Starts at $it. Tap to register." }
                ?: dueText?.let { "Due $it" } ?: "Task deadline")
            .setCategory(Notification.CATEGORY_REMINDER).setContentIntent(open)
            .addAction(R.drawable.ic_stat_apex, "Snooze 10 min",
                TaskReminderScheduler.snoozeIntent(context, id, title, dueAt))
            .setAutoCancel(true).build())
    }
}
