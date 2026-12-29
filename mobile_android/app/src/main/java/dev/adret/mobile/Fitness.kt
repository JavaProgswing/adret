package dev.adret.mobile

import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.health.connect.AggregateRecordsGroupedByDurationResponse
import android.health.connect.AggregateRecordsGroupedByPeriodResponse
import android.health.connect.AggregateRecordsRequest
import android.health.connect.HealthConnectException
import android.health.connect.HealthConnectManager
import android.health.connect.HealthPermissions
import android.health.connect.LocalTimeRangeFilter
import android.health.connect.ReadRecordsRequestUsingFilters
import android.health.connect.ReadRecordsResponse
import android.health.connect.TimeInstantRangeFilter
import android.health.connect.datatypes.ActiveCaloriesBurnedRecord
import android.health.connect.datatypes.AggregationType
import android.health.connect.datatypes.DistanceRecord
import android.health.connect.datatypes.ExerciseSessionRecord
import android.health.connect.datatypes.ExerciseSessionType
import android.health.connect.datatypes.HeartRateRecord
import android.health.connect.datatypes.HeartRateVariabilityRmssdRecord
import android.health.connect.datatypes.OxygenSaturationRecord
import android.health.connect.datatypes.Record
import android.health.connect.datatypes.RespiratoryRateRecord
import android.health.connect.datatypes.RestingHeartRateRecord
import android.health.connect.datatypes.SleepSessionRecord
import android.health.connect.datatypes.StepsRecord
import android.os.Build
import android.os.OutcomeReceiver
import androidx.annotation.RequiresApi
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.Period
import java.time.ZoneId
import java.util.concurrent.Executor
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlin.math.roundToInt
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

/**
 * Steps, pulse and sleep by day, out of Health Connect, where the app of nearly any watch puts them. They are kept on
 * this phone and shared with the linked PC, which answers with what it read from a watch itself. The shape of a day is
 * the one in the desktop's fitness.cjs.
 */
object Fitness {
    val PERMISSIONS = arrayOf("STEPS", "DISTANCE", "ACTIVE_CALORIES_BURNED", "HEART_RATE", "RESTING_HEART_RATE", "SLEEP", "OXYGEN_SATURATION", "HEART_RATE_VARIABILITY", "RESPIRATORY_RATE", "EXERCISE").map { "android.permission.health.READ_$it" }.toTypedArray()
    /** Asked for on its own, once the others are there: Android refuses it before. */
    const val BEHIND = "android.permission.health.READ_HEALTH_DATA_IN_BACKGROUND"
    /** What Android gave from before the day it was first asked. Newer versions only. */
    const val HISTORY = "android.permission.health.READ_HEALTH_DATA_HISTORY"
    private const val DAYS = 14L
    private const val MONTH = 30L
    private const val FRESH = 5 * 60_000L

    private fun prefs(c: Context) = c.getSharedPreferences("fitness", Context.MODE_PRIVATE)
    private fun has(c: Context, permission: String) = c.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED

    /** Health Connect is part of Android since version 14. */
    @SuppressLint("NewApi")
    fun available(c: Context) = Build.VERSION.SDK_INT >= 34 && c.getSystemService(HealthConnectManager::class.java) != null
    fun allowed(c: Context) = available(c) && PERMISSIONS.any { has(c, it) }
    fun behind(c: Context) = allowed(c) && has(c, BEHIND)
    /** Older days go to the PC, which keeps them. Null when this phone cannot give them. */
    fun older(c: Context): Boolean? = if (!allowed(c) || !hasPc(c) || runCatching { c.packageManager.getPermissionInfo(HISTORY, 0) }.isFailure) null else has(c, HISTORY)
    fun declined(c: Context) = prefs(c).getBoolean("no", false)
    fun decline(c: Context) = prefs(c).edit().putBoolean("no", true).apply()

    fun goal(c: Context) = prefs(c).getInt("goal", 8000)
    fun setGoal(c: Context, steps: Int) = prefs(c).edit().putInt("goal", steps.coerceIn(1000, 60000)).putBoolean("goalNew", true).apply()

    private fun kept(c: Context, key: String) = runCatching { JSONObject(prefs(c).getString(key, "{}")!!) }.getOrDefault(JSONObject())

