package dev.adret.mobile

import android.app.TimePickerDialog
import android.graphics.Color
import android.graphics.Typeface
import android.net.Uri
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.format.TextStyle
import java.util.Locale

private const val MATCH = ViewGroup.LayoutParams.MATCH_PARENT
private const val WRAP = ViewGroup.LayoutParams.WRAP_CONTENT

/** A new alarm or one that is there already. `now` is what the sheet shows, so it can close for the PIN and come back. */
internal fun MainActivity.openAlarm(saved: CustomAlarm?, now: CustomAlarm = saved ?: CustomAlarm("a${System.currentTimeMillis()}", "", "08:00")) {
    var alarm = now
    val title = if (saved == null) "New alarm" else "Edit alarm"
    val sheet = openSheet(title)
    val clock = label(alarm.hhmm, 40f, textColor, true).apply {
        letterSpacing = -0.02f; includeFontPadding = false
        gravity = Gravity.CENTER
        setPadding(dp(18), dp(14), dp(18), dp(14))
        background = rippleRounded(panel2, dp(16), Color.TRANSPARENT)
        contentDescription = "Rings at ${alarm.hhmm}"
        role()
        setOnClickListener {
            hapticTap(this)
            val (h, m) = alarm.hhmm.split(":").map { it.toIntOrNull() ?: 0 }
            TimePickerDialog(this@openAlarm, { _, hour, minute ->
                alarm = alarm.copy(hhmm = "%02d:%02d".format(hour, minute))
                text = alarm.hhmm; contentDescription = "Rings at ${alarm.hhmm}"
            }, h, m, true).show()
        }
    }
    val name = input("Name").apply {
        setText(alarm.label)
        inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
        onText { alarm = alarm.copy(label = it.trim().take(60)) }
    }
    sheet.head.addView(label(title, 17f, textColor, true).apply { setPadding(0, dp(4), 0, dp(12)) })
    sheet.body.addView(clock, LinearLayout.LayoutParams(MATCH, WRAP))
    sheet.body.addView(space(10))
    sheet.body.addView(name, LinearLayout.LayoutParams(MATCH, WRAP))
    sheet.body.addView(space(14))

    val said = label("", 13.5f, muted, false).apply { setPadding(0, dp(8), 0, dp(4)) }
    val week = LinearLayout(this)
    fun drawDays() {
        week.removeAllViews()
        DayOfWeek.values().forEach { d ->
            val on = d.value in alarm.days
            week.addView(FrameLayout(this).apply {
                addView(label(d.getDisplayName(TextStyle.NARROW, Locale.getDefault()), 14f, if (on) bg else textColor, on).apply {
                    gravity = Gravity.CENTER; includeFontPadding = false
                    background = rounded(if (on) accent else panel2, dp(20), Color.TRANSPARENT)
                }.fits(1.2f), FrameLayout.LayoutParams(dp(40), dp(40), Gravity.CENTER))
                contentDescription = d.getDisplayName(TextStyle.FULL, Locale.getDefault())
                isSelected = on
                role()
                setOnClickListener {
                    hapticTap(this)
                    alarm = alarm.copy(days = if (on) alarm.days - d.value else (alarm.days + d.value).sorted())
                    drawDays()
                }
            }, LinearLayout.LayoutParams(0, dp(48), 1f))
        }
        said.text = RoutineAlarmScheduler.describeDays(alarm).replaceFirstChar { it.uppercase() }
    }
    drawDays()
    sheet.body.addView(week, LinearLayout.LayoutParams(MATCH, WRAP))
    sheet.body.addView(said)

    val sound = label("", 14f, muted, false).apply { gravity = Gravity.END; maxLines = 1; ellipsize = android.text.TextUtils.TruncateAt.END }
    fun uri() = alarm.soundUri?.let { runCatching { Uri.parse(it) }.getOrNull() }
    fun drawSound() { sound.text = uri()?.let { ringtoneTitle(it) } ?: "Same as wake" }
    drawSound()
    sheet.body.addView(LinearLayout(this).apply {
        gravity = Gravity.CENTER_VERTICAL
        minimumHeight = dp(56)
        addView(label("Sound", 14f, textColor, false).apply { setPadding(0, 0, dp(16), 0) })
        addView(sound, LinearLayout.LayoutParams(0, WRAP, 1f))
        role()
        setOnClickListener { hapticTap(this); pickSound(uri()) { picked, _ -> alarm = alarm.copy(soundUri = picked?.toString()); drawSound() } }
    })
    sheet.body.addView(toggleRow("Ring once", "", alarm.once) { alarm = alarm.copy(once = it); drawDays() })
    sheet.body.addView(toggleRow("Needs a PIN to stop", "", alarm.hard) { on ->
        alarm = alarm.copy(hard = on)
        // The PIN is chosen in a sheet of its own; this one comes back as it was.
        if (on && store.alarmPinHash == null) chooseAlarmPin { ok -> openAlarm(saved, alarm.copy(hard = ok)) }
    })

    sheet.foot.addView(LinearLayout(this).apply {
        gravity = Gravity.CENTER_VERTICAL
        setPadding(0, dp(4), 0, dp(12))
        if (saved != null) addView(linkText("Delete", red) { sheet.close(); dropAlarm(saved) }.apply { setPadding(0, dp(12), dp(12), dp(12)) })
        addView(View(context), LinearLayout.LayoutParams(0, 1, 1f))
        addView(actionButton("Save") {
            val done = alarm.copy(label = alarm.label.ifBlank { "Alarm" }, enabled = true)
            sheet.close()
            keepAlarm(done)
            cheers.show("${done.label} at ${done.hhmm}", "", RoutineAlarmScheduler.describeDays(done).replaceFirstChar { it.uppercase() }, accent)
        })
    })
    sheet.show()
}

