package dev.adret.mobile

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.os.Build
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId
import java.util.concurrent.TimeUnit
import kotlin.math.ceil
import kotlin.math.roundToInt
import org.json.JSONArray
import org.json.JSONObject

/**
 * Says something about the body only when there is something to do about it. The rules are those of the desktop's
 * health-alerts.cjs. Both share the switches and tell each other what was said, so nothing comes twice.
 */
object HealthAlerts {
    /** What can be announced. A number is the reading from which on it is said, 0 is off. */
    private val USUAL = linkedMapOf<String, Any>("move" to true, "bed" to true, "rest" to true, "pulse" to 110, "stress" to 81, "oxygen" to 90)
    val CHOICES = mapOf("pulse" to listOf(100, 110, 120, 130, 140), "stress" to listOf(51, 66, 81), "oxygen" to listOf(90, 92, 94))
    private const val CHANNEL = "adret_health"
    private const val HOUR = 3_600_000L

    private fun prefs(c: Context) = c.getSharedPreferences("health_alerts", Context.MODE_PRIVATE)
    private fun kept(c: Context, key: String) = runCatching { JSONObject(prefs(c).getString(key, "{}")!!) }.getOrDefault(JSONObject())

    fun on(c: Context, key: String) = kept(c, "set").optBoolean(key, USUAL[key] == true)
    fun from(c: Context, key: String) = kept(c, "set").optInt(key, USUAL[key] as Int)
    fun count(c: Context) = USUAL.count { (k, v) -> if (v is Boolean) on(c, k) else from(c, k) > 0 }
    fun choose(c: Context, key: String, value: Any) = prefs(c).edit().putString("set", kept(c, "set").put(key, value).put("at", System.currentTimeMillis()).toString()).apply()

    /** What the PC should know, and what it answers. The later change of the switches wins there. */
    fun tell(c: Context, body: JSONObject) { body.put("alerts", kept(c, "set")).put("said", kept(c, "said")) }
    fun hear(c: Context, r: JSONObject) {
        val set = r.optJSONObject("alerts"); val said = kept(c, "said")
        r.optJSONObject("said")?.let { theirs -> theirs.keys().forEach { said.put(it, maxOf(said.optLong(it), theirs.optLong(it))) } }
        prefs(c).edit().apply {
            // Changed again while the PC was answering: the next time tells it.
            if (set != null && set.optLong("at") >= kept(c, "set").optLong("at")) putString("set", set.toString())
            putString("said", said.toString())
            r.optJSONArray("classes")?.let { putString("classes", JSONObject().put("date", LocalDate.now().toString()).put("all", it).toString()) }
        }.apply()
    }

    class Alert(val key: String, val title: String, val body: String)

    private fun minutes(time: String) = time.split(":").let { it[0].toInt() * 60 + (it.getOrNull(1)?.toInt() ?: 0) }
    private fun clock(min: Int) = ((min % 1440) + 1440).rem(1440).let { "%02d:%02d".format(it / 60, it % 60) }
    private fun JSONArray?.pairs() = List(this?.length() ?: 0) { i -> this!!.getJSONArray(i).let { it.getInt(0) to it.getInt(1) } }
    private fun JSONArray?.whole() = List(this?.length() ?: 0) { this!!.optInt(it) }

    /** The share of a day's steps that is usually walked by now. Without days to learn from, evenly from waking to bed. */
    private fun share(days: List<JSONObject>, min: Int, wake: Int, sleep: Int): Double {
        val known = days.filter { it.has("hours") && it.optInt("steps") > 500 }.map { it.optJSONArray("hours").whole() }
        if (known.size < 5) return ((min - wake) / maxOf(60, sleep - wake).toDouble()).coerceIn(0.0, 1.0)
        val h = min / 60
        return known.map { all -> (all.take(h).sum() + all.getOrElse(h) { 0 } * (min % 60) / 60.0) / all.sum().coerceAtLeast(1) }.average()
    }