    /** The best of the phone and the PC for one day, or null when neither has anything. */
    fun day(c: Context, date: LocalDate): JSONObject? {
        val mine = kept(c, "phone").optJSONObject(date.toString()); val pc = kept(c, "pc").optJSONObject(date.toString())
        if (mine == null || pc == null) return (mine ?: pc)?.also(::napApart)
        val out = JSONObject(pc.toString())
        mine.keys().forEach { key ->
            val here = mine.get(key); val there = out.opt(key)
            out.put(key, when {
                there == null -> here
                here is Int && there is Number -> if (key in listOf("spo2", "stress", "hrv", "breath")) there else maxOf(here, there.toInt())
                key == "hours" && mine.optInt("steps") > pc.optInt("steps") -> here
                key == "sleep" && (here as JSONObject).optInt("minutes") > (there as JSONObject).optInt("minutes") -> here
                key == "pulse" && (here as JSONArray).length() > (there as JSONArray).length() -> here
                key == "hr" && here is JSONObject && there is JSONObject -> JSONObject(here.toString()).also { all -> there.keys().forEach { all.put(it, there.get(it)) } }
                else -> there
            })
        }
        return out.also(::napApart)
    }
    /** Under three hours, begun in the day: a nap, not the night. The desktop's fitness.cjs has the same rule. */
    private fun napApart(day: JSONObject) {
        val s = day.optJSONObject("sleep") ?: return
        if (s.optInt("minutes") < 180 && Instant.ofEpochMilli(s.optLong("start")).atZone(ZoneId.systemDefault()).hour in 9..19) { day.remove("sleep"); if (!day.has("nap")) day.put("nap", s) }
    }
    /** What the PC made of today and of the weeks before. Its plan is about the hours ahead, so an old one is left out. */
    fun plan(c: Context): JSONObject? = kept(c, "rest").optJSONObject("plan")?.takeIf { kept(c, "rest").optString("date") == LocalDate.now().toString() && System.currentTimeMillis() - prefs(c).getLong("restAt", 0) < 2 * 3600_000L }
    fun moments(c: Context): List<JSONObject> = kept(c, "rest").optJSONArray("moments")?.let { all -> List(all.length()) { all.getJSONObject(it) } }.orEmpty()
    /** One number a day for the months the phone itself does not hold, by the names in [Measured.key]. Nothing is 0. */
    fun squares(c: Context): (String, LocalDate) -> Int {
        val sent = kept(c, "rest").optJSONObject("squares") ?: JSONObject()
        val start = sent.optString("from").takeIf { it.isNotBlank() }?.let(LocalDate::parse) ?: return { _, _ -> 0 }
        return { key, on -> sent.optJSONArray(key)?.optInt(java.time.temporal.ChronoUnit.DAYS.between(start, on).toInt()) ?: 0 }
    }
    fun any(c: Context) = kept(c, "phone").length() + kept(c, "pc").length() > 0

    /** Reads the last two weeks and trades them with the PC. True when something may look different now. */
    suspend fun refresh(c: Context, force: Boolean = false): Boolean = withContext(Dispatchers.IO) {
        val now = System.currentTimeMillis(); val p = prefs(c)
        if (!force && now - p.getLong("read", 0) < FRESH) return@withContext false
        val linked = hasPc(c)
        if (!allowed(c) && !linked) return@withContext false
        p.edit().putLong("read", now).apply()
        if (allowed(c) && Build.VERSION.SDK_INT >= 34) {
            val all = kept(c, "phone"); val today = LocalDate.now()
            val fresh = Reader(c).days(today.minusDays((if (all.length() < DAYS) MONTH else DAYS) - 1), today); val oldest = LocalDate.now().minusDays(60).toString()
            fresh.keys().forEach { all.put(it, fresh.get(it)) }
            all.keys().asSequence().filter { it < oldest }.toList().forEach { all.remove(it) }
            p.edit().putString("phone", all.toString()).apply()
        }
        if (linked) runCatching {
            val body = JSONObject().put("days", if (allowed(c)) kept(c, "phone") else JSONObject())
            if (p.getBoolean("goalNew", false)) body.put("goal", goal(c))
            HealthAlerts.tell(c, body)
            val r = LanLink(c).desk("health", body); val pc = JSONObject()
            r.optJSONArray("days")?.let { days -> for (i in 0 until days.length()) days.getJSONObject(i).let { pc.put(it.getString("date"), it) } }
            p.edit().putString("pc", pc.toString()).putString("rest", (r.optJSONObject("today") ?: JSONObject()).toString()).putLong("restAt", now).putInt("goal", r.optInt("goal", goal(c))).putBoolean("goalNew", false).apply()
            keepWatch(c, r)
            HealthAlerts.hear(c, r)
            if (Build.VERSION.SDK_INT >= 34 && has(c, HISTORY)) bringOlder(c)
        }
        true
    }

