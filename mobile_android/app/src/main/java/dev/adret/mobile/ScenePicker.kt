package dev.adret.mobile

import android.app.DatePickerDialog
import android.graphics.Color
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.HorizontalScrollView
import android.widget.LinearLayout
import java.time.LocalDate
import java.time.format.DateTimeFormatter

private const val MATCH = ViewGroup.LayoutParams.MATCH_PARENT
private const val WRAP = ViewGroup.LayoutParams.WRAP_CONTENT

/** One picture with its name under it. A null key stands for "fits my day". */
internal fun MainActivity.sceneTile(key: String?, on: Boolean, width: Int, height: Int, hour: Float, run: () -> Unit): View = LinearLayout(this).apply {
    orientation = LinearLayout.VERTICAL
    gravity = Gravity.CENTER_HORIZONTAL
    val name = if (key == null) "Fits my day" else Scenes.get(context, key).name
    addView(FrameLayout(context).apply {
        setPadding(dp(3), dp(3), dp(3), dp(3))
        if (on) background = rounded(Color.TRANSPARENT, dp(17), Color.TRANSPARENT).apply { setStroke(dp(2), accent) }
        addView(DayScene(context, 14, false).apply { scene = key ?: Scenes.automatic(context, LocalDate.now()); this.hour = hour; lively = false; climbTo(.7f, false) }, FrameLayout.LayoutParams(MATCH, MATCH))
        if (key == null) addView(label("↻", 16f, Color.WHITE, true).apply { gravity = Gravity.CENTER; background = rounded(0x990A1230.toInt(), dp(12), Color.TRANSPARENT) }, FrameLayout.LayoutParams(dp(24), dp(24), Gravity.TOP or Gravity.END).apply { setMargins(0, dp(5), dp(5), 0) })
    }, LinearLayout.LayoutParams(width, height))
    addView(label(name, 12.5f, if (on) accent else muted, on).apply { gravity = Gravity.CENTER; maxLines = 1; setPadding(0, dp(4), 0, 0) }, LinearLayout.LayoutParams(width, WRAP))
    contentDescription = name
    isSelected = on
    role(); pressable(.96f)
    setOnClickListener { hapticTap(this); run() }
}

/** The scenery of this phone: which picture, holidays, own days. */
internal fun MainActivity.openScenePicker(changed: () -> Unit) {
    val sheet = openSheet("Scenery") { changed() }
    sheet.head.addView(label("Scenery", 20f, textColor, true).apply { setPadding(0, 0, 0, dp(12)) })
    val short = DateTimeFormatter.ofPattern("d MMM")
    val now = java.time.LocalTime.now().let { it.hour + it.minute / 60f }
    fun draw() {
        val box = sheet.body
        box.removeAllViews()
        val each = (resources.displayMetrics.widthPixels.coerceAtMost(dp(560)) - dp(40) - dp(16)) / 3
        val keys = listOf<String?>(null) + Scenes.everyday(this)
        keys.chunked(3).forEach { row ->
            box.addView(LinearLayout(this).apply {
                setPadding(0, 0, 0, dp(10))
                row.forEachIndexed { i, key -> addView(sceneTile(key, Scenes.one(context) == key, each, dp(82), now) { Scenes.setOne(context, key); draw() }, LinearLayout.LayoutParams(each, WRAP).also { if (i > 0) it.marginStart = dp(8) }) }
            })
        }
        box.addView(toggleRow("Holidays and occasions", "", Scenes.flag(this, "occasions")) { Scenes.setFlag(this, "occasions", it) })
        box.addView(toggleRow("Match the timer to the task", "", Scenes.flag(this, "tasks")) { Scenes.setFlag(this, "tasks", it) })
        box.addView(label("Your days", 15f, textColor, true).apply { setPadding(0, dp(14), 0, dp(4)) })
        Scenes.own(this).forEach { day ->
            box.addView(LinearLayout(this).apply {
                gravity = Gravity.CENTER_VERTICAL
                minimumHeight = dp(52)
                addView(label("${day.name}, ${LocalDate.parse("2024-${day.date}").format(short)}", 14.5f, textColor, false), LinearLayout.LayoutParams(0, WRAP, 1f))
                addView(label("Remove", 14f, accent, true).apply { setPadding(dp(12), dp(14), 0, dp(14)); role(); setOnClickListener { hapticTap(this); Scenes.setOwn(context, Scenes.own(context) - Scenes.own(context).filter { it.name == day.name && it.date == day.date }.toSet()); draw() } })
            })
        }
        box.addView(quietButton("Add a day") { addDay { draw() } }.fullWidth())
        box.addView(space(12))
    }
    draw()
    sheet.show()
}

private fun MainActivity.addDay(done: () -> Unit) {
    val today = LocalDate.now()
    DatePickerDialog(this, { _, _, m, d ->
        val date = "%02d-%02d".format(m + 1, d)
        var scene = "birthday"
        val field = input("Asha’s birthday")
        val strip = LinearLayout(this)
        fun draw() {
            strip.removeAllViews()
            (Scenes.festive(this) + Scenes.everyday(this)).sortedBy { it != "birthday" }.forEach { key -> strip.addView(sceneTile(key, key == scene, dp(104), dp(76), 18.3f) { scene = key; draw() }, LinearLayout.LayoutParams(dp(104), WRAP).also { it.marginEnd = dp(8) }) }
        }
        draw()
        android.app.AlertDialog.Builder(this).setTitle("Your day").setView(LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(10), dp(20), 0)
            addView(field)
            addView(space(14))
            addView(HorizontalScrollView(context).apply { isHorizontalScrollBarEnabled = false; addView(strip) })
        }).setNegativeButton("Cancel", null).setPositiveButton("Add") { _, _ ->
            Scenes.setOwn(this, (Scenes.own(this) + Scenes.Day(field.text.toString().trim().ifEmpty { "Your day" }.take(40), date, scene)).takeLast(30)); done()
        }.show()
    }, today.year, today.monthValue - 1, today.dayOfMonth).show()
}