    /** The one thing to say now, or null. */
    fun due(c: Context, now: LocalDateTime = LocalDateTime.now()): Alert? {
        val store = AdretStore(c); val at = now.atZone(ZoneId.systemDefault()).toInstant().toEpochMilli(); val min = now.hour * 60 + now.minute; val date = now.toLocalDate()
        val wake = minutes(store.lastWakeTime ?: "07:00"); val bed = minutes(store.lastSleepTime ?: "23:30"); val sleep = if (bed <= wake) bed + 1440 else bed; val late = if (min < wake) min + 1440 else min
        // Asleep, or trying to: a reading can wait until morning.
        if (late > sleep + 60) return null
        val day = Fitness.day(c, date) ?: JSONObject(); val days = (1L..21L).mapNotNull { Fitness.day(c, date.minusDays(it)) }; val said = kept(c, "said")
        fun before(key: String, hours: Int) = at - said.optLong(key) >= hours * HOUR
        fun today(key: String) = Instant.ofEpochMilli(said.optLong(key)).atZone(ZoneId.systemDefault()).toLocalDate() == date
        val pulse = day.optJSONArray("pulse").pairs(); val hours = day.optJSONArray("hours").whole()
        fun moving(m: Int): Boolean { val all = day.optJSONArray("workouts") ?: return false; return (0 until all.length()).any { val w = all.getJSONObject(it); val a = Instant.ofEpochMilli(w.optLong("at")).atZone(ZoneId.systemDefault()).let { t -> t.hour * 60 + t.minute }; m + 30 > a && m < a + w.optInt("minutes") } }
        /** The newest half hour, if it is fresh and was spent still. */
        fun still(list: List<Pair<Int, Int>>): Int { val (m, n) = list.lastOrNull() ?: return 0; return if (min - m in 0..89 && hours.getOrElse(m / 60) { 0 } < 300 && !moving(m)) n else 0 }
        // The app of a watch may not have passed anything on for hours. The PC reads a watch itself.
        val last = maxOf(pulse.lastOrNull()?.let { it.first + 30 } ?: -999, (hours.indexOfLast { it > 0 } + 1) * 60)
        val direct = day.optJSONArray("from")?.let { from -> (0 until from.length()).any { from.getString(it) !in listOf("phone", "file") } } == true
        val fresh = min - last < 180 || direct && at - day.optLong("at") < 3 * HOUR

        val oxygen = day.optInt("spo2")
        if (oxygen in 1 until from(c, "oxygen") && fresh && !today("oxygen"))
            return Alert("oxygen", "Oxygen $oxygen%", "Sit still, warm your hand and measure again on the watch. If it stays low, or you are short of breath, call a doctor.")
        val bpm = still(pulse); val high = from(c, "pulse")
        if (high > 0 && bpm >= high && before("pulse", 3))
            return Alert("pulse", "Pulse $bpm while still", "Sit back and breathe out slowly for a few minutes. See a doctor if it keeps happening, or now if you feel unwell.")
        if (FocusDesk.live(c) != null || ZenWatchService.focusing) return null
        val rests = days.take(14).mapNotNull { it.optJSONObject("hr")?.optInt("rest")?.takeIf { n -> n > 0 } }; val rest = day.optJSONObject("hr")?.optInt("rest") ?: 0
        if (on(c, "rest") && rests.size >= 5 && rest >= rests.average() + 7 && min >= wake && min < wake + 300 && !today("rest"))
            return Alert("rest", "Resting pulse $rest, usually ${rests.average().roundToInt()}", "Stress, hormones or medicine can do that. Plan an easier day.")
        val strain = still(day.optJSONArray("strain").pairs()); val tense = from(c, "stress")
        if (tense > 0 && strain >= tense && before("stress", 3))
            return Alert("stress", "Stress $strain", "It has stayed up for half an hour. Five minutes away from the screen helps.")
        // Whichever comes first: the planned bedtime, or what leaves seven and a half hours. The bedtime reminder has its own time.
        val to = minOf(sleep, wake + 1440 - 450); val slept = day.optJSONObject("sleep")?.optInt("minutes") ?: 0
        if (on(c, "bed") && !store.sleepReminderEnabled && late >= to - 35 && late < to + 15 && before("bed", 6))
            return Alert("bed", "In bed by ${clock(to)}", "That leaves ${Fitness.long(wake + 1440 - to)} until ${clock(wake)}." + if (slept in 1..419) " Last night was ${Fitness.long(slept)}." else "")
        val steps = day.optInt("steps"); val goal = Fitness.goal(c); val left = goal - steps
        if (on(c, "move") && day.has("steps") && fresh && min >= 15 * 60 + 30 && late < sleep - 75 && !today("move") && left >= 1000 && steps < goal * share(days, min, wake, sleep) * .75) {
            val plan = kept(c, "classes").takeIf { it.optString("date") == date.toString() }?.optJSONArray("all"); val classes = List(plan?.length() ?: 0) { plan!!.getJSONObject(it) }
            val next = classes.filter { it.optInt("start") > min }.minByOrNull { it.optInt("start") }; val walk = (ceil(left / 500.0).toInt() * 5).coerceIn(10, 30)
            if (classes.none { min in it.optInt("start") until it.optInt("end") } && (next == null || next.optInt("start") - min >= walk + 10))
                return Alert("move", "${Fitness.number(left)} steps to go", if (next != null) "A $walk minute walk still fits before ${next.optString("name")} at ${clock(next.optInt("start"))}." else "A $walk minute walk now gets you to ${Fitness.number(steps + walk * 100)}.")
        }
        return null
    }