    /** The watch the PC reads, as `name` and `away`, or null when it reads none. */
    fun watch(c: Context): JSONObject? = if (hasPc(c)) kept(c, "watch").takeIf { it.has("name") } else null
    private fun keepWatch(c: Context, r: JSONObject) = prefs(c).edit().putString("watch", (r.optJSONObject("watch") ?: JSONObject()).toString()).apply()
    /** Takes the watch back from the PC, or lets the PC read it again. */
    suspend fun share(c: Context, on: Boolean) = withContext(Dispatchers.IO) { keepWatch(c, LanLink(c).desk("health/watch", JSONObject().put("on", on))) }

    /** Once, month by month back from what the phone keeps, until four months in a row are empty. */
    @RequiresApi(34)
    private suspend fun bringOlder(c: Context) {
        val p = prefs(c)
        while (p.getInt("olderEmpty", 0) < 4) {
            val to = p.getString("olderTo", null)?.let(LocalDate::parse) ?: LocalDate.now().minusDays(MONTH)
            val days = Reader(c).days(to.minusDays(MONTH - 1), to)
            if (days.length() > 0) LanLink(c).desk("health", JSONObject().put("days", days))
            p.edit().putString("olderTo", to.minusDays(MONTH).toString()).putInt("olderEmpty", if (days.length() > 0) 0 else p.getInt("olderEmpty", 0) + 1).apply()
        }
    }

    fun ofPermission(record: String, c: Context) = has(c, "android.permission.health.READ_$record")

    @RequiresApi(34)
    private class Reader(private val c: Context) {
        private val health = c.getSystemService(HealthConnectManager::class.java)
        private val zone = ZoneId.systemDefault()
        private val here = Executor { it.run() }

        private suspend fun <T : Any> ask(call: (OutcomeReceiver<T, HealthConnectException>) -> Unit): T = suspendCancellableCoroutine { next ->
            call(object : OutcomeReceiver<T, HealthConnectException> {
                override fun onResult(result: T) { if (next.isActive) next.resume(result) }
                override fun onError(error: HealthConnectException) { if (next.isActive) next.resumeWithException(error) }
            })
        }
        private fun <T : Any> sum(from: LocalDate, to: LocalDate, what: List<AggregationType<T>>) =
            AggregateRecordsRequest.Builder<T>(LocalTimeRangeFilter.Builder().setStartTime(from.atStartOfDay()).setEndTime(minOf(LocalDateTime.now(), to.plusDays(1).atStartOfDay())).build()).apply { what.forEach { addAggregationType(it) } }.build()
        private suspend fun <T : Any> byDay(from: LocalDate, to: LocalDate, what: List<AggregationType<T>>): List<AggregateRecordsGroupedByPeriodResponse<T>> =
            ask { health.aggregateGroupByPeriod(sum(from, to, what), Period.ofDays(1), here, it) }
        private suspend fun <T : Any> bySlice(from: LocalDate, to: LocalDate, long: Duration, what: AggregationType<T>): List<AggregateRecordsGroupedByDurationResponse<T>> =
            ask { health.aggregateGroupByDuration(sum(from, to, listOf(what)), long, here, it) }
        private suspend fun <T : Record> records(kind: Class<T>, from: LocalDate, to: LocalDate): List<T> {
            val time = TimeInstantRangeFilter.Builder().setStartTime(from.atStartOfDay(zone).toInstant()).setEndTime(minOf(Instant.now(), to.plusDays(1).atStartOfDay(zone).toInstant())).build()
            val all = ArrayList<T>(); var page = -1L
            // Oldest first is the order Android has by itself, and it refuses one next to a page.
            do {
                val r = ask<ReadRecordsResponse<T>> { health.readRecords(ReadRecordsRequestUsingFilters.Builder(kind).setTimeRangeFilter(time).setPageSize(1000).apply { if (page >= 0) setPageToken(page) }.build(), here, it) }
                all += r.records; page = r.nextPageToken
            } while (page >= 0 && all.size < 20_000)
            return all
        }

        /** What one kind cannot give is left out; the others still count. */
        private suspend fun part(permission: String, read: suspend () -> Unit) { if (ofPermission(permission, c)) runCatching { read() } }