private fun MainActivity.keepAlarm(a: CustomAlarm) {
    store.upsertAlarm(a)
    if (a.enabled) RoutineAlarmScheduler.scheduleCustom(this, a)
    renderScheduleControls()
}

/** Takes the schedule, a waiting snooze and a ringing alarm along. */
internal fun MainActivity.dropAlarm(a: CustomAlarm) {
    RoutineAlarmScheduler.cancelCustom(this, a.id)
    store.removeAlarm(a.id)
    renderScheduleControls()
    cheers.show("Deleted", "", a.label, red) { keepAlarm(a) }
}

/** Two matching entries. `then` hears whether there is a PIN now. */
internal fun MainActivity.chooseAlarmPin(then: (Boolean) -> Unit = {}) {
    fun left(ok: Boolean) { contentFrame.post { then(ok) } }
    journalTab.ask("Choose an alarm PIN", "4 to 8 digits", "Next", true, "Pick one you can't type half asleep.", gaveUp = { left(false) }) { pin ->
        if (!pin.matches(Regex("\\d{4,8}"))) "Use 4 to 8 digits."
        else {
            contentFrame.post {
                journalTab.ask("Repeat the PIN", "The same digits", "Save", true, gaveUp = { left(false) }) { again ->
                    if (again != pin) "Those are different."
                    else { store.setAlarmPin(pin); renderScheduleControls(); left(true); null }
                }
            }
            null
        }
    }
}

/** Hours without the phone, asked about by a notification. */
internal fun MainActivity.askAboutTime(from: Long, to: Long) {
    val span = "${FocusDesk.clockTime(from)} to ${FocusDesk.clockTime(to)}"
    val sheet = openSheet("What did you do?")
    sheet.head.addView(label("$span away from the phone", 17f, textColor, true).apply { setPadding(0, dp(4), 0, dp(12)) })
    val what = input("What was it?").apply { inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES }
    sheet.body.addView(what)
    var kind = "leisure"
    val kinds = LinearLayout(this).apply { setPadding(0, dp(10), 0, 0) }
    fun draw() {
        kinds.removeAllViews()
        listOf("productive" to "Work", "leisure" to "Leisure", "rest" to "Rest").forEach { (k, t) -> kinds.addView(segment(t, kind == k) { kind = k; draw() }) }
    }
    draw()
    sheet.body.addView(kinds)
    sheet.foot.addView(LinearLayout(this).apply {
        gravity = Gravity.END
        setPadding(0, dp(4), 0, dp(12))
        addView(actionButton("Save") {
            val name = what.text.toString().trim().ifBlank { "Away from screens" }
            sheet.close()
            runTask("") {
                client().pushWellbeing(listOf(WellbeingSession(
                    date = LocalDate.now().toString(), packageName = "manual.log.${from / 60000}", appName = name, category = kind,
                    startedAt = Instant.ofEpochMilli(from).toString(), endedAt = Instant.ofEpochMilli(to).toString(), minutes = (to - from) / 60_000.0,
                )), store.deviceId)
                cheers.show("Saved", "", "$name, $span", green)
            }
        })
    })
    sheet.show()
    focusAndType(what)
}

/**
 * The screen while an alarm rings: the mountain, the time, and the way to stop it.
 * `act` hands the choice to the ringing service.
 */