    /** Looks at what is known now. True when something was said. */
    fun check(c: Context): Boolean {
        val it = due(c) ?: return false; val manager = c.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (!manager.areNotificationsEnabled()) return false
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) manager.createNotificationChannel(NotificationChannel(CHANNEL, "Health", NotificationManager.IMPORTANCE_DEFAULT))
        val open = PendingIntent.getActivity(c, 7650, MainActivity.opened(c, "today").putExtra(MainActivity.EXTRA_DO, "fitness"), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val (picture, hue) = when (it.key) { "move" -> R.drawable.ic_kind_foot to 152f; "bed" -> R.drawable.ic_kind_moon to 250f; else -> R.drawable.ic_kind_heart to 352f }
        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) Notification.Builder(c, CHANNEL) else @Suppress("DEPRECATION") Notification.Builder(c)
        manager.notify(7651 + USUAL.keys.indexOf(it.key), Alerts.dress(c, builder, picture, hue).setSmallIcon(R.drawable.ic_stat_adret).setContentTitle(it.title).setContentText(it.body)
            .setStyle(Notification.BigTextStyle().bigText(it.body)).setContentIntent(open).setAutoCancel(true)
            // A walk or a bedtime is no use hours later.
            .apply { if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && it.key in listOf("move", "bed")) setTimeoutAfter(2 * HOUR) }.build())
        prefs(c).edit().putString("said", kept(c, "said").put(it.key, System.currentTimeMillis()).toString()).apply()
        return true
    }
}

/** Reads the newest steps and sleep every half hour, linked or not, and says what is worth saying. */
class HealthWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val c = applicationContext
        if (!Fitness.behind(c)) return Result.success()
        runCatching { PhoneLimits(c).follow() }
        runCatching { Fitness.refresh(c) }
        // Told at once, or the PC says the same a minute later.
        if (runCatching { HealthAlerts.check(c) }.getOrDefault(false)) runCatching { Fitness.refresh(c, true) }
        return Result.success()
    }

    companion object {
        private const val NAME = "adret-health"
        fun enqueue(c: Context) {
            val work = WorkManager.getInstance(c)
            if (Fitness.behind(c)) work.enqueueUniquePeriodicWork(NAME, ExistingPeriodicWorkPolicy.KEEP, PeriodicWorkRequestBuilder<HealthWorker>(30, TimeUnit.MINUTES).build())
            else work.cancelUniqueWork(NAME)
        }
    }
}