        suspend fun days(from: LocalDate, to: LocalDate): JSONObject {
            val out = JSONObject()
            fun day(d: LocalDate): JSONObject = out.optJSONObject(d.toString()) ?: JSONObject().also { out.put(d.toString(), it) }
            fun JSONObject.within(key: String) = optJSONObject(key) ?: JSONObject().also { put(key, it) }
            part("STEPS") {
                byDay(from, to, listOf(StepsRecord.STEPS_COUNT_TOTAL)).forEach { r -> r.get(StepsRecord.STEPS_COUNT_TOTAL)?.let { day(r.startTime.toLocalDate()).put("steps", it.toInt()) } }
                bySlice(from, to, Duration.ofHours(1), StepsRecord.STEPS_COUNT_TOTAL).forEach { r ->
                    val n = r.get(StepsRecord.STEPS_COUNT_TOTAL) ?: return@forEach; val at = r.startTime.atZone(zone); val d = day(at.toLocalDate())
                    val hours = d.optJSONArray("hours") ?: JSONArray(IntArray(24)).also { d.put("hours", it) }
                    hours.put(at.hour, n.toInt())
                }
            }
            part("DISTANCE") { byDay(from, to, listOf(DistanceRecord.DISTANCE_TOTAL)).forEach { r -> r.get(DistanceRecord.DISTANCE_TOTAL)?.let { day(r.startTime.toLocalDate()).put("meters", it.inMeters.roundToInt()) } } }
            // Android counts energy in small calories.
            part("ACTIVE_CALORIES_BURNED") { byDay(from, to, listOf(ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL)).forEach { r -> r.get(ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL)?.let { day(r.startTime.toLocalDate()).put("kcal", (it.inCalories / 1000).roundToInt()) } } }
            part("HEART_RATE") {
                byDay(from, to, listOf(HeartRateRecord.BPM_MIN, HeartRateRecord.BPM_MAX, HeartRateRecord.BPM_AVG)).forEach { r ->
                    val low = r.get(HeartRateRecord.BPM_MIN) ?: return@forEach
                    day(r.startTime.toLocalDate()).within("hr").put("min", low.toInt()).put("max", r.get(HeartRateRecord.BPM_MAX)?.toInt()).put("avg", r.get(HeartRateRecord.BPM_AVG)?.toInt())
                }
                bySlice(from, to, Duration.ofMinutes(30), HeartRateRecord.BPM_AVG).forEach { r ->
                    val n = r.get(HeartRateRecord.BPM_AVG) ?: return@forEach; val at = r.startTime.atZone(zone); val d = day(at.toLocalDate())
                    (d.optJSONArray("pulse") ?: JSONArray().also { d.put("pulse", it) }).put(JSONArray().put(at.hour * 60 + at.minute).put(n.toInt()))
                }
                if (to == LocalDate.now()) records(HeartRateRecord::class.java, to, to).flatMap { it.samples }.maxByOrNull { it.time }?.let { day(LocalDate.now()).within("hr").put("last", it.beatsPerMinute.toInt()) }
            }
            part("RESTING_HEART_RATE") { byDay(from, to, listOf(RestingHeartRateRecord.BPM_AVG)).forEach { r -> r.get(RestingHeartRateRecord.BPM_AVG)?.let { day(r.startTime.toLocalDate()).within("hr").put("rest", it.toInt()) } } }
            part("OXYGEN_SATURATION") { records(OxygenSaturationRecord::class.java, from, to).forEach { day(it.time.atZone(zone).toLocalDate()).put("spo2", it.percentage.value.roundToInt()) } }
            // Both are taken through the night, so a day gets their middle.
            part("HEART_RATE_VARIABILITY") { records(HeartRateVariabilityRmssdRecord::class.java, from, to).groupBy { it.time.atZone(zone).toLocalDate() }.forEach { (d, all) -> day(d).put("hrv", all.map { it.heartRateVariabilityMillis }.average().roundToInt()) } }
            part("RESPIRATORY_RATE") { records(RespiratoryRateRecord::class.java, from, to).groupBy { it.time.atZone(zone).toLocalDate() }.forEach { (d, all) -> day(d).put("breath", all.map { it.rate }.average().roundToInt()) } }
            // A night belongs to the morning it ends on. The longest sleep of a day is the night, not a nap.
            part("SLEEP") {
                records(SleepSessionRecord::class.java, from.minusDays(1), to).map { night(it) }.sortedBy { it.optInt("minutes") }.forEach { n ->
                    val d = Instant.ofEpochMilli(n.getLong("end")).atZone(zone).toLocalDate()
                    if (d in from..to) day(d).put("sleep", n)
                }
            }
            part("EXERCISE") {
                records(ExerciseSessionRecord::class.java, from, to).forEach { r ->
                    val d = day(r.startTime.atZone(zone).toLocalDate()); val all = d.optJSONArray("workouts") ?: JSONArray().also { d.put("workouts", it) }
                    all.put(JSONObject().put("at", r.startTime.toEpochMilli()).put("minutes", Duration.between(r.startTime, r.endTime).toMinutes().toInt()).put("name", r.title?.toString()?.takeIf { it.isNotBlank() } ?: sport(r.exerciseType)))
                }
            }
            out.keys().asSequence().toList().filter { out.getJSONObject(it).length() == 0 }.forEach { out.remove(it) }
            return out
        }