internal fun MainActivity.ringingScreen(kind: String, act: (action: String, said: String, pinOk: Boolean) -> Unit): View {
    val sleep = kind == "sleep_reminder"
    val custom = if (kind.startsWith(RoutineAlarmScheduler.CUSTOM_PREFIX)) store.alarmById(kind.removePrefix(RoutineAlarmScheduler.CUSTOM_PREFIX)) else null
    val panel = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.BOTTOM }
    fun button(text: String, main: Boolean, run: () -> Unit) = label(text, 15f, if (main) 0xFF101A38.toInt() else Color.WHITE, true).apply {
        gravity = Gravity.CENTER; minHeight = dp(54)
        setPadding(dp(8), dp(12), dp(8), dp(12))
        background = rippleRounded(if (main) Color.WHITE else 0x6B0A1230, dp(16), if (main) Color.TRANSPARENT else 0x7A8FB0E0)
        role()
        setOnClickListener { hapticTap(this); run() }
    }
    panel.addView(android.widget.TextClock(this).apply {
        format24Hour = "HH:mm"; format12Hour = "HH:mm"
        setTextColor(Color.WHITE)
        textSize = 68f
        letterSpacing = -0.03f
        includeFontPadding = false
        typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
    })
    panel.addView(label(custom?.label ?: if (sleep) "Time to wind down" else "Good morning", 18f, Color.WHITE, false).apply { setPadding(0, dp(6), 0, dp(26)) })
    if (custom?.hard == true) {
        // The PIN is the only way out: no snooze, no dismiss.
        val under = label("Needs your PIN to stop", 14f, 0xFFD3DBEA.toInt(), false).apply { setPadding(dp(2), dp(8), 0, dp(14)); accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE }
        val pin = input("Alarm PIN").apply {
            inputType = InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_VARIATION_PASSWORD
            typeface = Typeface.create("sans-serif", Typeface.NORMAL)
            setTextColor(Color.WHITE); setHintTextColor(0xFFB4BECA.toInt())
            minHeight = dp(54); textSize = 20f
            onFocusChangeListener = null
            background = rounded(0x8C0A1230.toInt(), dp(16), 0x7A8FB0E0)
        }
        fun stop() {
            if (store.checkAlarmPin(pin.text.toString().trim())) act(AlarmRingService.ACTION_DISMISS, "Alarm stopped.", true)
            else { pin.setText(""); under.text = "That is not the PIN"; under.setTextColor(0xFFEDB4AE.toInt()); hapticPress(pin) }
        }
        pin.setOnEditorActionListener { _, _, _ -> stop(); true }
        panel.addView(pin, LinearLayout.LayoutParams(MATCH, WRAP))
        panel.addView(under)
        panel.addView(button("Stop the alarm", true) { stop() }, LinearLayout.LayoutParams(MATCH, WRAP))
    } else {
        val wait = store.snoozeMinutes
        panel.addView(button(if (custom != null) "Stop" else if (sleep) "Going to bed" else "I'm awake", true) {
            if (custom != null) act(AlarmRingService.ACTION_DISMISS, "${custom.label} stopped.", false)
            else act(AlarmRingService.ACTION_AWAKE, if (sleep) "Good night." else "Good morning.", false)
        }, LinearLayout.LayoutParams(MATCH, WRAP))
        panel.addView(LinearLayout(this).apply {
            setPadding(0, dp(10), 0, 0)
            addView(button("Snooze $wait min", false) { act(AlarmRingService.ACTION_SNOOZE, "Rings again in $wait min.", false) }.fits(1.25f), LinearLayout.LayoutParams(0, MATCH, 1f))
            if (custom == null) addView(button("Dismiss", false) { act(AlarmRingService.ACTION_DISMISS, "Alarm dismissed.", false) }.fits(1.25f), LinearLayout.LayoutParams(0, MATCH, 1f).also { it.marginStart = dp(10) })
        })
    }
    val scene = SummitView(this, if (custom != null) .5f else if (sleep) 1f else .08f, breathing = sleep)
    panel.addOnLayoutChangeListener { v, _, _, _, _, _, _, _, _ -> scene.wordsTop = v.top + ((v as ViewGroup).getChildAt(0) as TextView).top }
    return FrameLayout(this).apply {
        isClickable = true // nothing underneath can be touched
        addView(scene, FrameLayout.LayoutParams(MATCH, MATCH))
        addView(ScrollView(context).apply {
            isFillViewport = true; isVerticalScrollBarEnabled = false
            addView(panel, FrameLayout.LayoutParams(MATCH, MATCH))
        }, FrameLayout.LayoutParams(MATCH, MATCH))
        ViewCompat.setOnApplyWindowInsetsListener(this) { _, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val keys = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom
            panel.setPadding(bars.left + dp(26), bars.top + dp(26), bars.right + dp(26), maxOf(bars.bottom, keys) + dp(26))
            insets
        }
    }
}