        private fun night(r: SleepSessionRecord): JSONObject {
            val sum = HashMap<String, Long>(); val parts = JSONArray()
            r.stages.sortedBy { it.startTime }.forEach { s ->
                val kind = when (s.type) {
                    SleepSessionRecord.StageType.STAGE_TYPE_SLEEPING_DEEP -> "deep"
                    SleepSessionRecord.StageType.STAGE_TYPE_SLEEPING_REM -> "rem"
                    SleepSessionRecord.StageType.STAGE_TYPE_SLEEPING, SleepSessionRecord.StageType.STAGE_TYPE_SLEEPING_LIGHT -> "light"
                    SleepSessionRecord.StageType.STAGE_TYPE_AWAKE, SleepSessionRecord.StageType.STAGE_TYPE_AWAKE_IN_BED, SleepSessionRecord.StageType.STAGE_TYPE_AWAKE_OUT_OF_BED -> "awake"
                    else -> return@forEach
                }
                sum.merge(kind, Duration.between(s.startTime, s.endTime).toMinutes(), Long::plus)
                parts.put(JSONArray().put(kind).put(s.startTime.toEpochMilli()).put(s.endTime.toEpochMilli()))
            }
            val slept = listOf("deep", "rem", "light").sumOf { sum[it] ?: 0L }.takeIf { it > 0 } ?: Duration.between(r.startTime, r.endTime).toMinutes()
            return JSONObject().put("start", r.startTime.toEpochMilli()).put("end", r.endTime.toEpochMilli()).put("minutes", slept.toInt()).also { n ->
                sum.forEach { (k, v) -> n.put(k, v.toInt()) }
                if (parts.length() > 0) n.put("stages", parts)
            }
        }

        private fun sport(type: Int) = when (type) {
            ExerciseSessionType.EXERCISE_SESSION_TYPE_WALKING -> "Walk"
            ExerciseSessionType.EXERCISE_SESSION_TYPE_RUNNING, ExerciseSessionType.EXERCISE_SESSION_TYPE_RUNNING_TREADMILL -> "Run"
            ExerciseSessionType.EXERCISE_SESSION_TYPE_BIKING, ExerciseSessionType.EXERCISE_SESSION_TYPE_BIKING_STATIONARY -> "Ride"
            ExerciseSessionType.EXERCISE_SESSION_TYPE_HIKING -> "Hike"
            ExerciseSessionType.EXERCISE_SESSION_TYPE_STRENGTH_TRAINING, ExerciseSessionType.EXERCISE_SESSION_TYPE_WEIGHTLIFTING -> "Strength"
            ExerciseSessionType.EXERCISE_SESSION_TYPE_YOGA -> "Yoga"
            ExerciseSessionType.EXERCISE_SESSION_TYPE_SWIMMING_POOL, ExerciseSessionType.EXERCISE_SESSION_TYPE_SWIMMING_OPEN_WATER -> "Swim"
            ExerciseSessionType.EXERCISE_SESSION_TYPE_BADMINTON -> "Badminton"
            ExerciseSessionType.EXERCISE_SESSION_TYPE_CRICKET -> "Cricket"
            ExerciseSessionType.EXERCISE_SESSION_TYPE_SOCCER -> "Football"
            else -> "Workout"
        }
    }

    fun number(n: Int): String = "%,d".format(n)
    fun long(min: Int): String = if (min >= 60) "${min / 60}h" + (if (min % 60 > 0) " ${min % 60}m" else "") else "${min}m"
    fun far(m: Int): String = if (m >= 1000) "%.1f km".format(m / 1000f) else "$m m"
}
