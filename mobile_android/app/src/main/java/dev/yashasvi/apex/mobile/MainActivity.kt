package dev.yashasvi.apex.mobile

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.graphics.drawable.Drawable
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.speech.RecognizerIntent
import android.text.InputType
import android.util.TypedValue
import android.view.Gravity
import android.view.HapticFeedbackConstants
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.animation.DecelerateInterpolator
import android.view.animation.OvershootInterpolator
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.PopupMenu
import android.widget.ScrollView
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.time.Instant
import java.util.Locale
import kotlin.math.roundToInt

class MainActivity : ComponentActivity() {
    companion object {
        const val EXTRA_FROM_ALARM = "from_alarm"
        const val EXTRA_GAP_START = "gap_start"
        const val EXTRA_GAP_END = "gap_end"
        const val EXTRA_OPEN_TAB = "open_tab"
        private const val FOCUS_POLL_MS = 12_000L // in-app focus banner refresh
    }

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private lateinit var store: ApexStore

    // ── shared chrome ────────────────────────────────────────────────────────
    private lateinit var statusText: TextView
    private lateinit var offlineText: TextView
    private lateinit var contentFrame: FrameLayout
    private val tabViews = HashMap<String, View>()
    private val navButtons = HashMap<String, TextView>()
    private val navMeta = LinkedHashMap<String, Pair<Int, String>>() // key -> icon drawable, title
    private lateinit var settingsButton: android.widget.ImageView
    private var navBar: View? = null
    private var currentTab = ""

    // ── Today tab ────────────────────────────────────────────────────────────
    private lateinit var focusBanner: LinearLayout
    private lateinit var focusBannerTitle: TextView
    private lateinit var focusBannerDetail: TextView
    private lateinit var planBox: LinearLayout
    private lateinit var dayScene: DayScene
    private lateinit var greetingText: TextView
    private lateinit var pointsToday: TextView
    private lateinit var planLeftText: TextView
    private lateinit var routineTiles: LinearLayout
    private lateinit var scheduleBox: LinearLayout
    private lateinit var quickCaptureInput: EditText
    private lateinit var remindersBox: LinearLayout
    private var currentRoutine: ApexRoutine? = null
    private var reminders: List<ApexReminder> = emptyList()
    private var notes: List<ApexNote> = emptyList()

    // ── Tasks tab ────────────────────────────────────────────────────────────
    private lateinit var taskAddInput: EditText
    private var taskFilterBar: LinearLayout? = null
    private var taskFilter = "open"
    private lateinit var taskListBox: LinearLayout
    private var pendingVoiceTodo = false
    private var tasks: List<ApexTask> = emptyList()

    // ── Notes tab ────────────────────────────────────────────────────────────
    private lateinit var noteTitleInput: EditText
    private lateinit var noteBodyInput: EditText
    private lateinit var noteSearchInput: EditText
    private lateinit var noteComposerRow: View
    private lateinit var noteEditorCard: LinearLayout
    private lateinit var notesListBox: LinearLayout
    private var editingNoteId: String? = null

    // ── Journal tab ──────────────────────────────────────────────────────────
    private lateinit var journal: JournalStore
    private val recorder by lazy { VoiceRecorder(this) }
    private lateinit var journalColumn: LinearLayout
    private var journalUnlocked = false
    private var journalDraft = ""
    private var journalAudio: java.io.File? = null
    private var journalAudioSeconds = 0
    private var pendingVoiceJournal = false
    private var player: android.media.MediaPlayer? = null
    private var playingFile: String? = null
    private lateinit var journalNudge: TextView
    private lateinit var alarmSummary: TextView
    private var comingFold: Fold? = null
    private var journalWriting = false
    private lateinit var progressBox: LinearLayout
    private lateinit var pointsSummary: TextView
    private lateinit var notifPrompt: LinearLayout
    private lateinit var screenTitle: TextView

    // ── Activity tab ─────────────────────────────────────────────────────────
    private lateinit var usageTotalText: TextView
    private lateinit var recallBox: LinearLayout
    private lateinit var recallLiveText: TextView
    private lateinit var usageBarsBox: LinearLayout

    // Pull-to-refresh wrappers (one per tab) so any async completion can stop
    // all the spinners at once.
    private val swipeLayouts = ArrayList<SwipeRefreshLayout>()

    private val hideStatusRunnable = Runnable {
        if (::statusText.isInitialized) {
            statusText.animate().alpha(0f).setDuration(250).withEndAction {
                statusText.visibility = View.GONE
                statusText.alpha = 1f
            }.start()
        }
    }

    // ── Settings tab ─────────────────────────────────────────────────────────
    private lateinit var pairBadge: TextView
    private lateinit var apiBaseInput: EditText
    private lateinit var codeInput: EditText
    private lateinit var deviceInput: EditText
    private lateinit var devicesBox: LinearLayout
    private lateinit var deviceCountText: TextView
    private lateinit var readinessBox: LinearLayout
    private lateinit var pairButton: Button
    private val lanLink by lazy { LanLink(this) }
    private lateinit var lanStatusText: TextView
    private lateinit var lanAction: TextView

    // ── palette — the desktop's dark theme and its celebration colours. ──
    private var paper = false
    private var tasksLoaded = false
    private var clearRecaps: View? = null
    private var usageGroup = ""
    private var sortByOpens = false
    private var usageLimit = 7
    private var usageDrawn = false
    private val bg get() = if (paper) 0xFFF5F6F8.toInt() else 0xFF14171B.toInt()
    private val panel get() = if (paper) 0xFFFFFFFF.toInt() else 0xFF1C2026.toInt()
    private val panel2 get() = if (paper) 0xFFEDF0F4.toInt() else 0xFF252B32.toInt()
    private val border get() = if (paper) 0xFFD9DFE6.toInt() else 0xFF323940.toInt()
    private val border2 get() = if (paper) 0xFFA4B0BD.toInt() else 0xFF48545E.toInt()
    private val textColor get() = if (paper) 0xFF192331.toInt() else 0xFFEDF1F5.toInt()
    private val muted get() = if (paper) 0xFF445266.toInt() else 0xFFB8C3CD.toInt()
    private val faint get() = if (paper) 0xFF5C6979.toInt() else 0xFF97A6B5.toInt()
    private val accent get() = if (paper) 0xFF245D98.toInt() else 0xFF8FB8EF.toInt()
    private val green get() = if (paper) 0xFF256B59.toInt() else 0xFF93C8B7.toInt()
    private val amber get() = if (paper) 0xFF84571F.toInt() else 0xFFDEC091.toInt()
    private val sky get() = if (paper) 0xFF245D98.toInt() else 0xFF8FB8EF.toInt()
    private val pink get() = if (paper) 0xFF864666.toInt() else 0xFFD2AFBE.toInt()
    private val red get() = if (paper) 0xFFA03332.toInt() else 0xFFED9D97.toInt()
    private val accentSoft get() = tint(accent, 38)
    private fun tint(color: Int, alpha: Int = 34) = Color.argb(alpha, Color.red(color), Color.green(color), Color.blue(color))

    private lateinit var confetti: ConfettiView
    private lateinit var cheers: Cheers

    private val scanLauncher = registerForActivityResult(ScanContract()) { result ->
        result.contents?.let { handleScan(it) }
    }

    // Generic sound picker used by the wake alarm and per-alarm custom sounds.
    // The active callback receives the picked URI + human title.
    private var onSoundPicked: ((Uri?, String) -> Unit)? = null
    private var pendingSoundExisting: Uri? = null
    private val ringtoneLauncher = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        if (result.resultCode != Activity.RESULT_OK) return@registerForActivityResult
        val picked: Uri? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            result.data?.getParcelableExtra(RingtoneManager.EXTRA_RINGTONE_PICKED_URI, Uri::class.java)
        } else {
            @Suppress("DEPRECATION")
            result.data?.getParcelableExtra(RingtoneManager.EXTRA_RINGTONE_PICKED_URI)
        }
        val cb = onSoundPicked
        onSoundPicked = null
        cb?.invoke(picked, ringtoneTitle(picked))
    }

    // Reading a user-picked custom sound from MediaStore needs an audio-read
    // grant, or the alarm service can't open it at ring time and falls back to
    // the default tone. Open the picker whatever the user decides — system
    // tones still work without it.
    private val audioPermLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { _ -> launchSoundPicker() }

    private val micPermLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            if (granted) startRecording() else statusText.text = "Microphone permission is needed for voice notes."
        }

    private val notificationPermLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            statusText.text = if (granted) "Notifications enabled. Alarms can show controls."
                else "Notifications are off. Enable them in Settings for visible alarm controls."
            renderReadiness()
            renderNotifPrompt()
        }

    // Ask for audio-read (once), then open the system ringtone picker. `existing`
    // pre-selects the current sound; `onPicked` gets the result.
    private fun pickSound(existing: Uri?, onPicked: (Uri?, String) -> Unit) {
        onSoundPicked = onPicked
        pendingSoundExisting = existing
        val perm = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            Manifest.permission.READ_MEDIA_AUDIO
        } else {
            Manifest.permission.READ_EXTERNAL_STORAGE
        }
        if (checkSelfPermission(perm) != PackageManager.PERMISSION_GRANTED) {
            audioPermLauncher.launch(perm)
            return
        }
        launchSoundPicker()
    }

    private fun launchSoundPicker() {
        val existing = pendingSoundExisting ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
        val intent = Intent(RingtoneManager.ACTION_RINGTONE_PICKER)
            .putExtra(RingtoneManager.EXTRA_RINGTONE_TYPE, RingtoneManager.TYPE_ALARM)
            .putExtra(RingtoneManager.EXTRA_RINGTONE_TITLE, "Choose alarm sound")
            .putExtra(RingtoneManager.EXTRA_RINGTONE_SHOW_SILENT, false)
            .putExtra(RingtoneManager.EXTRA_RINGTONE_SHOW_DEFAULT, true)
            .putExtra(RingtoneManager.EXTRA_RINGTONE_EXISTING_URI, existing)
        ringtoneLauncher.launch(intent)
    }

    private val speechLauncher = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        if (result.resultCode != Activity.RESULT_OK) return@registerForActivityResult
        val spoken = result.data
            ?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)
            ?.firstOrNull()
            ?.trim()
            .orEmpty()
        if (spoken.isBlank()) {
            statusText.text = "Nothing heard."
            return@registerForActivityResult
        }
        if (pendingVoiceTodo) {
            pendingVoiceTodo = false
            addTaskFromText(spoken, "Task added", newTaskDue)
        } else if (pendingVoiceJournal) {
            pendingVoiceJournal = false
            journalDraft = listOf(journalDraft.trimEnd(), spoken).filter { it.isNotBlank() }.joinToString(" ")
            journalWriting = true
            renderJournal()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        val mode = getSharedPreferences("appearance", MODE_PRIVATE).getString("mode", "system")
        paper = mode == "paper" || (mode == "system" &&
            (resources.configuration.uiMode and android.content.res.Configuration.UI_MODE_NIGHT_MASK) == android.content.res.Configuration.UI_MODE_NIGHT_NO)
        if (paper) setTheme(R.style.ApexPaperTheme)
        super.onCreate(savedInstanceState)
        WindowCompat.getInsetsController(window, window.decorView).apply {
            isAppearanceLightStatusBars = paper
            isAppearanceLightNavigationBars = paper
        }
        store = ApexStore(this)
        journal = JournalStore(this)
        WellbeingReader.categoryOverrides = store.categoryOverrides // load user overrides
        // Launched by the ringing alarm's full-screen intent: show over the
        // lock screen and light the display so Dismiss/Snooze are reachable.
        if (intent?.getBooleanExtra(EXTRA_FROM_ALARM, false) == true &&
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1
        ) {
            setShowWhenLocked(true)
            setTurnScreenOn(true)
        }
        buildUi()
        if (!store.token.isNullOrBlank()) client().let { kept ->
            tasksLoaded = kept.keptTasks()?.also { tasks = it } != null
            kept.keptNotes()?.let { notes = it }
            currentRoutine = kept.keptRoutine()
        }
        renderStoredState()
        val startTab = intent?.getStringExtra(EXTRA_OPEN_TAB)?.takeIf { navMeta.containsKey(it) }
            ?: savedInstanceState?.getString("current_tab")
            ?.takeIf { navMeta.containsKey(it) }
            ?: if (store.token.isNullOrBlank()) "settings" else "today"
        selectTab(startTab)
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (ringOverlay != null) return
                if (currentTab != "today" && !store.token.isNullOrBlank()) {
                    selectTab("today")
                } else {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                }
            }
        })
        pingHealth()
        refreshFromServer()
        renderLocalUsage()
        // The periodic worker is the background safety-net that revives the
        // focus guard if the OS killed it — so it must run whenever EITHER
        // background sync OR the blocker is on (previously tied to autoSync
        // only, which left a blocker-on/sync-off user with no background poll).
        if (!store.token.isNullOrBlank() && (store.autoSync || store.blockerEnabled || store.taskRemindersEnabled)) {
            WellbeingSyncWorker.enqueue(this)
        }
        // Opened from a gap-log notification → straight into the log dialog.
        val gapStart = intent?.getLongExtra(EXTRA_GAP_START, 0L) ?: 0L
        val gapEnd = intent?.getLongExtra(EXTRA_GAP_END, 0L) ?: 0L
        if (gapStart > 0 && gapEnd > gapStart) showGapLogDialog(gapStart, gapEnd)
        maybeShowRingingOverlay()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        intent.getStringExtra(EXTRA_OPEN_TAB)?.takeIf { navMeta.containsKey(it) }?.let { selectTab(it) }
    }

    // ── In-app alarm dismissal ───────────────────────────────────────────────
    // The full-screen intent launches THIS activity over the lock screen —
    // which covers the very notification that holds Dismiss/Snooze. Without
    // an in-app control the alarm is unstoppable (the "had to power off the
    // phone" bug). So: whenever AlarmRingService is ringing, lay a dismissal
    // panel over everything.
    private var ringOverlay: View? = null
    private val ringPoll = object : Runnable {
        override fun run() {
            if (AlarmRingService.ringingKind == null) hideRingingOverlay()
            else contentFrame.postDelayed(this, 700)
        }
    }

    private fun maybeShowRingingOverlay() {
        val kind = AlarmRingService.ringingKind ?: return
        if (ringOverlay != null) return
        val isSleep = kind == "sleep_reminder"
        val custom = if (kind.startsWith(RoutineAlarmScheduler.CUSTOM_PREFIX)) {
            store.alarmById(kind.removePrefix(RoutineAlarmScheduler.CUSTOM_PREFIX))
        } else null
        val hard = custom?.hard == true
        val overlay = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(Color.argb(244, 11, 13, 18))
            isClickable = true // swallow touches to the UI underneath
            setPadding(dp(28), dp(28), dp(28), dp(28))
        }
        overlay.addView(label(
            when {
                hard -> "LOCKED"
                custom != null -> "ALARM"
                isSleep -> "SLEEP"
                else -> "WAKE"
            },
            22f, if (hard) red else if (isSleep) accent else amber, true,
        ))
        overlay.addView(space(8))
        overlay.addView(label(
            java.text.SimpleDateFormat("HH:mm", Locale.US).format(java.util.Date()),
            56f, textColor, true,
        ))
        overlay.addView(label(
            custom?.label ?: if (isSleep) "Time to wind down" else "Good morning - rise and shine",
            15f, muted, false,
        ))
        overlay.addView(space(34))
        fun act(action: String, status: String, pinOk: Boolean = false) {
            startService(Intent(this, AlarmRingService::class.java)
                .setAction(action)
                .putExtra(AlarmRingService.EXTRA_KIND, kind)
                .putExtra(AlarmRingService.EXTRA_PIN_OK, pinOk))
            hideRingingOverlay()
            statusText.text = status
        }
        if (hard) {
            // Hard mode: the PIN is the only exit. No snooze, no dismiss.
            val pinInput = input("Alarm PIN").apply {
                inputType = InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_VARIATION_PASSWORD
                typeface = Typeface.create("sans-serif", Typeface.NORMAL)
                gravity = Gravity.CENTER
                textSize = 22f
            }
            overlay.addView(pinInput)
            overlay.addView(space(12))
            overlay.addView(wideButton("Unlock & stop") {
                if (store.checkAlarmPin(pinInput.text.toString().trim())) {
                    act(AlarmRingService.ACTION_DISMISS, "Hard alarm unlocked.", pinOk = true)
                } else {
                    pinInput.setText("")
                    pinInput.hint = "Wrong PIN - alarm keeps ringing"
                    hapticPress(pinInput)
                }
            }.apply { minHeight = dp(58) })
            overlay.addView(space(10))
            overlay.addView(label(
                "Rings again every 3 minutes until the PIN stops it.",
                12f, faint, false,
            ).apply { gravity = Gravity.CENTER })
        } else {
            overlay.addView(wideButton(
                when {
                    custom != null -> "Done"
                    isSleep -> "Going to bed"
                    else -> "I'm awake"
                },
            ) {
                if (custom != null) act(AlarmRingService.ACTION_DISMISS, "${custom.label} done.")
                else act(AlarmRingService.ACTION_AWAKE, "Routine logged.")
            }.apply { minHeight = dp(58) })
            overlay.addView(space(12))
            overlay.addView(buttonRow(
                quietButton("Snooze 10 min") { act(AlarmRingService.ACTION_SNOOZE, "Snoozed - rings again in 10 min.") },
                quietButton("Dismiss") { act(AlarmRingService.ACTION_DISMISS, "Alarm dismissed.") },
            ))
        }
        addContentView(overlay, ViewGroup.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT,
        ))
        ringOverlay = overlay
        contentFrame.postDelayed(ringPoll, 700) // dismissed elsewhere → overlay follows
    }

    private fun hideRingingOverlay() {
        contentFrame.removeCallbacks(ringPoll)
        ringOverlay?.let { (it.parent as? ViewGroup)?.removeView(it) }
        ringOverlay = null
    }

    // Quick "what was that block of time?" logger. One line + a category →
    // pushed as a manual wellbeing session, lands in desktop screen time.
    private fun showGapLogDialog(startMs: Long, endMs: Long) {
        val fmt = java.text.SimpleDateFormat("HH:mm", Locale.US)
        val range = "${fmt.format(java.util.Date(startMs))}-${fmt.format(java.util.Date(endMs))}"
        val categories = arrayOf("productive", "leisure", "rest", "distraction")
        var picked = 1 // default: leisure
        val inputBox = EditText(this).apply {
            hint = "What were you doing? e.g. gym, class, nap..."
            setTextColor(textColor)
            setHintTextColor(faint)
            setPadding(dp(20), dp(12), dp(20), dp(12))
        }
        android.app.AlertDialog.Builder(this)
            .setTitle("Log $range")
            .setSingleChoiceItems(categories, picked) { _, which -> picked = which }
            .setView(inputBox)
            .setPositiveButton("Log it") { _, _ ->
                val what = inputBox.text.toString().trim().ifBlank { "Away from screens" }
                if (store.token.isNullOrBlank()) { statusText.text = "Connect your desktop in Settings first."; return@setPositiveButton }
                runTask("Logging $range...") {
                    client().pushWellbeing(listOf(WellbeingSession(
                        date = java.time.LocalDate.now().toString(),
                        packageName = "manual.log.${startMs / 60000}",
                        appName = what,
                        category = categories[picked],
                        startedAt = java.time.Instant.ofEpochMilli(startMs).toString(),
                        endedAt = java.time.Instant.ofEpochMilli(endMs).toString(),
                        minutes = (endMs - startMs) / 60_000.0,
                    )), store.deviceId)
                    statusText.text = "Logged $what for $range."
                }
            }
            .setNegativeButton("Skip", null)
            .show()
    }

    override fun onResume() {
        super.onResume()
        refreshLensButton()
        if (::usageTotalText.isInitialized) renderLocalUsage()
        renderReadiness()
        renderNotifPrompt()
        maybeShowRingingOverlay()
        // Most reliable guard (re)start: the app is foreground here, so the
        // foreground-service start is always permitted. Keeps the blocker armed
        // even if the OS killed the service or a background start was denied.
        ZenWatchService.ensure(this)
        startFocusPolling()
        // A focus block may have ended while the app was away.
        if (phoneFocus.running != null) renderFocus()
    }

    override fun onPause() {
        stopFocusPolling()
        super.onPause()
    }

    override fun onStop() {
        // Android cuts the mic once the app leaves the screen, so finish the
        // clip now (it stays attached to the draft) and lock the journal.
        if (recorder.isRecording) stopRecording()
        stopPlayback()
        journalUnlocked = false
        // Harbor shares the journal's lock: leaving the app closes it and
        // forgets the conversation.
        harborDialog?.dismiss()
        harborDialog = null
        harborMessages.clear()
        if (currentTab == "journal") renderJournal()
        super.onStop()
    }

    override fun onDestroy() {
        stopFocusPolling()
        recorder.cancel()
        scope.cancel()
        super.onDestroy()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        outState.putString("current_tab", currentTab)
        super.onSaveInstanceState(outState)
    }

    // Live focus banner: while the app is on-screen, poll /focus every 12s so
    // toggling Zen / starting a timer on the desktop reflects on the phone
    // within seconds — no manual pull-to-refresh. (The persistent
    // ZenWatchService handles enforcement in the background; this only keeps
    // the in-app banner honest while the user is looking at it.)
    private val focusPoll = object : Runnable {
        override fun run() {
            if (currentTab == "today" && !store.token.isNullOrBlank()) checkFocusState()
            if (::contentFrame.isInitialized) contentFrame.postDelayed(this, FOCUS_POLL_MS)
        }
    }
    private fun startFocusPolling() {
        if (!::contentFrame.isInitialized) return
        contentFrame.removeCallbacks(focusPoll)
        contentFrame.postDelayed(focusPoll, FOCUS_POLL_MS)
    }
    private fun stopFocusPolling() {
        if (::contentFrame.isInitialized) contentFrame.removeCallbacks(focusPoll)
    }

    // ═══════════════════════════════════════════════════════════════════════
    // Layout: header / swappable content / bottom nav
    // ═══════════════════════════════════════════════════════════════════════
    private fun buildUi() {
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(bg)
        }

        // Android 15 draws apps edge-to-edge. Apply the real status/navigation
        // insets so the header and bottom bar stay clear of cutouts and gestures.
        WindowCompat.setDecorFitsSystemWindows(window, false)
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout(),
            )
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom
            view.setPadding(bars.left, bars.top, bars.right, maxOf(bars.bottom, ime))
            navBar?.visibility = if (ime > 0) View.GONE else View.VISIBLE
            insets
        }

        root.addView(buildHeader().apply {
            setPadding(dp(16), dp(18), dp(16), dp(8))
            clipToPadding = false
        })

        // Transient status chip — appears on activity, slides away after a few
        // seconds so "Synced — n open tasks" doesn't nag forever.
        statusText = label("", 12.5f, muted, false).apply {
            accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
            setPadding(dp(14), dp(7), dp(14), dp(7))
            background = rounded(panel2, dp(12), border2)
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            ).also { it.setMargins(dp(16), dp(2), dp(16), dp(8)) }
            visibility = View.GONE
            addTextChangedListener(object : android.text.TextWatcher {
                override fun beforeTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
                override fun onTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
                override fun afterTextChanged(s: android.text.Editable?) {
                    removeCallbacks(hideStatusRunnable)
                    if (s.isNullOrBlank()) { visibility = View.GONE; return }
                    visibility = View.VISIBLE
                    alpha = 1f
                    postDelayed(hideStatusRunnable, 5_000)
                }
            })
        }
        root.addView(statusText)

        contentFrame = FrameLayout(this).apply {
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f)
        }
        root.addView(contentFrame)
        // Hairline above the nav so it reads as a docked bar, not a color block.
        root.addView(View(this).apply {
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(1))
            setBackgroundColor(border)
        })
        navBar = buildBottomNav()
        root.addView(navBar)
        // Confetti and cheers float above everything without catching touches.
        val stage = FrameLayout(this).apply { setBackgroundColor(bg) }
        stage.addView(root)
        confetti = ConfettiView(this)
        stage.addView(confetti, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        cheers = Cheers(stage, panel2, textColor, muted)
        root.viewTreeObserver.addOnGlobalLayoutListener {
            cheers.bottomOffsetPx = root.paddingBottom + (navBar?.height ?: 0)
        }
        setContentView(stage)
    }

    private fun buildHeader(): LinearLayout {
        return LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            val titleCol = LinearLayout(this@MainActivity).apply {
                orientation = LinearLayout.VERTICAL
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            }
            screenTitle = label("Today", 23f, textColor, true).apply { letterSpacing = -0.02f }
            titleCol.addView(screenTitle)
            addView(titleCol)
            // Being connected is normal, so only the exception is shown.
            offlineText = label("Offline", 12.5f, muted, false).apply { visibility = View.GONE; setPadding(0, 0, dp(8), 0) }
            addView(offlineText)
            settingsButton = iconImage(R.drawable.ic_settings, "Settings") { selectTab(if (currentTab == "settings") "today" else "settings") }.apply {
                background = rippleRounded(Color.TRANSPARENT, dp(24), Color.TRANSPARENT)
                (layoutParams as LinearLayout.LayoutParams).marginEnd = -dp(12)
            }
            addView(settingsButton)
        }
    }

    private fun buildBottomNav(): LinearLayout {
        val navBg = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setBackgroundColor(panel)
            setPadding(dp(6), dp(6), dp(6), dp(8))
        }
        navMeta["today"] = R.drawable.ic_nav_today to "Today"
        navMeta["tasks"] = R.drawable.ic_nav_tasks to "Tasks"
        navMeta["journal"] = R.drawable.ic_nav_journal to "Journal"
        navMeta["notes"] = R.drawable.ic_nav_notes to "Notes"
        navMeta["activity"] = R.drawable.ic_nav_activity to "Activity"
        // Settings is a destination too, but it lives behind the header gear so
        // the bar holds only the five places used every day.
        navMeta["settings"] = R.drawable.ic_settings to "Settings"
        navMeta.keys.filter { it != "settings" }.forEach { key ->
            val btn = TextView(this).apply {
                gravity = Gravity.CENTER
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                setTextColor(muted)
                compoundDrawablePadding = dp(4)
                setPadding(0, dp(8), 0, dp(6))
                background = rippleRounded(Color.TRANSPARENT, dp(14), Color.TRANSPARENT)
                contentDescription = navMeta[key]?.second
                importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_YES
                layoutParams = LinearLayout.LayoutParams(0, dp(62), 1f)
                setOnClickListener {
                    hapticTap(this)
                    selectTab(key)
                }
            }
            navButtons[key] = btn
            navBg.addView(btn)
        }
        renderNav()
        return navBg
    }

    // Every destination keeps its label visible. Glyph-only tabs looked clean,
    // but made the four inactive destinations guesswork for new users.
    private fun renderNav() {
        val openCount = tasks.count { it.status != "done" && it.status != "archived" }
        navMeta.forEach { (key, meta) ->
            val btn = navButtons[key] ?: return@forEach
            val active = key == currentTab
            val badge = if (key == "tasks" && openCount > 0) (if (openCount > 9) "9+" else "$openCount") else null
            val tint = if (active) accent else muted
            btn.text = if (badge != null) "${meta.second} · $badge" else meta.second
            btn.setTextColor(tint)
            btn.typeface = Typeface.create(if (active) "sans-serif-medium" else "sans-serif", Typeface.NORMAL)
            btn.setCompoundDrawablesWithIntrinsicBounds(null, navIcon(meta.first, tint), null, null)
            btn.isSelected = active
            btn.background = rippleRounded(if (active) accentSoft else Color.TRANSPARENT, dp(14), Color.TRANSPARENT)
        }
        if (::settingsButton.isInitialized) {
            settingsButton.imageTintList = ColorStateList.valueOf(if (currentTab == "settings") accent else muted)
        }
    }

    private fun navIcon(res: Int, tint: Int): Drawable? =
        androidx.core.content.ContextCompat.getDrawable(this, res)?.mutate()?.apply {
            setTint(tint)
            setBounds(0, 0, dp(22), dp(22))
        }

    private fun selectTab(key: String) {
        if (key == currentTab) return
        // An untouched form folds away when you leave its page.
        hideKeyboard()
        if (journalDraft.isBlank() && journalAudio == null && !recorder.isRecording) journalWriting = false
        if (::noteBodyInput.isInitialized && editingNoteId == null && noteBodyInput.text.isBlank() && noteTitleInput.text.isBlank()) clearNoteEditor()
        currentTab = key
        if (::screenTitle.isInitialized) screenTitle.text = key.replaceFirstChar { it.uppercase() }
        renderNav()
        navButtons[key]?.let { b ->
            b.scaleX = 0.88f; b.scaleY = 0.88f
            b.animate().scaleX(1f).scaleY(1f).setDuration(180).start()
        }
        contentFrame.removeAllViews()
        val view = tabViews.getOrPut(key) {
            scrollWrap(when (key) {
                "today" -> buildTodayTab()
                "tasks" -> buildTasksTab()
                "journal" -> buildJournalTab()
                "notes" -> buildNotesTab()
                "activity" -> buildActivityTab()
                else -> buildSettingsTab()
            })
        }
        contentFrame.addView(view)
        if (key == "activity") loadRecall()
        // Quick container fade, then cards rise in sequence so the tab reads as
        // assembling itself rather than snapping in abruptly.
        view.alpha = 0f
        view.animate().alpha(1f).setDuration(160)
            .setInterpolator(DecelerateInterpolator()).start()
        tabColumnOf(view)?.let { column ->
            column.post { staggerChildren(column) }
        }
        when (key) {
            "tasks" -> renderTasks()
            "journal" -> { renderJournal(); syncJournal(quiet = true) }
            "notes" -> renderNotesList()
            "activity" -> { renderReadiness(); renderLocalUsage() }
            "settings" -> { renderStoredState(); loadDevices() }
        }
    }

    private fun scrollWrap(content: View): SwipeRefreshLayout {
        val scroll = ScrollView(this).apply {
            isFillViewport = true
            addView(content)
        }
        return SwipeRefreshLayout(this).apply {
            setColorSchemeColors(accent)
            setProgressBackgroundColorSchemeColor(panel2)
            addView(scroll)
            setOnRefreshListener { fullRefresh() }
            swipeLayouts.add(this)
        }
    }

    private fun fullRefresh() {
        if (store.token.isNullOrBlank()) {
            statusText.text = "Pair your phone in Settings first."
            stopSpinners()
            renderLocalUsage()
            return
        }
        refreshFromServer(asked = true)
        renderLocalUsage()
        if (currentTab == "settings") loadDevices()
    }

    private fun stopSpinners() {
        swipeLayouts.forEach { it.isRefreshing = false }
    }

    private fun tabColumn(builder: LinearLayout.() -> Unit): LinearLayout {
        return LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16), dp(8), dp(16), dp(20))
            builder()
        }
    }

    // ═══════════════════════════════════════════════════════════════════════
    // Today
    // ═══════════════════════════════════════════════════════════════════════
    private fun buildTodayTab(): LinearLayout = tabColumn {
        addView(todayHero(
            java.time.LocalDate.now().format(
                java.time.format.DateTimeFormatter.ofPattern("EEEE, d MMMM"),
            ),
        ))
        addView(space(12))
        notifPrompt = LinearLayout(this@MainActivity).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            minimumHeight = dp(48)
            addView(label("Notifications are off", 14f, amber, false).apply {
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            })
            addView(label("Turn on", 14f, accent, true).apply {
                setPadding(dp(12), dp(12), 0, dp(12))
                setOnClickListener { hapticTap(this); openNotificationSettings() }
            })
        }
        addView(notifPrompt)
        renderNotifPrompt()

        // "Now": only what needs doing this minute.
        remindersBox = LinearLayout(this@MainActivity).apply { orientation = LinearLayout.VERTICAL }
        addView(remindersBox)
        focusBanner = focusBannerCard()
        addView(focusBanner)

        val plan = fold("today.plan", "Plan", open = true)
        planLeftText = plan.summary
        routineTiles = LinearLayout(this@MainActivity).apply { orientation = LinearLayout.VERTICAL }
        planBox = LinearLayout(this@MainActivity).apply { orientation = LinearLayout.VERTICAL }
        plan.body.addView(routineTiles)
        plan.body.addView(planBox)
        plan.body.addView(composer("Add to today") { close ->
            quickCaptureInput = input("What needs doing today?").apply {
                inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
                imeOptions = android.view.inputmethod.EditorInfo.IME_ACTION_DONE
                setOnEditorActionListener { _, id, _ -> if (id == android.view.inputmethod.EditorInfo.IME_ACTION_DONE) { addTodayTask(); true } else false }
            }
            addView(quickCaptureInput)
            addView(composerActions(close, "Add") { addTodayTask() })
            quickCaptureInput
        })
        addView(plan.view)

        val next = fold("today.next", "Coming up")
        comingFold = next
        addView(next.view)

        val alarms = fold("today.alarms", "Alarms")
        alarmSummary = alarms.summary
        scheduleBox = alarms.body
        addView(alarms.view)

        journalNudge = label("", 13f, muted, false)
        addView(linkRow("Journal", journalNudge, "pen") { selectTab("journal") })
        renderJournalNudge()
        renderReminders()
        renderScheduleControls()
        renderTodayPlan()
    }

    private fun addTodayTask() {
        val title = quickCaptureInput.text.toString().trim()
        if (addTaskFromText(title, "Added to today", java.time.LocalDate.now().toString())) quickCaptureInput.setText("")
    }

    private fun renderScene() {
        if (!::pointsToday.isInitialized) return
        val hour = java.time.LocalTime.now().hour
        greetingText.text = "Good " + when { hour < 12 -> "morning"; hour < 17 -> "afternoon"; else -> "evening" }
        val json = progressPrefs.getString("json", null)?.let { runCatching { JSONObject(it) }.getOrNull() }
        val today = json?.optJSONObject("today")
        val points = if (today?.optString("date") == java.time.LocalDate.now().toString()) today.optInt("total") else 0
        val goal = json?.optInt("goal", 80)?.coerceAtLeast(1) ?: 0
        pointsToday.text = if (goal > 0) "$points of $goal points" else ""
        dayScene.climbTo(if (goal > 0) points.toFloat() / goal else 0f)
        dayScene.invalidate()
    }

    private fun todayHero(date: String): LinearLayout = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        addView(FrameLayout(this@MainActivity).apply {
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(138))
            dayScene = DayScene(this@MainActivity)
            addView(dayScene, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
            addView(LinearLayout(this@MainActivity).apply {
                orientation = LinearLayout.VERTICAL
                setPadding(dp(16), dp(14), dp(16), dp(14))
                greetingText = label("", 18f, Color.WHITE, true)
                pointsToday = label("", 13f, 0xE6FFFFFF.toInt(), false)
                addView(greetingText)
                addView(label(date, 13f, 0xE6FFFFFF.toInt(), false))
                addView(pointsToday)
            })
        })
        renderScene()
        if (store.token.isNullOrBlank()) addView(label("Pair with your desktop", 13f, accent, true).apply {
            setPadding(0, dp(8), dp(12), dp(8))
            setOnClickListener { selectTab("settings") }
        })
    }

    // Without this permission no deadline, contest or alarm can show, so it is
    // the one setting worth a place on Today.
    private fun renderNotifPrompt() {
        if (!::notifPrompt.isInitialized) return
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as android.app.NotificationManager
        notifPrompt.visibility = if (nm.areNotificationsEnabled()) View.GONE else View.VISIBLE
    }

    private fun openNotificationSettings() {
        startActivity(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, packageName))
    }

    private fun focusBannerCard(): LinearLayout {
        return LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(14), dp(12), dp(12), dp(12))
            background = rippleRounded(tint(accent, 30), dp(18), Color.TRANSPARENT)
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
                .also { it.setMargins(0, 0, 0, dp(14)) }
            visibility = View.GONE
            isClickable = true
            pressable(0.98f)
            setOnClickListener {
                hapticPress(this)
                confirmEmergencyStop()
            }

            addView(tile("timer"))
            val col = LinearLayout(this@MainActivity).apply {
                orientation = LinearLayout.VERTICAL
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            }
            focusBannerTitle = label("", 14.5f, textColor, true)
            focusBannerDetail = label("", 11.8f, muted, false)
            col.addView(focusBannerTitle)
            col.addView(space(3))
            col.addView(focusBannerDetail)
            addView(col)
            // Tap the banner to stop (confirm dialog). No persistent red button —
            // just a quiet chevron so it reads as tappable, not as an alert.
            addView(label("Stop", 13f, accent, true).apply { setPadding(dp(8), 0, dp(4), 0) })
        }
    }

    // ═══════════════════════════════════════════════════════════════════════
    // Journal - private entries on the phone (text, mood, voice notes) that
    // land in the desktop journal through the cloud inbox
    // ═══════════════════════════════════════════════════════════════════════
    private var recordButton: TextView? = null
    private val recordTick = object : Runnable {
        override fun run() {
            if (!recorder.isRecording) return
            recordButton?.text = "Stop  ${clock(recorder.elapsedSeconds)}"
            contentFrame.postDelayed(this, 500)
        }
    }

    private fun buildJournalTab(): LinearLayout = tabColumn { journalColumn = this }

    private fun clock(seconds: Int) = "%d:%02d".format(seconds / 60, seconds % 60)

    private fun renderJournal() {
        if (!::journalColumn.isInitialized) return
        val col = journalColumn
        // A redraw while typing (sync, recording) must not lose the cursor.
        val typing = (currentFocus as? EditText)?.takeIf { it.tag == "journal" }
        val cursor = typing?.selectionStart ?: -1
        col.removeAllViews()
        val entries = journal.all()
        if (journalAudio != null || recorder.isRecording) journalWriting = true

        if (!journalWriting) {
            col.addView(composerRow(if (journalDraft.isBlank()) "Write an entry" else "Continue your draft") {
                journalWriting = true
                renderJournal()
                focusAndType(journalColumn.findViewWithTag("journal"))
            })
        } else col.addView(card {
            addView(input("Write anything").apply {
                tag = "journal"
                setText(journalDraft)
                setSingleLine(false)
                minLines = 4
                gravity = Gravity.TOP
                inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE or
                    InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
                background = null
                setPadding(0, 0, 0, dp(12))
                setLineSpacing(dp(3).toFloat(), 1f)
                addTextChangedListener(object : android.text.TextWatcher {
                    override fun beforeTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
                    override fun onTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
                    override fun afterTextChanged(s: android.text.Editable?) { journalDraft = s?.toString().orEmpty() }
                })
                onFocusChangeListener = null
            })
            journalAudio?.let { clip ->
                addView(LinearLayout(this@MainActivity).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER_VERTICAL
                    addView(label("Voice note, ${clock(journalAudioSeconds)}", 14f, textColor, false).apply {
                        layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                    })
                    addView(linkText(if (playingFile == clip.absolutePath) "Stop" else "Play") { togglePlayback(clip) })
                    addView(linkText("Remove", red) {
                        stopPlayback(); clip.delete(); journalAudio = null; journalAudioSeconds = 0; renderJournal()
                    }.apply { setPadding(dp(16), dp(12), 0, dp(12)) })
                })
            }
            val row = LinearLayout(this@MainActivity).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
            val record = linkText(if (recorder.isRecording) "Stop  ${clock(recorder.elapsedSeconds)}" else "Record", if (recorder.isRecording) red else muted) {
                if (recorder.isRecording) stopRecording() else startRecording()
            }
            recordButton = record
            row.addView(linkText("Dictate", muted) { launchJournalDictation() }.apply { setPadding(0, dp(12), dp(16), dp(12)) })
            row.addView(record)
            row.addView(View(this@MainActivity).apply { layoutParams = LinearLayout.LayoutParams(0, 1, 1f) })
            if (!recorder.isRecording && journalAudio == null) row.addView(linkText("Close", muted) {
                hideKeyboard(); journalWriting = false; renderJournal()
            }.apply { setPadding(0, dp(12), dp(16), dp(12)) })
            row.addView(actionButton("Save") { saveJournalEntry() })
            addView(row)
        })

        // Writing needs no PIN; reading does.
        val past = fold("journal.past", "Past entries", open = journalUnlocked) { opened -> if (!opened && journalUnlocked) { journalUnlocked = false; renderJournal() } }
        past.summary.text = when {
            entries.isEmpty() -> "None yet"
            journalUnlocked -> "${entries.size}"
            else -> "${entries.size}, locked"
        }
        if (entries.isEmpty()) past.body.addView(label("Your entries show here by day.", 14f, muted, false).apply { setPadding(0, 0, 0, dp(12)) })
        else if (journal.pinHash == null) past.body.addView(linkText("Set a PIN to read them") { showJournalPinDialog() })
        else if (!journalUnlocked) past.body.addView(journalUnlockRow())
        else {
            var lastDate = ""
            entries.take(60).forEach { e ->
                if (e.date != lastDate) {
                    past.body.addView(label(prettyDay(e.date), 12.5f, muted, true).apply { setPadding(0, dp(if (lastDate.isEmpty()) 0 else 14), 0, dp(2)) })
                    lastDate = e.date
                }
                past.body.addView(journalEntryRow(e))
            }
        }
        col.addView(past.view)
        col.addView(linkRow("Private chat", label(if (journal.pinHash == null) "Needs a PIN" else "", 13f, muted, false), "chat") { openHarborLocked() })

        if (typing != null) col.findViewWithTag<EditText>("journal")?.let {
            it.requestFocus()
            it.setSelection(cursor.coerceIn(0, it.text.length))
        }
    }

    private fun journalEntryRow(e: JournalEntry): LinearLayout = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(0, dp(8), 0, dp(8))
        val body = label(e.text, 14.5f, textColor, false).apply { maxLines = 2; ellipsize = android.text.TextUtils.TruncateAt.END }
        if (e.text.isNotBlank()) addView(body)
        addView(label(shortTime(e.createdAt) + if (e.onDesktop || e.sentAt != null) "" else ", only on this phone", 12f, faint, false))
        e.audioFile?.let { name ->
            val f = journal.audioFile(name)
            if (f.exists()) addView(linkText(if (playingFile == f.absolutePath) "Stop" else "Play voice note, ${clock(e.audioSeconds)}") { togglePlayback(f) })
        }
        setOnClickListener { body.maxLines = if (body.maxLines == 2) Int.MAX_VALUE else 2 }
        setOnLongClickListener {
            hapticPress(this)
            android.app.AlertDialog.Builder(this@MainActivity)
                .setTitle("Delete entry?")
                .setMessage(if (e.sentAt != null) "Removes it from this phone. The desktop copy stays." else "This entry hasn't reached the desktop yet, so it will be gone.")
                .setPositiveButton("Delete") { _, _ -> journal.delete(e.id); renderJournal(); renderJournalNudge() }
                .setNegativeButton("Cancel", null)
                .show()
            true
        }
    }

    private fun journalUnlockRow(): LinearLayout = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(0, 0, 0, dp(12))
        val pin = input("Journal PIN").apply {
            inputType = InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_VARIATION_PASSWORD
            typeface = Typeface.create("sans-serif", Typeface.NORMAL)
            imeOptions = android.view.inputmethod.EditorInfo.IME_ACTION_DONE
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }
        val unlock = {
            if (journal.checkPin(pin.text.toString().trim())) {
                hapticConfirm(pin)
                hideKeyboard()
                journalUnlocked = true
                renderJournal()
            } else {
                pin.setText("")
                statusText.text = "Wrong PIN."
            }
        }
        pin.setOnEditorActionListener { _, _, _ -> unlock(); true }
        addView(LinearLayout(this@MainActivity).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            addView(pin)
            addView(View(this@MainActivity).apply { layoutParams = LinearLayout.LayoutParams(dp(8), 1) })
            addView(actionButton("Unlock") { unlock() })
        })
    }

    private fun showJournalPinDialog() {
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(12), dp(20), dp(4))
        }
        fun pinField(hintText: String) = input(hintText).apply {
            inputType = InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_VARIATION_PASSWORD
            typeface = Typeface.create("sans-serif", Typeface.NORMAL)
        }
        val p1 = pinField("4-8 digits")
        val p2 = pinField("Repeat it")
        root.addView(field("Journal PIN", p1))
        root.addView(field("Confirm", p2))
        root.addView(label("For reading past entries. It can't be reset, so choose one you will remember.", 12f, faint, false))
        android.app.AlertDialog.Builder(this)
            .setTitle("Journal PIN")
            .setView(root)
            .setPositiveButton("Save") { _, _ ->
                val a = p1.text.toString().trim()
                when {
                    !a.matches(Regex("\\d{4,8}")) -> statusText.text = "PIN must be 4-8 digits."
                    a != p2.text.toString().trim() -> statusText.text = "The PINs are different. Try again."
                    else -> {
                        journal.setPin(a)
                        journalUnlocked = true
                        statusText.text = "Journal locked with a PIN."
                        renderJournal()
                    }
                }
            }
            .setNegativeButton("Cancel", null)
            .show()
    }

    // ═══════════════════════════════════════════════════════════════════════
    // Harbor - somewhere to land on a hard day. Answers come from the PC's
    // local model over Wi-Fi; helplines work here even when the PC can't.
    // ═══════════════════════════════════════════════════════════════════════
    private val harborPrefs by lazy { getSharedPreferences("apex_harbor", Context.MODE_PRIVATE) }
    private val harborMessages = ArrayList<Pair<String, String>>() // role, text
    private var harborDialog: android.app.Dialog? = null
    private val harborHelplines = listOf(
        Triple("Tele-MANAS", "14416", "Free, 24×7 mental-health line"),
        Triple("KIRAN", "18005990019", "Free, 24×7 · 1800-599-0019"),
        Triple("Emergency", "112", "If you might act on these thoughts"),
    )
    private val callLogPermLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            harborPrefs.edit().putBoolean("calls", granted).apply()
            if (granted) shareCallSummary(force = true) else statusText.text = "Call history stays private to this phone."
        }

    private fun shareCallSummary(force: Boolean = false) {
        if (!harborPrefs.getBoolean("calls", false)) return
        if (checkSelfPermission(Manifest.permission.READ_CALL_LOG) != PackageManager.PERMISSION_GRANTED) return
        val today = java.time.LocalDate.now().toString()
        if (!force && harborPrefs.getString("calls_sent", null) == today) return
        scope.launch {
            val ok = withContext(Dispatchers.IO) {
                runCatching { lanLink.harborCalls(HarborCalls.summarize(this@MainActivity)) }.isSuccess
            }
            if (ok) harborPrefs.edit().putString("calls_sent", today).apply()
        }
    }

    private fun dial(number: String) {
        runCatching { startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:$number"))) }
    }

    // Harbor reads private things, so it opens only behind the journal PIN.
    private fun openHarborLocked() {
        when {
            journal.pinHash == null -> showJournalPinDialog()
            journalUnlocked -> openHarbor()
            else -> {
                val pin = input("Journal PIN").apply {
                    inputType = InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_VARIATION_PASSWORD
                    typeface = Typeface.create("sans-serif", Typeface.NORMAL)
                }
                val box = LinearLayout(this).apply { setPadding(dp(20), dp(8), dp(20), 0); addView(pin) }
                android.app.AlertDialog.Builder(this)
                    .setTitle("Unlock Harbor")
                    .setView(box)
                    .setPositiveButton("Unlock") { _, _ ->
                        if (journal.checkPin(pin.text.toString().trim())) {
                            journalUnlocked = true
                            renderJournal()
                            openHarbor()
                        } else statusText.text = "Wrong PIN."
                    }
                    .setNegativeButton("Cancel", null)
                    .show()
            }
        }
    }

    private fun openHarbor(opening: String? = null) {
        val dialog = android.app.Dialog(this, android.R.style.Theme_DeviceDefault_NoActionBar)
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(bg)
            setPadding(dp(16), dp(12), dp(16), dp(12))
        }
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val b = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime())
            v.setPadding(dp(16) + b.left, dp(12) + b.top, dp(16) + b.right, dp(12) + b.bottom)
            insets
        }
        val head = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
        head.addView(LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            addView(label("Private chat", 22f, textColor, true))
        })
        head.addView(iconButton("✕", "Close") { dialog.dismiss() })
        root.addView(head)
        root.addView(space(10))

        val crisisBox = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(14), dp(12), dp(14), dp(12))
            background = rounded(tint(red, 40), dp(18), tint(red, 120))
            visibility = View.GONE
            addView(label("You deserve to be safe right now. You don't have to carry this alone.", 14f, textColor, true))
            addView(space(8))
            harborHelplines.forEach { (name, number, note) ->
                addView(LinearLayout(this@MainActivity).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER_VERTICAL
                    setPadding(0, dp(4), 0, dp(4))
                    addView(LinearLayout(this@MainActivity).apply {
                        orientation = LinearLayout.VERTICAL
                        layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                        addView(label(name, 13.5f, textColor, true))
                        addView(label(note, 12f, muted, false))
                    })
                    addView(baseButton("Call", red, bg) { dial(number) }.apply { minHeight = dp(40) })
                })
            }
        }
        root.addView(crisisBox)

        val transcript = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(0, dp(8), 0, dp(8)) }
        val scroll = ScrollView(this).apply {
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f)
            addView(transcript)
        }
        root.addView(scroll)

        fun bubble(role: String, text: String): TextView = label(text, 14.5f, textColor, false).apply {
            setPadding(dp(14), dp(10), dp(14), dp(10))
            setLineSpacing(dp(3).toFloat(), 1f)
            background = rounded(if (role == "user") accentSoft else panel2, dp(18), Color.TRANSPARENT)
            setTextIsSelectable(true)
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).also {
                it.gravity = if (role == "user") Gravity.END else Gravity.START
                it.setMargins(if (role == "user") dp(48) else 0, dp(5), if (role == "user") 0 else dp(36), dp(5))
            }
        }
        lateinit var sendText: (String) -> Unit
        fun renderEmpty() {
            transcript.addView(label("What's weighing on you?", 17f, textColor, true).apply { setPadding(dp(4), dp(20), dp(4), dp(4)) })
            transcript.addView(label("Say it however it comes out.", 13f, muted, false).apply { setPadding(dp(4), 0, dp(4), dp(12)) })
            listOf("I feel really low today", "I can't stop overthinking", "I feel lonely", "I just need to vent").forEach { s ->
                transcript.addView(label(s, 13.5f, accent, false).apply {
                    setPadding(dp(14), dp(10), dp(14), dp(10))
                    background = rippleRounded(panel, dp(16), border)
                    layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT)
                        .also { it.setMargins(0, 0, 0, dp(8)) }
                    setOnClickListener { sendText(s) }
                })
            }
        }
        if (harborMessages.isEmpty()) renderEmpty()
        else harborMessages.forEach { (r, t) -> transcript.addView(bubble(r, t)) }

        val input = input("Type anything…").apply {
            setSingleLine(false)
            maxLines = 5
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }
        var busy = false
        sendText = { raw ->
            val text = raw.trim()
            if (text.isNotEmpty() && !busy) {
                if (harborMessages.isEmpty()) transcript.removeAllViews()
                busy = true
                harborMessages.add("user" to text)
                transcript.addView(bubble("user", text))
                val pending = bubble("assistant", "…")
                transcript.addView(pending)
                input.setText("")
                scroll.post { scroll.fullScroll(View.FOCUS_DOWN) }
                val history = org.json.JSONArray().apply {
                    harborMessages.takeLast(12).forEach { (r, t) -> put(JSONObject().put("role", r).put("content", t)) }
                }
                scope.launch {
                    val res = withContext(Dispatchers.IO) { runCatching { lanLink.harborChat(history) } }
                    busy = false
                    res.onSuccess { json ->
                        val answer = json.optString("content").ifBlank { "I'm here. Tell me more?" }
                        pending.text = answer
                        harborMessages.add("assistant" to answer)
                        if (json.optBoolean("crisis")) { crisisBox.visibility = View.VISIBLE; hapticPress(crisisBox) }
                        json.optJSONArray("refs")?.let { refs ->
                            if (refs.length() > 0) transcript.addView(label(
                                (0 until refs.length()).joinToString("\n") { i -> refs.getJSONObject(i).let { "[${it.optInt("n")}] ${it.optString("label")}" } },
                                12f, faint, false,
                            ).apply { setPadding(dp(6), 0, dp(6), dp(6)) })
                        }
                    }.onFailure { e ->
                        pending.text = "I can't reach your PC right now.\n\nYou still matter right now. Take one slow breath. If it's heavy, the numbers below are free and always open."
                        harborMessages.removeAt(harborMessages.lastIndex)
                    }
                    // Crisis words get the helplines immediately, model or not.
                    if (Regex("(?i)(kill(ing)? myself|suicid|end (it all|my life)|want(ed)? to die|don'?t want to (live|be alive)|self[- ]?harm|hurt(ing)? myself|mar ?ja(na|unga|ungi)|jeena nahi|khatam kar)").containsMatchIn(text)) {
                        crisisBox.visibility = View.VISIBLE
                    }
                    scroll.post { scroll.fullScroll(View.FOCUS_DOWN) }
                }
            }
        }
        val composer = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.BOTTOM; setPadding(0, dp(8), 0, dp(6)) }
        composer.addView(input)
        composer.addView(View(this).apply { layoutParams = LinearLayout.LayoutParams(dp(8), 1) })
        composer.addView(actionButton("Send") { sendText(input.text.toString()) })
        root.addView(composer)

        val foot = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
        foot.addView(label("Share call history with your PC", 12.5f, faint, false).apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        })
        foot.addView(android.widget.Switch(this).apply {
            isChecked = harborPrefs.getBoolean("calls", false) &&
                checkSelfPermission(Manifest.permission.READ_CALL_LOG) == PackageManager.PERMISSION_GRANTED
            tintSwitch(this)
            setOnCheckedChangeListener { b, on ->
                if (!b.isPressed) return@setOnCheckedChangeListener
                if (on) callLogPermLauncher.launch(Manifest.permission.READ_CALL_LOG)
                else harborPrefs.edit().putBoolean("calls", false).apply()
            }
        })
        root.addView(foot)
        root.addView(label("Need someone now? Tele-MANAS 14416, KIRAN 1800-599-0019, or 112. Tap to call.", 12.5f, muted, false).apply {
            setPadding(0, dp(4), 0, 0)
            setOnClickListener { dial("14416") }
        })

        harborDialog?.dismiss()
        harborDialog = dialog
        dialog.setContentView(root)
        dialog.window?.apply {
            setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
            setBackgroundDrawable(android.graphics.drawable.ColorDrawable(bg))
            setSoftInputMode(android.view.WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
        }
        dialog.show()
        shareCallSummary()
        if (!opening.isNullOrBlank()) sendText(opening)
    }

    // ═══════════════════════════════════════════════════════════════════════
    // Progress - the desktop's points: level, streaks, achievements
    // ═══════════════════════════════════════════════════════════════════════
    private val progressPrefs by lazy { getSharedPreferences("apex_progress", Context.MODE_PRIVATE) }
    private val badgeEmoji = mapOf(
        "first-steps" to "🌱", "journal-7" to "✍️", "journal-30" to "📖", "practice-7" to "💪",
        "solves-50" to "🧩", "tasks-100" to "✅", "focus-10h" to "🎯", "focus-50h" to "🌊",
        "active-14" to "🔥", "peers-5" to "🔭", "followups-10" to "🤝", "big-day" to "⚡",
    )

    private fun loadProgress() {
        if (store.token.isNullOrBlank() && !lanLink.linked) return
        scope.launch {
            val json = runCatching { client().progress() }.getOrNull() ?: return@launch
            progressPrefs.edit().putString("json", json.toString()).apply()
            renderProgress()
            celebrateUnlocks(json)
        }
    }

    // New badges and level-ups since last time get confetti. The first load
    // only records what is already earned, so old badges don't all fire at once.
    private fun celebrateUnlocks(json: JSONObject) {
        val earned = json.optJSONArray("achievements")?.let { arr ->
            (0 until arr.length()).map { arr.getJSONObject(it) }.filter { it.optBoolean("earned") }
        }.orEmpty()
        val level = json.optJSONObject("level")?.optInt("level", 1) ?: 1
        val seen = progressPrefs.getStringSet("seen_badges", null)
        val seenLevel = progressPrefs.getInt("seen_level", 0)
        progressPrefs.edit()
            .putStringSet("seen_badges", earned.map { it.optString("id") }.toSet())
            .putInt("seen_level", level).apply()
        if (seen == null) return
        val fresh = earned.firstOrNull { it.optString("id") !in seen }
        when {
            fresh != null -> {
                confetti.post { confetti.rain() }
                cheers.show("Achievement unlocked: ${fresh.optString("label")}", badgeEmoji[fresh.optString("id")] ?: "🏅", fresh.optString("detail"), amber)
            }
            seenLevel in 1 until level -> {
                confetti.post { confetti.cannons() }
                cheers.show("Level $level!", "🚀", "Points from every device add up.", accent)
            }
        }
    }

    private fun renderProgress() {
        renderScene()
        if (!::progressBox.isInitialized) return
        progressBox.removeAllViews()
        val json = progressPrefs.getString("json", null)?.let { runCatching { JSONObject(it) }.getOrNull() }
        if (json == null) {
            progressBox.addView(emptyState("Shows after the first sync"))
            return
        }
        val lvl = json.optJSONObject("level") ?: JSONObject()
        val level = lvl.optInt("level", 1)
        val into = lvl.optInt("into", 0)
        val span = lvl.optInt("span", 100).coerceAtLeast(1)
        val today = json.optJSONObject("today")?.optInt("total", 0) ?: 0
        pointsSummary.text = "Level $level"
        val goal = json.optInt("goal", 80).coerceAtLeast(1)

        val top = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
        val ringBox = FrameLayout(this).apply { layoutParams = LinearLayout.LayoutParams(dp(76), dp(76)) }
        val ring = RingView(this, tint(accent, 46), accent, 7f)
        ringBox.addView(ring, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        ringBox.addView(LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            addView(label("$level", 24f, textColor, true).apply { gravity = Gravity.CENTER })
        }, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        ring.post { ring.setProgress(into.toFloat() / span) }
        top.addView(ringBox)
        top.addView(View(this).apply { layoutParams = LinearLayout.LayoutParams(dp(16), 1) })
        val col = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }
        col.addView(label("${json.optInt("total")} XP", 20f, textColor, true).apply { countTo(json.optInt("total"), " XP") })
        col.addView(label("${span - into} XP to level ${level + 1}", 12f, muted, false))
        col.addView(space(10))
        col.addView(label("$today of $goal today", 12f, muted, false))
        col.addView(space(5))
        col.addView(thinBar(today.toFloat() / goal, amber))
        top.addView(col)
        progressBox.addView(top)

        val streaks = json.optJSONObject("streaks")
        val running = listOf("active" to "Active", "journal" to "Journal", "focus" to "Focus", "practice" to "Practice").mapNotNull { (key, name) ->
            streaks?.optJSONObject(key)?.optInt("current", 0)?.takeIf { it > 0 }?.let { "$name $it" }
        }
        if (running.isNotEmpty()) progressBox.addView(planRow("Days in a row", running.joinToString("  ·  "), null, "flame").apply { setPadding(0, dp(14), 0, 0) })

        json.optJSONArray("achievements")?.let { arr ->
            val all = (0 until arr.length()).map { arr.getJSONObject(it) }
            all.firstOrNull { !it.optBoolean("earned") }?.let {
                progressBox.addView(planRow("Next: ${it.optString("label")}", it.optString("detail"), null, "medal"))
            }
        }

        json.optJSONArray("days")?.let { arr ->
            val values = (0 until arr.length()).map { arr.getJSONObject(it).optInt("total") }
            if (values.any { it > 0 }) {
                progressBox.addView(space(16))
                progressBox.addView(MiniBars(this, accent, tint(accent, 70)).apply {
                    layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(38))
                    post { setValues(values) }
                })
                progressBox.addView(space(4))
                progressBox.addView(label("Last 14 days, ${json.optInt("week")} points this week", 12f, muted, false))
            }
        }
    }

    private fun thinBar(fraction: Float, color: Int): View {
        val f = fraction.coerceIn(0f, 1f)
        return LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            weightSum = 1f
            background = rounded(tint(color, 40), dp(3), Color.TRANSPARENT)
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(6))
            if (f > 0f) addView(View(this@MainActivity).apply {
                background = rounded(color, dp(3), Color.TRANSPARENT)
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, f)
            })
        }
    }

    private fun renderJournalNudge() {
        if (!::journalNudge.isInitialized) return
        val entries = journal.all()
        val today = java.time.LocalDate.now().toString()
        val n = entries.count { it.date == today }
        journalNudge.text = if (n == 0) "Nothing today" else "$n today"
    }

    private fun launchJournalDictation() {
        pendingVoiceJournal = true
        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE, Locale.getDefault())
            .putExtra(RecognizerIntent.EXTRA_PROMPT, "Speak your entry")
        runCatching { speechLauncher.launch(intent) }.onFailure {
            pendingVoiceJournal = false
            statusText.text = "Dictation unavailable on this phone."
        }
    }

    private fun startRecording() {
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            micPermLauncher.launch(Manifest.permission.RECORD_AUDIO)
            return
        }
        stopPlayback()
        // One clip per entry: a new recording replaces the unsaved one.
        journalAudio?.delete()
        journalAudio = null
        try {
            recorder.start(journal.newRecordingFile())
        } catch (t: Throwable) {
            recorder.cancel()
            statusText.text = "Couldn't start recording: ${t.message}"
            return
        }
        hapticConfirm()
        renderJournal()
        contentFrame.post(recordTick)
    }

    private fun stopRecording() {
        val file = recorder.file
        val secs = recorder.stop()
        contentFrame.removeCallbacks(recordTick)
        if (secs > 0 && file != null) {
            journalAudio = file
            journalAudioSeconds = secs
        } else statusText.text = "Recording too short."
        renderJournal()
    }

    private fun togglePlayback(file: java.io.File) {
        if (playingFile == file.absolutePath) { stopPlayback(); renderJournal(); return }
        stopPlayback()
        player = runCatching {
            android.media.MediaPlayer().apply {
                setDataSource(file.absolutePath)
                setOnCompletionListener { stopPlayback(); renderJournal() }
                prepare()
                start()
            }
        }.getOrElse { statusText.text = "Can't play this clip."; null }
        playingFile = if (player != null) file.absolutePath else null
        renderJournal()
    }

    private fun stopPlayback() {
        player?.let { runCatching { it.stop() }; it.release() }
        player = null
        playingFile = null
    }

    private fun saveJournalEntry() {
        if (recorder.isRecording) stopRecording()
        val text = journalDraft.trim()
        if (text.isEmpty() && journalAudio == null) { statusText.text = "Write something or record a voice note first."; return }
        journal.add(text, null, journalAudio, journalAudioSeconds)
        hapticConfirm()
        journalDraft = ""; journalAudio = null; journalAudioSeconds = 0; journalWriting = false
        currentFocus?.let { v ->
            (getSystemService(Context.INPUT_METHOD_SERVICE) as android.view.inputmethod.InputMethodManager)
                .hideSoftInputFromWindow(v.windowToken, 0)
        }
        statusText.text = ""
        renderJournal()
        renderJournalNudge()
        val (head, sub) = CheerLines.journal(journal.streak())
        val milestone = journal.streak() in setOf(3, 7, 14, 21, 30, 50, 100)
        if (milestone) confetti.post { confetti.rain(colors = ConfettiView.FIRE) } else confetti.post { confetti.burst(confetti.width / 2f, confetti.height * 0.75f, 40) }
        cheers.show(head, if (milestone) "🔥" else "✍️", sub, pink)
        syncJournal(quiet = true)
    }

    private fun syncJournal(quiet: Boolean = false) {
        if (store.token.isNullOrBlank()) return
        scope.launch {
            val before = journal.all()
            val r = JournalSync.run(journal, client())
            // Re-render only on change, so a sync never yanks focus mid-typing.
            if (journal.all() != before) { renderJournal(); renderJournalNudge() }
            if (!quiet || r.sent > 0) statusText.text = when {
                r.failed > 0 -> "Journal: ${r.failed} entr${if (r.failed == 1) "y" else "ies"} waiting to upload."
                r.sent > 0 -> "Journal: sent ${r.sent} to the desktop."
                else -> "Journal is up to date."
            }
        }
    }

    // ═══════════════════════════════════════════════════════════════════════
    // Notes - full mobile day-note access synced through the API
    // ═══════════════════════════════════════════════════════════════════════
    private fun buildNotesTab(): LinearLayout = tabColumn {
        noteComposerRow = composerRow("New note") { openNoteEditor(null) }
        addView(noteComposerRow)
        noteEditorCard = card {
            visibility = View.GONE
            noteTitleInput = input("Title").apply {
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 17f)
                typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
                background = null
                onFocusChangeListener = null
                setPadding(0, 0, 0, dp(4))
            }
            addView(noteTitleInput)
            noteBodyInput = input("Write").apply {
                setSingleLine(false)
                minLines = 4
                gravity = Gravity.TOP
                inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
                background = null
                onFocusChangeListener = null
                setPadding(0, 0, 0, dp(12))
                setLineSpacing(dp(3).toFloat(), 1f)
            }
            addView(noteBodyInput)
            addView(composerActions({ clearNoteEditor() }, "Save") { saveNoteFromEditor() })
        }
        addView(noteEditorCard)
        noteSearchInput = input("Search").apply {
            visibility = View.GONE
            (LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)).also { it.setMargins(0, 0, 0, dp(6)); layoutParams = it }
            addTextChangedListener(object : android.text.TextWatcher {
                override fun beforeTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
                override fun onTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
                override fun afterTextChanged(s: android.text.Editable?) { renderNotesList() }
            })
        }
        addView(noteSearchInput)
        notesListBox = LinearLayout(this@MainActivity).apply { orientation = LinearLayout.VERTICAL }
        addView(notesListBox)
        renderNotesList()
    }

    private fun openNoteEditor(note: ApexNote?) {
        editingNoteId = note?.id
        noteTitleInput.setText(note?.title.orEmpty())
        noteBodyInput.setText(note?.body.orEmpty())
        noteComposerRow.visibility = View.GONE
        noteEditorCard.visibility = View.VISIBLE
        focusAndType(if (note == null) noteTitleInput else noteBodyInput)
        tabColumnOf(tabViews["notes"] ?: return)?.parent?.let { (it as? ScrollView)?.smoothScrollTo(0, 0) }
    }

    private fun clearNoteEditor() {
        editingNoteId = null
        if (::noteTitleInput.isInitialized) noteTitleInput.setText("")
        if (::noteBodyInput.isInitialized) noteBodyInput.setText("")
        hideKeyboard()
        if (::noteEditorCard.isInitialized) { noteEditorCard.visibility = View.GONE; noteComposerRow.visibility = View.VISIBLE }
    }

    private fun renderNotesList() {
        if (!::notesListBox.isInitialized) return
        notesListBox.removeAllViews()
        val all = notes.filter { it.body.isNotBlank() }
        val q = noteSearchInput.text.toString().trim().lowercase()
        noteSearchInput.visibility = if (all.size > 5 || q.isNotBlank()) View.VISIBLE else View.GONE
        val visible = all.filter { q.isBlank() || it.body.lowercase().contains(q) || (it.title ?: "").lowercase().contains(q) }
        if (visible.isEmpty()) { notesListBox.addView(emptyState(if (q.isBlank()) "No notes yet" else "No notes match", if (q.isBlank()) R.drawable.spot_book else 0)); return }
        val monthAgo = java.time.LocalDate.now().minusDays(30).toString()
        val (recent, older) = visible.sortedByDescending { it.date }.partition { it.date >= monthAgo || q.isNotBlank() }
        recent.forEach { notesListBox.addView(noteCard(it)); notesListBox.addView(hairline()) }
        if (older.isNotEmpty()) {
            val f = fold("notes.Older", "Older", recent.isEmpty())
            f.summary.text = "${older.size}"
            older.forEach { f.body.addView(noteCard(it)) }
            notesListBox.addView(f.view)
        }
    }

    private fun noteCard(note: ApexNote): LinearLayout {
        val lines = note.body.trim().lines()
        val title = note.title?.takeIf { it.isNotBlank() } ?: lines.firstOrNull().orEmpty().take(60).ifBlank { "Untitled" }
        val preview = lines.joinToString(" ").trim().removePrefix(title).trim()
        return LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(0, dp(12), 0, dp(12))
            addView(LinearLayout(this@MainActivity).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                addView(label(title, 14.5f, textColor, false).apply {
                    maxLines = 1
                    ellipsize = android.text.TextUtils.TruncateAt.END
                    layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                })
                addView(label(prettyDay(note.date), 12f, faint, false).apply { setPadding(dp(12), 0, 0, 0) })
            })
            if (preview.isNotBlank()) addView(label(preview, 12.5f, muted, false).apply {
                maxLines = 1
                ellipsize = android.text.TextUtils.TruncateAt.END
            })
            setOnClickListener { hapticTap(this); openNoteEditor(note) }
            setOnLongClickListener { anchor ->
                hapticPress(anchor)
                PopupMenu(this@MainActivity, anchor).apply {
                    menu.add(0, 2, 1, "Turn into a task")
                    menu.add(0, 3, 2, "Delete")
                    setOnMenuItemClickListener { item ->
                        when (item.itemId) {
                            2 -> addTaskFromText(title, "Task added")
                            3 -> note.id?.let { deleteNote(it) }
                        }
                        true
                    }
                    show()
                }
                true
            }
        }
    }

    private fun prettyDay(iso: String): String {
        val today = java.time.LocalDate.now().toString()
        val yesterday = java.time.LocalDate.now().minusDays(1).toString()
        return when (iso) {
            today -> "Today"
            yesterday -> "Yesterday"
            else -> dayLabel(iso)
        }
    }

    private fun saveNoteFromEditor() {
        val body = noteBodyInput.text.toString().trim()
        if (body.isBlank()) return
        if (store.token.isNullOrBlank()) { statusText.text = "Connect your desktop in Settings first."; return }
        val title = noteTitleInput.text.toString().trim()
            .ifBlank { body.lineSequence().firstOrNull().orEmpty().take(80) }
            .ifBlank { "Phone note" }
        val noteId = editingNoteId
        runTask(if (noteId == null) "Saving note..." else "Updating note...") {
            val saved = client().saveNote(ApexNote(
                id = noteId,
                date = java.time.LocalDate.now().toString(),
                title = title,
                body = body,
                kind = "day_note",
                source = "mobile",
            ))
            clearNoteEditor()
            notes = listOf(saved) + notes.filter { it.id != saved.id }
            renderNotesList()
            statusText.text = "Note saved."
        }
    }

    private fun deleteNote(id: String) {
        if (store.token.isNullOrBlank()) { statusText.text = "Connect your desktop in Settings first."; return }
        runTask("Deleting note...") {
            client().deleteNote(id)
            if (editingNoteId == id) {
                editingNoteId = null
                if (::noteTitleInput.isInitialized) noteTitleInput.setText("")
                if (::noteBodyInput.isInitialized) noteBodyInput.setText("")
            }
            notes = notes.filter { it.id != id }
            renderNotesList()
            statusText.text = "Note deleted."
        }
    }

    // Wake and sleep as two tiles: tap the time to change it, the switch arms
    // it. Sound / style / snooze live in each tile's long-press and in "More".
    private fun renderScheduleControls() {
        if (!::scheduleBox.isInitialized) return
        scheduleBox.removeAllViews()
        val routine = currentRoutine
        val customs = store.customAlarms.sortedBy { it.hhmm }
        val on = listOfNotNull(
            (routine?.wakeTime ?: store.lastWakeTime).takeIf { store.wakeAlarmEnabled },
            (routine?.sleepTime ?: store.lastSleepTime).takeIf { store.sleepReminderEnabled },
        ) + customs.filter { it.enabled }.map { it.hhmm }
        if (::alarmSummary.isInitialized) alarmSummary.text = if (on.isEmpty()) "All off" else on.joinToString(", ")
        scheduleBox.addView(alarmRow(
            "Wake", routine?.wakeTime ?: store.lastWakeTime, store.wakeAlarmEnabled,
            onTime = { showTimePicker("wake") },
            onToggle = { v -> store.wakeAlarmEnabled = v; RoutineAlarmScheduler.reconcile(this); renderScheduleControls() },
            onMore = { v -> showRoutineAlarmMenu("wake", v) },
        ))
        scheduleBox.addView(alarmRow(
            "Sleep", routine?.sleepTime ?: store.lastSleepTime, store.sleepReminderEnabled,
            onTime = { showTimePicker("sleep") },
            onToggle = { v -> store.sleepReminderEnabled = v; RoutineAlarmScheduler.reconcile(this); renderScheduleControls() },
            onMore = { v -> showRoutineAlarmMenu("sleep", v) },
        ))
        customs.forEach { scheduleBox.addView(customAlarmRow(it)) }
        scheduleBox.addView(LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            addView(linkText("Add alarm") { showAlarmEditor(null) })
            addView(View(this@MainActivity).apply { layoutParams = LinearLayout.LayoutParams(0, 1, 1f) })
            addView(linkText("Options") { showAlarmMore(it) })
        })
    }

    private fun alarmRow(
        title: String, time: String?, on: Boolean,
        onTime: () -> Unit, onToggle: (Boolean) -> Unit, onMore: (View) -> Unit,
    ): LinearLayout = LinearLayout(this).apply {
        orientation = LinearLayout.HORIZONTAL
        gravity = Gravity.CENTER_VERTICAL
        minimumHeight = dp(56)
        addView(tile(if (title == "Wake") "sun" else "moon", !on))
        addView(label(time ?: "--:--", 20f, if (on) textColor else muted, false).apply {
            layoutParams = LinearLayout.LayoutParams(dp(84), ViewGroup.LayoutParams.WRAP_CONTENT)
        })
        addView(label(title, 14f, muted, false).apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        })
        addView(android.widget.Switch(this@MainActivity).apply {
            isChecked = on
            contentDescription = "$title alarm"
            tintSwitch(this)
            setOnCheckedChangeListener { b, v -> if (b.isPressed) { hapticTap(b); b.post { onToggle(v) } } }
        })
        setOnClickListener { hapticTap(this); onTime() }
        setOnLongClickListener { onMore(it); true }
    }

    private fun showRoutineAlarmMenu(kind: String, anchor: View) {
        val wake = kind == "wake"
        val loud = if (wake) store.wakeStyle == "alarm" else store.sleepStyle == "alarm"
        PopupMenu(this, anchor).apply {
            menu.add(0, 1, 0, if (loud) "Make it a quiet reminder" else "Make it a loud alarm")
            if (wake) menu.add(0, 2, 1, "Alarm sound")
            fun ask(first: Int, title: String, picks: List<Int>, now: Int) = menu.addSubMenu(title).apply {
                picks.forEach { add(first, first + it, it, if (it == 0) "Off" else "$it min").isChecked = it == now }
                setGroupCheckable(first, true, true)
            }
            if (wake) ask(1000, "Snooze, ${store.snoozeMinutes} min", listOf(5, 10, 15, 20), store.snoozeMinutes)
            if (wake) ask(2000, "Notice before, " + (store.wakePreReminderMinutes.takeIf { it > 0 }?.let { "$it min" } ?: "off"), listOf(0, 15, 30, 60, 120), store.wakePreReminderMinutes)
            setOnMenuItemClickListener { item ->
                when (item.itemId) {
                    1 -> if (wake) store.wakeStyle = if (loud) "quiet" else "alarm" else store.sleepStyle = if (loud) "quiet" else "alarm"
                    2 -> pickWakeRingtone()
                    in 1000..1999 -> store.snoozeMinutes = item.itemId - 1000
                    in 2000..2999 -> { store.wakePreReminderMinutes = item.itemId - 2000; RoutineAlarmScheduler.reconcile(this@MainActivity) }
                }
                renderScheduleControls()
                true
            }
            show()
        }
    }

    private fun showAlarmMore(anchor: View) {
        PopupMenu(this, anchor).apply {
            menu.add(0, 1, 0, "Ring the wake alarm now")
            menu.add(0, 2, 1, if (store.alarmPinHash == null) "Set an alarm PIN" else "Change alarm PIN")
            menu.add(0, 3, 2, if (store.quietVibrate) "Make quiet reminders silent" else "Make quiet reminders vibrate")
            menu.add(0, 4, 3, "Wake alarm options")
            setOnMenuItemClickListener { item ->
                when (item.itemId) {
                    1 -> {
                        AlarmRingService.ring(this@MainActivity, "wake_alarm")
                        statusText.text = "Test alarm ringing. Dismiss it from the alarm screen or notification."
                    }
                    2 -> showSetPinDialog()
                    3 -> { store.quietVibrate = !store.quietVibrate; renderScheduleControls() }
                    4 -> showRoutineAlarmMenu("wake", anchor)
                }
                true
            }
            show()
        }
    }

    private fun customAlarmRow(a: CustomAlarm): LinearLayout {
        return LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            minimumHeight = dp(56)
            addView(tile("bell", !a.enabled))
            addView(label(a.hhmm, 20f, if (a.enabled) textColor else muted, false).apply {
                layoutParams = LinearLayout.LayoutParams(dp(84), ViewGroup.LayoutParams.WRAP_CONTENT)
            })
            addView(LinearLayout(this@MainActivity).apply {
                orientation = LinearLayout.VERTICAL
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                addView(label(a.label, 14f, muted, false))
                addView(label(RoutineAlarmScheduler.describeDays(a) + if (a.hard) ", needs PIN" else "", 12f, faint, false))
            })
            addView(android.widget.Switch(this@MainActivity).apply {
                isChecked = a.enabled
                tintSwitch(this)
                setOnCheckedChangeListener { buttonView, on ->
                    if (!buttonView.isPressed) return@setOnCheckedChangeListener
                    hapticTap(buttonView)
                    store.upsertAlarm(a.copy(enabled = on))
                    if (on) RoutineAlarmScheduler.scheduleCustom(this@MainActivity, a.copy(enabled = true))
                    else RoutineAlarmScheduler.cancelCustom(this@MainActivity, a.id)
                    renderScheduleControls()
                    statusText.text = "${a.label} ${if (on) "set for ${a.hhmm}" else "off"}."
                }
            })
            setOnClickListener {
                hapticTap(this)
                showAlarmEditor(a)
            }
            setOnLongClickListener {
                android.app.AlertDialog.Builder(this@MainActivity)
                    .setTitle("Delete ${a.label}?")
                    .setPositiveButton("Delete") { _, _ ->
                        RoutineAlarmScheduler.cancelCustom(this@MainActivity, a.id)
                        store.removeAlarm(a.id)
                        renderScheduleControls()
                        statusText.text = "Alarm deleted."
                    }
                    .setNegativeButton("Cancel", null)
                    .show()
                true
            }
        }
    }

    // ── custom alarm editor ──────────────────────────────────────────────
    private fun showAlarmEditor(existing: CustomAlarm?) {
        var hhmm = existing?.hhmm ?: "08:00"
        var hard = existing?.hard ?: false
        var once = existing?.once ?: false
        var soundUri = existing?.soundUri
        val pickedDays = (existing?.days ?: emptyList()).toMutableSet()

        val pad = dp(20)
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(pad, dp(12), pad, dp(4))
        }
        val labelInput = input("Gym").apply {
            setText(existing?.label ?: "")
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
        }
        root.addView(field("Name", labelInput))

        val timeBtn = quietButton("Time $hhmm") {}
        timeBtn.setOnClickListener {
            val parts = hhmm.split(":")
            android.app.TimePickerDialog(this, { _, h, m ->
                hhmm = String.format("%02d:%02d", h, m)
                timeBtn.text = "Time $hhmm"
            }, parts[0].toIntOrNull() ?: 8, parts.getOrNull(1)?.toIntOrNull() ?: 0, true).show()
        }
        root.addView(timeBtn.fullWidth())
        root.addView(space(8))

        // Per-alarm sound. Null falls back to the shared wake sound at ring time.
        fun soundLabel() = "Sound: " +
            (soundUri?.let { ringtoneTitle(runCatching { Uri.parse(it) }.getOrNull()) } ?: "Default alarm")
        val soundBtn = quietButton(soundLabel()) {}
        soundBtn.setOnClickListener {
            pickSound(soundUri?.let { runCatching { Uri.parse(it) }.getOrNull() }) { uri, _ ->
                soundUri = uri?.toString()
                soundBtn.text = soundLabel()
            }
        }
        root.addView(soundBtn.fullWidth())
        root.addView(space(12))

        root.addView(label("Days, none means every day", 12.5f, muted, false))
        root.addView(space(6))
        val daysBar = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        val dayNames = listOf("M", "T", "W", "T", "F", "S", "S")
        lateinit var refreshDays: () -> Unit
        val dayChips = dayNames.mapIndexed { i, name ->
            val iso = i + 1
            baseButton(name, panel2, textColor) {
                if (!pickedDays.add(iso)) pickedDays.remove(iso)
                refreshDays()
            }.apply {
                minHeight = dp(36)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                    .also { it.marginEnd = dp(4) }
            }
        }
        refreshDays = {
            dayChips.forEachIndexed { i, c ->
                val active = (i + 1) in pickedDays
                c.background = rippleRounded(if (active) accent else panel2, dp(10), Color.TRANSPARENT)
                c.setTextColor(if (active) bg else textColor)
            }
        }
        dayChips.forEach { daysBar.addView(it) }
        refreshDays()
        root.addView(daysBar)
        root.addView(space(12))

        root.addView(toggleRow("Ring once", "", once) { once = it })
        root.addView(space(6))
        lateinit var hardToggleRefresh: () -> Unit
        val hardRow = toggleRow(
            "Needs a PIN to stop",
            "No snooze. Rings again every 3 minutes.",
            hard,
        ) { on ->
            if (on && store.alarmPinHash == null) {
                showSetPinDialog(
                    onSet = { hard = true },
                    onCancel = { hard = false; hardToggleRefresh() },
                )
            } else hard = on
        }
        hardToggleRefresh = {
            (hardRow.getChildAt(1) as? android.widget.Switch)?.isChecked = hard
        }
        root.addView(hardRow)

        val builder = android.app.AlertDialog.Builder(this)
            .setTitle(if (existing == null) "New alarm" else "Edit alarm")
            .setView(ScrollView(this).apply { addView(root) })
            .setPositiveButton("Save") { _, _ ->
                val alarm = CustomAlarm(
                    id = existing?.id ?: "a${System.currentTimeMillis()}",
                    label = labelInput.text.toString().trim().ifBlank { "Alarm" }.take(60),
                    hhmm = hhmm,
                    enabled = true,
                    hard = hard,
                    days = pickedDays.sorted(),
                    once = once,
                    soundUri = soundUri,
                )
                store.upsertAlarm(alarm)
                RoutineAlarmScheduler.scheduleCustom(this, alarm)
                renderScheduleControls()
                statusText.text = "${alarm.label} set for ${alarm.hhmm}" +
                    (if (alarm.hard) ", PIN needed" else "") + "."
            }
            .setNegativeButton("Cancel", null)
        // Discoverable delete (long-press on the row still works too). Goes
        // through cancelCustom so the schedule + any pending snooze are dropped
        // and a live ring is stopped — no stale alarm left behind.
        if (existing != null) {
            builder.setNeutralButton("Delete") { _, _ ->
                RoutineAlarmScheduler.cancelCustom(this, existing.id)
                store.removeAlarm(existing.id)
                renderScheduleControls()
                statusText.text = "${existing.label} deleted."
            }
        }
        builder.show()
    }

        // PIN setup: two matching 4-8 digit entries. Used the first time hard
        // mode is enabled, and from Settings > System to change it.
    private fun showSetPinDialog(onSet: (() -> Unit)? = null, onCancel: (() -> Unit)? = null) {
        val pad = dp(20)
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(pad, dp(12), pad, dp(4))
        }
        fun pinField(hintText: String) = input(hintText).apply {
            inputType = InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_VARIATION_PASSWORD
            typeface = Typeface.create("sans-serif", Typeface.NORMAL)
        }
        val p1 = pinField("4-8 digits")
        val p2 = pinField("Repeat it")
        root.addView(field("New alarm PIN", p1))
        root.addView(field("Confirm", p2))
        root.addView(label(
            "Pick one you can't type half asleep.",
            12f, faint, false,
        ))
        android.app.AlertDialog.Builder(this)
            .setTitle(if (store.alarmPinHash == null) "Set alarm PIN" else "Change alarm PIN")
            .setView(root)
            .setPositiveButton("Save") { _, _ ->
                val a = p1.text.toString().trim()
                val b = p2.text.toString().trim()
                when {
                    !a.matches(Regex("\\d{4,8}")) -> { statusText.text = "PIN must be 4-8 digits."; onCancel?.invoke() }
                    a != b -> { statusText.text = "The PINs are different. Try again."; onCancel?.invoke() }
                    else -> {
                        store.setAlarmPin(a)
                        if (::scheduleBox.isInitialized) renderScheduleControls()
                        statusText.text = "Alarm PIN saved."
                        onSet?.invoke()
                    }
                }
            }
            .setNegativeButton("Cancel") { _, _ -> onCancel?.invoke() }
            .setOnCancelListener { onCancel?.invoke() }
            .show()
    }

    // Clock picker → PUT the new time to the sync API, marked as a mobile edit
    // so the desktop adopts it instead of overwriting on its next push.
    private fun showTimePicker(kind: String) {
        val routine = currentRoutine ?: ApexRoutine(
            id = null, date = java.time.LocalDate.now().toString(),
            wakeTime = "07:00", sleepTime = "23:30", objective = null, linkedTaskId = null,
        )
        val current = (if (kind == "wake") routine.wakeTime else routine.sleepTime) ?: "07:00"
        val parts = current.split(":")
        val h = parts.getOrNull(0)?.toIntOrNull() ?: 7
        val m = parts.getOrNull(1)?.toIntOrNull() ?: 0
        android.app.TimePickerDialog(this, { _, hour, minute ->
            val hhmm = String.format("%02d:%02d", hour, minute)
            val next = if (kind == "wake") routine.copy(wakeTime = hhmm) else routine.copy(sleepTime = hhmm)
            if (store.token.isNullOrBlank()) {
                // Unpaired: keep it local so alarms still work. Mark the edit
                // so a later server refresh pushes it up instead of stomping it.
                store.routineLocalEditAt = java.time.Instant.now().toString()
                currentRoutine = next
                RoutineAlarmScheduler.scheduleConfigured(this, next)
                renderScheduleControls()
                statusText.text = "${if (kind == "wake") "Wake" else "Sleep"} time set to $hhmm on this phone."
                return@TimePickerDialog
            }
            runTask("Saving ${if (kind == "wake") "wake" else "sleep"} time...") {
                val saved = client().saveRoutineTimes(next)
                store.routineLocalEditAt = null
                currentRoutine = saved
                RoutineAlarmScheduler.scheduleConfigured(this, saved)
                renderScheduleControls()
            statusText.text = "${if (kind == "wake") "Wake" else "Sleep"} time set to $hhmm."
            }
        }, h, m, true).show()
    }

    private fun scheduleRow(
        title: String,
        detail: String,
        enabled: Boolean,
        color: Int,
        onToggle: (Boolean) -> Unit,
        actionText: String?,
        onAction: (() -> Unit)?,
        onTimeTap: (() -> Unit)? = null,
        styleText: String? = null,
        onStyleTap: (() -> Unit)? = null,
    ): LinearLayout {
        return LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(12), dp(10), dp(12), dp(10))
            background = rounded(panel2, dp(12), if (enabled) color else border2)
            addView(View(this@MainActivity).apply {
                layoutParams = LinearLayout.LayoutParams(dp(9), dp(9)).also { it.marginEnd = dp(10) }
                background = dot(if (enabled) color else faint)
            })
            val col = LinearLayout(this@MainActivity).apply {
                orientation = LinearLayout.VERTICAL
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                if (onTimeTap != null) {
                    isClickable = true
                    pressable(0.98f)
                    setOnClickListener {
                        hapticTap(this)
                        onTimeTap()
                    }
                }
            }
            col.addView(label(title, 13.5f, textColor, true))
            col.addView(label(detail, 12f, if (enabled) muted else faint, false))

            val chipRow = LinearLayout(this@MainActivity).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
            }
            if (styleText != null && onStyleTap != null) {
                chipRow.addView(quietButton(styleText, onStyleTap).apply {
                    minHeight = dp(32)
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                })
                chipRow.addView(View(this@MainActivity).apply { layoutParams = LinearLayout.LayoutParams(dp(6), 1) })
            }
            if (actionText != null && onAction != null) {
                chipRow.addView(quietButton(actionText, onAction).apply {
                    minHeight = dp(32)
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                })
            }
            if (chipRow.childCount > 0) {
                col.addView(space(6))
                col.addView(chipRow)
            }
            addView(col)
            
            addView(android.widget.Switch(this@MainActivity).apply {
                setOnCheckedChangeListener(null)
                isChecked = enabled
                tintSwitch(this)
                setOnCheckedChangeListener { buttonView, on ->
                    if (buttonView.isPressed) {
                        hapticTap(buttonView)
                        buttonView.post { onToggle(on) }
                    }
                }
            })
        }
    }

    // Human-readable ringtone name. getTitle() returns the bare media id
    // ("247") for some content URIs, so try MediaStore's TITLE column first.
    private fun ringtoneTitle(uri: Uri?): String {
        if (uri == null) return "Default alarm"
        runCatching {
            contentResolver.query(uri, arrayOf(android.provider.MediaStore.Audio.Media.TITLE), null, null, null)?.use { c ->
                if (c.moveToFirst()) {
                    val t = c.getString(0)
                    if (!t.isNullOrBlank() && !t.matches(Regex("\\d+"))) return t
                }
            }
        }
        val fromRingtone = runCatching {
            RingtoneManager.getRingtone(this, uri)?.getTitle(this)
        }.getOrNull()
        return fromRingtone?.takeIf { it.isNotBlank() && !it.matches(Regex("\\d+")) }
            ?: uri.lastPathSegment?.substringAfterLast('/')?.takeIf { !it.matches(Regex("\\d+")) }
            ?: "Custom sound"
    }

    private fun pickWakeRingtone() {
        val existing = store.wakeRingtoneUri?.let { runCatching { Uri.parse(it) }.getOrNull() }
        pickSound(existing) { uri, title ->
            store.wakeRingtoneUri = uri?.toString()
            store.wakeRingtoneName = title
            renderScheduleControls()
            statusText.text = "Alarm sound set to $title."
        }
    }

    private fun launchVoiceTodo() {
        if (store.token.isNullOrBlank()) { statusText.text = "Connect your desktop in Settings first."; return }
        pendingVoiceTodo = true
        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE, Locale.getDefault())
            .putExtra(RecognizerIntent.EXTRA_PROMPT, "Say the todo")
        runCatching { speechLauncher.launch(intent) }.onFailure {
            pendingVoiceTodo = false
            statusText.text = "Voice capture unavailable on this phone."
        }
    }

    // Up to five things for today: overdue, due today, then high-priority open
    // tasks. Above them, the day's frame: wake, sleep, work week, main goal.
    private fun renderTodayPlan() {
        if (!::planBox.isInitialized) return
        renderScene()
        planBox.removeAllViews()
        routineTiles.removeAllViews()
        val today = java.time.LocalDate.now().toString()
        val soon = java.time.LocalDate.now().plusDays(7).toString()
        val open = tasks.filter { it.status != "done" && it.status != "archived" }
        val planned = (
            open.filter { (it.dueAt?.take(10) ?: "9999") < today } +
                open.filter { it.dueAt?.take(10) == today } +
                open.filter { it.dueAt == null && (it.priority ?: 3) <= 2 }
            ).distinctBy { it.id }
        val contests = currentRoutine?.contests.orEmpty()
            .map { it to ((TaskReminderScheduler.parseDue(it.start) ?: 0L) - System.currentTimeMillis()) }
            .filter { it.second > 0 }
        fun contestRow(c: ApexContest) = planRow(c.title, contestTime(c.start), "Register") {
            if (c.url.startsWith("https://")) runCatching { startActivity(Intent(Intent.ACTION_VIEW, android.net.Uri.parse(c.url))) }
        }
        currentRoutine?.let { r ->
            r.objective?.takeIf { it.isNotBlank() }?.let { goal ->
                routineTiles.addView(planRow(goal, "Goal for today", "Done", "sun") { markObjectiveDone() })
            }
            contests.filter { it.second <= 86_400_000L }.forEach { routineTiles.addView(contestRow(it.first)) }
            r.study.forEach { routineTiles.addView(planRow(it.title, it.detail, null)) }
        }
        planned.take(5).forEach { planBox.addView(taskRow(it)) }
        if (planned.size > 5) planBox.addView(linkText("${planned.size - 5} more in Tasks") { selectTab("tasks") })
        val count = planned.size + routineTiles.childCount
        if (count == 0 && tasksLoaded) planBox.addView(label("Nothing due today.", 14f, muted, false).apply { setPadding(0, dp(6), 0, dp(10)) })
        if (::planLeftText.isInitialized) planLeftText.text = if (count == 0) "" else "$count"

        comingFold?.let { f ->
            f.body.removeAllViews()
            val later = contests.filter { it.second > 86_400_000L }.take(4)
            val due = open.filter { (it.dueAt?.take(10) ?: "") > today && (it.dueAt?.take(10) ?: "") <= soon }.sortedBy { it.dueAt }
            later.forEach { f.body.addView(contestRow(it.first)) }
            due.take(6).forEach { f.body.addView(taskRow(it)) }
            val n = later.size + due.size
            f.view.visibility = if (n == 0) View.GONE else View.VISIBLE
            f.summary.text = "$n this week"
        }
    }

    private fun contestTime(start: String): String = TaskReminderScheduler.parseDue(start)?.let {
        java.time.Instant.ofEpochMilli(it).atZone(java.time.ZoneId.systemDefault())
            .format(java.time.format.DateTimeFormatter.ofPattern("EEE HH:mm"))
    } ?: ""

    /** The subject icon that starts every row. */
    private fun tile(kind: String?, faded: Boolean = false): View {
        val look = Kinds.look(kind)
        return FrameLayout(this).apply {
            layoutParams = LinearLayout.LayoutParams(dp(46), dp(34))
            if (faded) alpha = .45f
            addView(android.widget.ImageView(this@MainActivity).apply {
                setImageResource(look.icon)
                if (!look.brand) imageTintList = ColorStateList.valueOf(Kinds.ink(look.hue, paper))
                background = rounded(if (look.brand) tint(textColor, 20) else Kinds.fill(look.hue, paper), dp(10), Color.TRANSPARENT)
                setPadding(dp(8), dp(8), dp(8), dp(8))
            }, FrameLayout.LayoutParams(dp(34), dp(34)))
        }
    }

    private fun planRow(title: String, detail: String, action: String?, kind: String? = Kinds.of(title, detail) ?: "book", run: (() -> Unit)? = null): LinearLayout =
        LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            minimumHeight = dp(54)
            setPadding(0, dp(3), 0, dp(3))
            if (kind != null) addView(tile(kind))
            addView(LinearLayout(this@MainActivity).apply {
                orientation = LinearLayout.VERTICAL
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                addView(label(title, 14.5f, textColor, false))
                addView(label(detail, 12f, muted, false).apply { maxLines = 1; ellipsize = android.text.TextUtils.TruncateAt.END })
            })
            if (action != null) addView(label(action, 13f, accent, true).apply {
                setPadding(dp(12), dp(12), 0, dp(12))
                setOnClickListener { hapticTap(this); run?.invoke() }
            })
        }

    // Only a pending focus session shows here. Wake and sleep are logged by the
    // alarm itself (dismissing it), the goal sits in the plan, tasks too, so
    // there is nothing to tick by hand.
    private fun renderReminders() {
        if (!::remindersBox.isInitialized) return
        remindersBox.removeAllViews()
        reminders.filter { it.task == null && it.kind == "focus_session" }.forEach { r ->
            val m: Moment = when (r.kind) {
                "wake" -> Moment(amber, "I'm up", { markRoutine("wake_done") })
                "sleep" -> Moment(accent, "Wind down", { markRoutine("sleep_done") })
                "objective" -> Moment(green, "Goal done", { markObjectiveDone() })
                "focus_session" -> Moment(green, "Ready", { checkFocusState() })
                else -> Moment(muted, null, null)
            }
            val color = m.color; val action = m.action; val run = m.run
            remindersBox.addView(LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                setPadding(dp(16), dp(12), dp(10), dp(12))
                background = rounded(tint(color, 36), dp(18), Color.TRANSPARENT)
                layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
                    .also { it.setMargins(0, 0, 0, dp(14)) }
                addView(label(r.title, 14f, textColor, true).apply {
                    layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                })
                if (action != null && run != null) addView(baseButton(action, color, bg) {
                    hapticConfirm(this)
                    burstFrom(this, 24)
                    run()
                }.apply { minHeight = dp(40); setTypeface(typeface, Typeface.BOLD) })
            })
        }
    }

    private class Moment(val color: Int, val action: String?, val run: (() -> Unit)?)

    // ═══════════════════════════════════════════════════════════════════════
    // Tasks - interactive list synced both ways with the desktop
    // ═══════════════════════════════════════════════════════════════════════
    private fun buildTasksTab(): LinearLayout = tabColumn {
        addView(composer("Add a task") { close ->
            taskAddInput = input("What needs doing?").apply {
                inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
                imeOptions = android.view.inputmethod.EditorInfo.IME_ACTION_DONE
                setOnEditorActionListener { _, actionId, _ ->
                    if (actionId == android.view.inputmethod.EditorInfo.IME_ACTION_DONE) { addTask(newTaskDue); true } else false
                }
            }
            addView(taskAddInput)
            addView(space(10))
            val days = LinearLayout(this@MainActivity).apply { orientation = LinearLayout.HORIZONTAL }
            fun drawDays() {
                val today = java.time.LocalDate.now()
                val fixed = listOf("No date" to null, "Today" to "$today", "Tomorrow" to "${today.plusDays(1)}")
                val picked = newTaskDue != null && fixed.none { it.second == newTaskDue }
                days.removeAllViews()
                (fixed + listOf((if (picked) dayLabel(newTaskDue!!) else "Pick") to "pick")).forEach { (title, due) ->
                    val on = if (due == "pick") picked else due == newTaskDue
                    days.addView(segment(title, on) {
                        if (due == "pick") android.app.DatePickerDialog(this@MainActivity, { _, y, m, d ->
                            newTaskDue = java.time.LocalDate.of(y, m + 1, d).toString(); drawDays()
                        }, today.year, today.monthValue - 1, today.dayOfMonth).show()
                        else { newTaskDue = due; drawDays() }
                    })
                }
            }
            drawDays()
            addView(days)
            addView(composerActions(close, "Add", "Dictate" to { launchVoiceTodo() }) { addTask(newTaskDue) })
            taskAddInput
        })
        taskFilterBar = LinearLayout(this@MainActivity).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(0, dp(4), 0, dp(6))
        }
        addView(taskFilterBar)
        taskListBox = LinearLayout(this@MainActivity).apply { orientation = LinearLayout.VERTICAL }
        addView(taskListBox)
    }

    private var newTaskDue: String? = null

    private fun dayLabel(iso: String): String = runCatching {
        java.time.LocalDate.parse(iso.take(10)).format(java.time.format.DateTimeFormatter.ofPattern("d MMM"))
    }.getOrDefault(iso)

    private fun renderTaskFilters(open: Int, done: Int) {
        val bar = taskFilterBar ?: return
        bar.removeAllViews()
        listOf(Triple("open", "To do", open), Triple("done", "Done", done)).forEach { (key, title, n) ->
            bar.addView(segment(if (n > 0) "$title  $n" else title, taskFilter == key) { taskFilter = key; renderTasks() })
        }
    }

    private fun renderTasks() {
        // Badges + the Today plan depend on task data, not on the Tasks tab
        // having been opened — update them even when the list view isn't built.
        if (!::taskListBox.isInitialized) {
            updateNavBadges()
            renderTodayPlan()
            return
        }
        taskListBox.removeAllViews()
        val today = java.time.LocalDate.now().toString()
        val visible = tasks.filter { it.status != "archived" }
        val open = visible.filter { it.status != "done" }
        val done = visible.filter { it.status == "done" }
        val overdue = open.filter { (it.dueAt?.take(10) ?: "9999") < today }
        val dueToday = open.filter { it.dueAt?.take(10) == today }
        val upcoming = open.filter { (it.dueAt?.take(10) ?: "") > today }.sortedBy { it.dueAt }
        val someday = open.filter { it.dueAt == null }.sortedBy { it.priority ?: 3 }

        renderTaskFilters(open.size, done.size)
        fun section(key: String, title: String, items: List<ApexTask>, opened: Boolean) {
            if (items.isEmpty()) return
            val f = fold("tasks.$key", title, opened)
            f.summary.text = "${items.size}"
            if (key == "overdue") f.summary.setTextColor(red)
            items.forEach { f.body.addView(taskRow(it)) }
            taskListBox.addView(f.view)
        }
        val unpaired = store.token.isNullOrBlank() && !lanLink.linked
        if (taskFilter == "done") {
            done.take(40).forEach { taskListBox.addView(taskRow(it)) }
            if (done.isEmpty()) taskListBox.addView(emptyState("Nothing finished yet", R.drawable.spot_camp))
            else taskListBox.addView(linkText("Archive all ${done.size}") {
                runTask("Archiving…") {
                    done.forEach { client().saveTask(it.copy(status = "archived")) }
                    refreshFromServer()
                    statusText.text = "Archived."
                }
            })
        } else {
            val week = java.time.LocalDate.now().plusDays(7).toString()
            section("overdue", "Overdue", overdue, true)
            section("today", "Today", dueToday, true)
            section("week", "Next 7 days", upcoming.filter { it.dueAt!!.take(10) <= week }, true)
            section("someday", "No date", someday, true)
            section("later", "Later", upcoming.filter { it.dueAt!!.take(10) > week }, false)
            if (open.isEmpty()) taskListBox.addView(emptyState(if (unpaired) "Connect your desktop in Settings to see tasks" else "Nothing to do", if (unpaired) 0 else R.drawable.spot_summit))
        }
        updateNavBadges()
        renderTodayPlan()
    }

    private fun emptyState(text: String, picture: Int = 0): TextView = label(text, 14f, muted, false).apply {
        setPadding(0, dp(18), 0, dp(18))
        if (picture == 0) return@apply
        gravity = Gravity.CENTER_HORIZONTAL
        setPadding(0, dp(36), 0, dp(24))
        compoundDrawablePadding = dp(12)
        setCompoundDrawablesWithIntrinsicBounds(0, picture, 0, 0)
    }

    // Open-task count on the Tasks nav item so the backlog is visible from
    // any tab. Base label lives in the view's tag.
    private fun updateNavBadges() {
        if (navButtons.isNotEmpty()) renderNav()
    }

    private fun prettyRecurrence(rule: String): String = when {
        rule == "daily" -> "daily"
        rule.startsWith("day:") -> "day order ${rule.substringAfter(':')}"
        rule.startsWith("weekly:") -> "weekly · ${rule.substringAfter(':').replaceFirstChar { it.uppercase() }}"
        else -> "repeats"
    }

    private fun checkCircle(done: Boolean, color: Int): GradientDrawable = GradientDrawable().apply {
        shape = GradientDrawable.OVAL
        if (done) setColor(green) else { setColor(Color.TRANSPARENT); setStroke(dp(2), color) }
    }

    private fun taskRow(t: ApexTask): LinearLayout {
        val isDone = t.status == "done"
        val today = java.time.LocalDate.now().toString()
        val isOverdue = !isDone && (t.dueAt?.take(10) ?: "9999") < today
        return LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, dp(3), 0, dp(3))
            background = rippleRounded(Color.TRANSPARENT, dp(12), Color.TRANSPARENT)

            val tick = TextView(this@MainActivity).apply {
                text = if (isDone) "✓" else ""
                setTextColor(bg)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
                gravity = Gravity.CENTER
                typeface = Typeface.DEFAULT_BOLD
                background = checkCircle(isDone, if (isOverdue) red else faint)
                layoutParams = LinearLayout.LayoutParams(dp(24), dp(24))
            }
            addView(tile(Kinds.of(t.title, t.courseCode), isDone))

            val col = LinearLayout(this@MainActivity).apply {
                orientation = LinearLayout.VERTICAL
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            }
            col.addView(label(t.title, 14.5f, if (isDone) faint else textColor, false).apply {
                if (isDone) paintFlags = paintFlags or Paint.STRIKE_THRU_TEXT_FLAG
            })
            val due = t.dueAt?.let { raw ->
                val day = raw.take(10)
                val date = runCatching { java.time.LocalDate.parse(day).format(java.time.format.DateTimeFormatter.ofPattern("d MMM")) }.getOrDefault(day)
                when {
                    isDone -> date
                    isOverdue -> "Overdue, $date"
                    day == today -> "Today" + hhmmOf(raw)
                    day == java.time.LocalDate.now().plusDays(1).toString() -> "Tomorrow" + hhmmOf(raw)
                    else -> date + hhmmOf(raw)
                }
            }
            val detail = listOfNotNull(due, "High priority".takeIf { t.priority == 1 && !isDone }, t.courseCode,
                t.recurrence?.let { prettyRecurrence(it) }).joinToString("  ·  ")
            if (detail.isNotBlank()) col.addView(label(detail, 12f, if (isOverdue) red else muted, false))
            addView(col)
            addView(FrameLayout(this@MainActivity).apply {
                layoutParams = LinearLayout.LayoutParams(dp(48), dp(48))
                addView(tick, FrameLayout.LayoutParams(dp(24), dp(24), Gravity.CENTER_VERTICAL or Gravity.END))
                contentDescription = if (isDone) "Completed" else "Mark ${t.title} done"
                if (!isDone) setOnClickListener { completeTask(t, tick) }
            })
            setOnClickListener { showTaskMenu(t, it) }
            setOnLongClickListener { showTaskMenu(t, it); true }
        }
    }

    // "2026-06-10T18:00:00" → " 18:00"; date-only strings add nothing.
    private fun hhmmOf(due: String): String =
        if (due.length >= 16 && due[10] == 'T') " ${due.substring(11, 16)}" else ""

    private fun showTaskMenu(t: ApexTask, anchor: View) {
        if (t.status == "done") {
            PopupMenu(this, anchor).apply {
                menu.add(0, 1, 0, "Reopen")
                menu.add(0, 2, 1, "Archive")
                menu.add(0, 3, 2, "Delete")
                setOnMenuItemClickListener { item ->
                    when (item.itemId) {
                        1 -> rescheduleTask(t.copy(status = "open"), "Reopened")
                        2 -> rescheduleTask(t.copy(status = "archived"), "Archived")
                        3 -> deleteTask(t)
                    }
                    true
                }
                show()
            }
            return
        }
        PopupMenu(this, anchor).apply {
            menu.add(0, 1, 0, "Mark done")
            menu.add(0, 2, 1, "Due today 18:00")
            menu.add(0, 3, 2, "Due tomorrow 09:00")
            if (t.dueAt != null) menu.add(0, 4, 3, "Clear due date")
            menu.add(0, 5, 4, "Delete")
            setOnMenuItemClickListener { item ->
                val today = java.time.LocalDate.now()
                when (item.itemId) {
                    1 -> rescheduleTask(t.copy(status = "done"), "Done")
                    2 -> rescheduleTask(t.copy(dueAt = "${today}T18:00:00"), "Due today 18:00")
                    3 -> rescheduleTask(t.copy(dueAt = "${today.plusDays(1)}T09:00:00"), "Due tomorrow 09:00")
                    4 -> rescheduleTask(t.copy(dueAt = null), "Due date cleared")
                    5 -> deleteTask(t)
                }
                true
            }
            show()
        }
    }

    private fun deleteTask(t: ApexTask) {
        if (store.token.isNullOrBlank() || t.id == null) return
        runTask("Deleting todo...") {
            client().deleteTask(t.id)
            tasks = tasks.filter { it.id != t.id }
            TaskReminderScheduler.reconcile(this, tasks)
            renderTasks()
            statusText.text = "Task deleted."
        }
    }

    private fun rescheduleTask(updated: ApexTask, doneMsg: String) {
        if (store.token.isNullOrBlank() || updated.id == null) return
        runTask("Updating...") {
            client().saveTask(updated)
            tasks = tasks.map { if (it.id == updated.id) updated else it }
            TaskReminderScheduler.reconcile(this, tasks)
            renderTasks()
            statusText.text = "${updated.title.take(36)} - $doneMsg"
        }
    }

    private fun completeTask(t: ApexTask, tick: TextView) {
        if ((store.token.isNullOrBlank() && !lanLink.linked) || t.id == null) return
        hapticConfirm(tick)
        tick.text = "✓"
        tick.background = checkCircle(true, green)
        tick.scaleX = 0.4f; tick.scaleY = 0.4f
        tick.animate().scaleX(1f).scaleY(1f).setDuration(320).setInterpolator(OvershootInterpolator(3f)).start()
        burstFrom(tick)
        runTask("Completing...") {
            client().saveTask(t.copy(status = "done"))
            tasks = tasks.map { if (it.id == t.id) it.copy(status = "done") else it }
            TaskReminderScheduler.reconcile(this, tasks)
            val left = tasks.count { it.status != "done" && it.status != "archived" }
            val (head, sub) = CheerLines.taskDone(t.title, left)
            cheers.show(head, if (left == 0) "🎉" else "✅", sub, green)
            if (left == 0) confetti.rain()
            tick.postDelayed({ renderTasks() }, 450)
            statusText.text = ""
        }
    }

    // Confetti from a view's centre (a checkbox, a button).
    private fun burstFrom(view: View, count: Int = 34, power: Float = 1f, colors: IntArray = ConfettiView.COLORS) {
        val at = IntArray(2); val origin = IntArray(2)
        view.getLocationInWindow(at); confetti.getLocationInWindow(origin)
        confetti.burst(at[0] - origin[0] + view.width / 2f, at[1] - origin[1] + view.height / 2f, count, power, colors)
    }

    private fun addTask(dueAt: String? = null) {
        val title = taskAddInput.text.toString().trim()
        if (addTaskFromText(title, if (dueAt == null) "Task added" else "Task added for ${dayLabel(dueAt)}", dueAt)) {
            taskAddInput.setText("")
        }
    }

    private fun addTaskFromText(rawTitle: String, doneMsg: String = "Task added", dueAt: String? = null): Boolean {
        val title = rawTitle.trim()
        if (title.isBlank()) return false
        if (store.token.isNullOrBlank()) { statusText.text = "Connect your desktop in Settings first."; return false }
        runTask("Adding…") {
            val created = client().saveTask(ApexTask(id = null, title = title.take(220), status = "open", dueAt = dueAt, source = "mobile"))
            tasks = listOf(created) + tasks
            TaskReminderScheduler.reconcile(this, tasks)
            renderTasks()
            statusText.text = "$doneMsg."
        }
        return true
    }

    private fun completeReminderTask(task: ApexTask) {
        if (store.token.isNullOrBlank() || task.id == null) return
        runTask("Completing reminder...") {
            val done = task.copy(status = "done")
            client().saveTask(done)
            tasks = tasks.map { if (it.id == task.id) done else it }
            TaskReminderScheduler.reconcile(this, tasks)
            reminders = client().dueReminders()
            renderTasks()
            renderReminders()
            statusText.text = "Done."
        }
    }

    // ═══════════════════════════════════════════════════════════════════════
    // Activity
    // ═══════════════════════════════════════════════════════════════════════
    // ═══════════════════════════════════════════════════════════════════════
    // Focus session - a timer on the phone that counts as desktop focus time
    // ═══════════════════════════════════════════════════════════════════════
    private val phoneFocus by lazy { PhoneFocus(this) }
    private lateinit var focusCard: LinearLayout
    private var focusPick = 25
    private var focusTitleDraft = ""
    private var focusScene: DayScene? = null
    private var focusRingAt = 0f
    private var focusClock: TextView? = null
    private val focusTick = object : Runnable {
        override fun run() {
            val r = phoneFocus.running ?: return
            val left = r.remainingMs()
            if (left <= 0) { finishFocus(true); return }
            val s = (left / 1000).toInt()
            focusClock?.text = "%d:%02d".format(s / 60, s % 60)
            focusScene?.climbTo(1f - left.toFloat() / (r.minutes * 60_000f), animate = false)
            contentFrame.postDelayed(this, 1000)
        }
    }

    private fun renderFocus() {
        if (!::focusCard.isInitialized) return
        focusCard.removeAllViews()
        contentFrame.removeCallbacks(focusTick)
        val r = phoneFocus.running
        if (r != null) {
            drawRunningFocus(r)
            return
        }
        val clock = FrameLayout(this).apply {
            layoutParams = LinearLayout.LayoutParams(dp(104), dp(104)).also { it.marginEnd = dp(18) }
            val ring = RingView(this@MainActivity, tint(accent, 34), accent, 8f, Kinds.ink(262f, paper))
            addView(ring, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
            addView(LinearLayout(this@MainActivity).apply {
                orientation = LinearLayout.VERTICAL
                gravity = Gravity.CENTER
                addView(label("$focusPick", 30f, textColor, true).apply { gravity = Gravity.CENTER; includeFontPadding = false })
                addView(label("min", 12f, muted, false).apply { gravity = Gravity.CENTER; includeFontPadding = false })
            }, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
            ring.setProgress(focusRingAt, animate = false)
            focusRingAt = focusPick / 60f
            ring.post { ring.setProgress(focusRingAt) }
        }
        val today = phoneFocus.todayMinutes()
        focusCard.addView(LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, dp(4), 0, dp(4))
            addView(clock)
            addView(LinearLayout(this@MainActivity).apply {
                orientation = LinearLayout.VERTICAL
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                addView(input("What are you working on?").apply {
                    setText(focusTitleDraft)
                    addTextChangedListener(object : android.text.TextWatcher {
                        override fun beforeTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
                        override fun onTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
                        override fun afterTextChanged(s: android.text.Editable?) { focusTitleDraft = s?.toString().orEmpty() }
                    })
                })
                addView(label(if (today > 0) "${fmtMins(today)} focused today" else "Nothing focused yet today", 12.5f, if (today > 0) green else muted, false)
                    .apply { setPadding(dp(2), dp(10), 0, 0) })
            })
        })
        focusCard.addView(space(12))
        focusCard.addView(LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            listOf(15, 25, 45, 60).forEach { m -> addView(segment("$m min", focusPick == m) { focusPick = m; renderFocus() }) }
        })
        focusCard.addView(space(12))
        focusCard.addView(baseButton("Start focus", accent, bg) { startFocus() }.fullWidth())
    }

    // The flag climbs the peak as the timer runs.
    private fun drawRunningFocus(r: PhoneFocus.Running) {
        val ends = java.time.Instant.ofEpochMilli(r.endsAt).atZone(java.time.ZoneId.systemDefault()).toLocalTime()
        val scene = DayScene(this)
        val clock = label("", 46f, Color.WHITE, true).apply { letterSpacing = -0.02f; includeFontPadding = false }
        focusCard.addView(FrameLayout(this).apply {
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(172))
            addView(scene, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
            addView(LinearLayout(this@MainActivity).apply {
                orientation = LinearLayout.VERTICAL
                gravity = Gravity.CENTER_VERTICAL
                setPadding(dp(18), 0, dp(18), 0)
                addView(label(r.title, 15f, Color.WHITE, true).apply { maxLines = 1; ellipsize = android.text.TextUtils.TruncateAt.END })
                addView(space(4))
                addView(clock)
                addView(space(6))
                addView(label("of ${r.minutes} min, ends ${"%02d:%02d".format(ends.hour, ends.minute)}", 13f, 0xE6FFFFFF.toInt(), false))
            }, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        })
        focusScene = scene; focusClock = clock
        focusCard.addView(space(12))
        focusCard.addView(quietButton("Stop early") { finishFocus(false) }.fullWidth())
        focusTick.run()
    }

    private fun startFocus() {
        val r = phoneFocus.start(focusTitleDraft.trim(), focusPick)
        hapticConfirm()
        renderFocus()
        cheers.show("Focus on", "🎯", "${r.minutes} minutes. The phone nudges you off distracting apps if Zen blocker is on.", green)
        scope.launch {
            runCatching { client().setFocus(true, r.title, java.time.Instant.ofEpochMilli(r.endsAt).toString()) }
        }
    }

    private fun finishFocus(completed: Boolean) {
        contentFrame.removeCallbacks(focusTick)
        val minutes = phoneFocus.finish(completed)
        renderFocus()
        if (completed) {
            hapticConfirm()
            confetti.post { confetti.cannons() }
            val (head, sub) = CheerLines.focus(minutes)
            cheers.show(head, "🎯", sub, green)
        } else if (minutes > 0) {
            cheers.show("Logged $minutes min", "⏱", "Partial blocks still count.", sky)
        }
        scope.launch {
            runCatching { client().setFocus(false, null, null) }
            runCatching { phoneFocus.sync(client()) }
        }
    }

    private fun buildActivityTab(): LinearLayout = tabColumn {
        val focus = fold("activity.focus", "Focus", open = true)
        focusCard = focus.body
        addView(focus.view)
        renderFocus()

        val screen = fold("activity.screen", "Screen time", open = true)
        usageTotalText = screen.summary
        usageBarsBox = LinearLayout(this@MainActivity).apply { orientation = LinearLayout.VERTICAL }
        screen.body.addView(usageBarsBox)
        addView(screen.view)

        val points = fold("activity.points", "Points and streaks")
        pointsSummary = points.summary
        progressBox = points.body
        addView(points.view)
        renderProgress()

        val recaps = fold("activity.recaps", "Focus recaps")
        recallLiveText = label("", 12.5f, accent, true).apply { visibility = View.GONE }
        recallBox = LinearLayout(this@MainActivity).apply { orientation = LinearLayout.VERTICAL }
        recaps.body.addView(recallLiveText)
        recaps.body.addView(recallBox)
        clearRecaps = linkText("Delete all recaps", muted) { confirmClearRecaps() }.apply { visibility = View.GONE }
        recaps.body.addView(clearRecaps)
        addView(recaps.view)
    }

    private fun confirmClearRecaps() {
        if (store.token.isNullOrBlank()) { statusText.text = "Pair first to manage recaps."; return }
        android.app.AlertDialog.Builder(this)
            .setTitle("Clear all recaps?")
            .setMessage("This deletes them on every device and cannot be undone.")
            .setPositiveButton("Clear") { _, _ ->
                runTask("Clearing recaps…") {
                    client().clearRecalls()
                    loadRecall()
                    statusText.text = "All recaps cleared."
                }
            }
            .setNegativeButton("Cancel", null)
            .show()
    }

    private fun loadRecall() {
        if (!::recallBox.isInitialized) return
        if (store.token.isNullOrBlank()) {
            recallBox.removeAllViews()
            recallBox.addView(label("Pair this phone to see recaps.", 12.5f, muted, false))
            return
        }
        scope.launch {
            val recaps = try { client().recall(30) } catch (_: Throwable) { null }
            val live = try { client().recallLive() } catch (_: Throwable) { null }
            if (::recallLiveText.isInitialized) {
                if (live != null && live.active) {
                    recallLiveText.visibility = View.VISIBLE
                    recallLiveText.text = "Recording on laptop" +
                        (if (!live.task.isNullOrBlank()) " · ${live.task}" else "") +
                        (if (live.audio) " · audio" else "")
                } else recallLiveText.visibility = View.GONE
            }
            recallBox.removeAllViews()
            clearRecaps?.visibility = if (recaps.isNullOrEmpty()) View.GONE else View.VISIBLE
            when {
                recaps == null -> recallBox.addView(label("Recaps can't be loaded right now.", 14f, muted, false))
                recaps.isEmpty() -> recallBox.addView(label("No recaps yet.", 14f, muted, false))
                else -> showRecaps(recaps, 5)
            }
        }
    }

    private fun showRecaps(recaps: List<RecallRecap>, count: Int) {
        recallBox.removeAllViews()
        recaps.take(count).forEachIndexed { i, r ->
            if (i > 0) recallBox.addView(hairline())
            recallBox.addView(recapCard(r))
        }
        if (recaps.size > count) recallBox.addView(linkText("${recaps.size - count} older") { showRecaps(recaps, recaps.size) })
    }

    private fun recapCard(r: RecallRecap): LinearLayout {
        val col = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(0, dp(12), 0, dp(12))
        }
        val span = (r.startedAt?.let { shortTime(it) } ?: "--") + (r.endedAt?.let { "–" + shortTime(it) } ?: "")
        val meta = buildList {
            if (r.audioSeconds > 0) add("${r.audioSeconds}s audio")
        }
        col.addView(label("${prettyDay(r.date)}, $span" + (if (meta.isNotEmpty()) "  ·  " + meta.joinToString(" · ") else ""), 12f, faint, false))
        col.addView(space(4))
        val failed = r.summary.startsWith("Summary failed")
        col.addView(label(if (failed) "No summary. The AI model on the laptop could not run." else r.summary, 14f, if (failed) muted else textColor, false).apply {
            maxLines = 2
            ellipsize = android.text.TextUtils.TruncateAt.END
            col.setOnClickListener { maxLines = if (maxLines == 2) Int.MAX_VALUE else 2 }
        })
        if (r.frames.isNotEmpty()) {
            col.addView(space(8))
            col.addView(thumbStrip(r.frames))
        }
        r.transcript?.takeIf { it.isNotBlank() }?.let { tx ->
            col.addView(space(6))
            val body = label(tx, 12f, muted, false).apply { visibility = View.GONE; setPadding(0, dp(4), 0, 0) }
            val toggle = linkText("Transcript") {}
            toggle.setOnClickListener {
                val show = body.visibility == View.GONE
                body.visibility = if (show) View.VISIBLE else View.GONE
                toggle.text = if (show) "Hide transcript" else "Transcript"
            }
            col.addView(toggle)
            col.addView(body)
        }
        return col
    }

    private fun thumbStrip(frames: List<RecallFrame>): android.widget.HorizontalScrollView {
        val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        for (f in frames) {
            val bmp = try {
                val bytes = android.util.Base64.decode(f.b64, android.util.Base64.DEFAULT)
                android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
            } catch (_: Throwable) { null } ?: continue
            row.addView(android.widget.ImageView(this).apply {
                setImageBitmap(bmp)
                scaleType = android.widget.ImageView.ScaleType.CENTER_CROP
                layoutParams = LinearLayout.LayoutParams(dp(150), dp(94)).apply { marginEnd = dp(8) }
                background = rounded(panel2, dp(8), border2)
                clipToOutline = true
            })
        }
        return android.widget.HorizontalScrollView(this).apply {
            isHorizontalScrollBarEnabled = false
            addView(row)
        }
    }

    private fun fmtMins(total: Int): String {
        val h = total / 60; val m = total % 60
        return if (h > 0) "${h}h ${m}m" else "${m}m"
    }

    // Long-press an app → fix its category (the regex auto-labeller gets some
    // apps wrong), hide it, or clear an override. Overrides win locally AND in
    // the category uploaded to the desktop on the next sync.
    private fun showAppCategoryMenu(pkg: String, name: String) {
        val cats = listOf("productive", "distraction", "leisure", "rest", "neutral")
        val current = store.categoryOverrides[pkg]
        val labels = cats.map { c -> (if (c == current) "● " else "○ ") + c.replaceFirstChar(Char::uppercase) } +
            listOf("Clear override", "Hide from screen time")
        android.app.AlertDialog.Builder(this)
            .setTitle(name)
            .setItems(labels.toTypedArray()) { _, which ->
                when (which) {
                    in cats.indices -> {
                        store.setCategoryOverride(pkg, cats[which])
                        statusText.text = "$name moved to ${cats[which]}."
                    }
                    cats.size -> {
                        store.setCategoryOverride(pkg, null)
                        statusText.text = "$name is sorted automatically again."
                    }
                    else -> {
                        store.ignoredPkgs = store.ignoredPkgs + pkg
                        statusText.text = "$name hidden from screen time."
                    }
                }
                renderLocalUsage()
            }
            .show()
    }

    private fun categoryColor(key: String?): Int = Kinds.ink(when (key) {
        "productive" -> 155f
        "distraction" -> 6f
        "leisure" -> 40f
        "rest" -> 262f
        else -> 214f
    }, paper)

    private fun usageBarRow(name: String, minutes: Int, most: Int, category: String?, launches: Int = 0, pkg: String? = null): LinearLayout {
        val color = categoryColor(category)
        val opens = if (launches == 1) "1 open" else "$launches opens"
        return LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, dp(8), 0, dp(8))
            background = rippleRounded(Color.TRANSPARENT, dp(14), Color.TRANSPARENT)
            if (pkg != null) setOnClickListener { showAppCategoryMenu(pkg, name) }
            // The app's own icon; a letter when it has been uninstalled.
            val icon = pkg?.let { runCatching { packageManager.getApplicationIcon(it) }.getOrNull() }
            addView(if (icon != null) android.widget.ImageView(this@MainActivity).apply { setImageDrawable(icon) }
            else label(name.take(1).uppercase(), 15f, color, true).apply {
                gravity = Gravity.CENTER
                background = rounded(tint(color, 40), dp(12), Color.TRANSPARENT)
            }, LinearLayout.LayoutParams(dp(38), dp(38)).also { it.marginEnd = dp(12) })
            addView(LinearLayout(this@MainActivity).apply {
                orientation = LinearLayout.VERTICAL
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                val head = LinearLayout(this@MainActivity).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
                head.addView(label(name, 13.5f, textColor, false).apply {
                    layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                    maxLines = 1
                    ellipsize = android.text.TextUtils.TruncateAt.END
                })
                head.addView(label(if (sortByOpens) opens else fmtMins(minutes), 13f, textColor, true))
                addView(head)
                addView(space(6))
                addView(thinBar((if (sortByOpens) launches else minutes).toFloat() / most.coerceAtLeast(1), color))
                if (launches > 0) {
                    addView(space(3))
                    addView(label(if (sortByOpens) fmtMins(minutes) else opens, 12f, faint, false))
                }
            })
        }
    }

    // ═══════════════════════════════════════════════════════════════════════
    // Settings - pairing front and center
    // ═══════════════════════════════════════════════════════════════════════
    private var lensButton: Button? = null
    private fun refreshLensButton() {
        lensButton?.text = when {
            LensMarkerService.running -> "Stop phone markers"
            !Settings.canDrawOverlays(this) -> "Allow display over apps"
            else -> "Start phone markers"
        }
    }

    // One list of settings. Connection details stay folded; anything that needs a
    // permission shows up under Permissions with a tap to fix it.
    private fun buildSettingsTab(): LinearLayout = tabColumn {
        val paired = !store.token.isNullOrBlank()
        addView(collapsibleCard("Desktop", if (paired) "Connected" else "Not connected", !paired) {
            pairBadge = label("", 12.5f, textColor, false)
            addView(pairBadge)
            if (paired) {
                addView(settingRow("Sync now", "") { refreshFromServer(asked = true); syncUsage() })
                addView(settingRow("Pair again with a QR code", "") { launchScan() })
                addView(settingRow("Open Apex in a browser", "") {
                    val base = store.apiBase.trim().trimEnd('/').ifBlank { ApexStore.DEFAULT_API_BASE }
                    runCatching { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("$base/web"))) }
                        .onFailure { statusText.text = "No browser available." }
                })
            } else {
                addView(space(10))
                addView(wideButton("Scan the QR code") { launchScan() })
                addView(space(8))
            }
            lanStatusText = label("", 14f, textColor, false)
            addView(LinearLayout(this@MainActivity).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                minimumHeight = dp(52)
                addView(lanStatusText.apply { layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f) })
                lanAction = label("", 14f, accent, true).apply {
                    setPadding(dp(12), dp(12), 0, dp(12))
                    setOnClickListener {
                        hapticTap(this)
                        if (lanLink.linked) { lanLink.forget(); renderLanLink(); statusText.text = "Wi-Fi link removed." } else showLanCodeDialog()
                    }
                }
                addView(lanAction)
            })
            renderLanLink()
            val manualBody = LinearLayout(this@MainActivity).apply {
                orientation = LinearLayout.VERTICAL
                visibility = View.GONE
            }
            var manualOpen = false
            lateinit var manualToggle: Button
            fun setManualOpen(open: Boolean) {
                manualOpen = open
                manualBody.visibility = if (open) View.VISIBLE else View.GONE
                manualToggle.text = if (open) "Hide code" else "Pair with a code"
            }
            manualToggle = quietButton("Pair with a code") {
                setManualOpen(!manualOpen)
            }.fullWidth()
            addView(manualToggle)
            addView(space(8))

            apiBaseInput = input("https://apex.example.com").apply {
                inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
                setText(store.apiBase)
            }
            manualBody.addView(field("Server", apiBaseInput))
            deviceInput = input("Android phone").apply { setText(store.deviceName) }
            manualBody.addView(field("Device name", deviceInput))
            codeInput = input("000000").apply { inputType = InputType.TYPE_CLASS_NUMBER }
            manualBody.addView(field("6 digit code", codeInput))
            pairButton = actionButton("Pair with code") { pairDevice() }.fullWidth()
            manualBody.addView(pairButton)
            manualBody.addView(space(8))
            addView(manualBody)
            manualToggle.visibility = if (paired) View.GONE else View.VISIBLE
            deviceCountText = label("", 12.5f, muted, false).apply { visibility = View.GONE }
            devicesBox = LinearLayout(this@MainActivity).apply { orientation = LinearLayout.VERTICAL }
            addView(devicesBox)
        })
        addView(collapsibleCard("Reminders", "", false) {
            addView(toggleRow(
                "Deadlines and contests",
                "",
                store.taskRemindersEnabled,
            ) { on ->
                store.taskRemindersEnabled = on
                if (on) {
                    TaskReminderScheduler.reconcile(this@MainActivity, tasks, currentRoutine?.contests)
                    if (!store.token.isNullOrBlank()) WellbeingSyncWorker.enqueue(this@MainActivity)
                } else TaskReminderScheduler.cancelAll(this@MainActivity)
                statusText.text = if (on) "Task reminders on." else "Task reminders off. Scheduled alerts cleared."
            })
            addView(space(8))
            val leadRow = LinearLayout(this@MainActivity).apply { orientation = LinearLayout.HORIZONTAL }
            fun renderLead() {
                leadRow.removeAllViews()
                listOf(0 to "At due", 10 to "10 min", 30 to "30 min", 60 to "1 hour").forEach { (value, title) ->
                    val on = store.taskReminderLeadMinutes == value
                    leadRow.addView(segment(title, on) {
                        store.taskReminderLeadMinutes = value
                        TaskReminderScheduler.reconcile(this@MainActivity, tasks, currentRoutine?.contests)
                        renderLead()
                    })
                }
            }
            renderLead()
            addView(leadRow)
        })
        addView(collapsibleCard("Daily limits", "", false) {
            val rows = LinearLayout(this@MainActivity).apply { orientation = LinearLayout.VERTICAL }
            addView(toggleRow(
                "Stop apps at their limit",
                "",
                PhoneLimits(this@MainActivity).enabled,
            ) { on ->
                PhoneLimits(this@MainActivity).enabled = on
                ZenWatchService.ensure(this@MainActivity)
                renderLimits(rows)
            })
            addView(space(6))
            addView(rows)
            renderLimits(rows)
        })
        addView(collapsibleCard("Focus", "", false) {
            addView(toggleRow("Block apps during desktop focus", "", store.blockerEnabled) { on ->
                store.blockerEnabled = on
                ZenWatchService.ensure(this@MainActivity)
                if (on) {
                    // Background safety-net so the guard survives the app being
                    // closed even when background sync is off.
                    if (!store.token.isNullOrBlank()) WellbeingSyncWorker.enqueue(this@MainActivity)
                    checkFocusState()
                }
                renderReadiness()
            })
        })
        addView(collapsibleCard("Permissions", "", false) {
            readinessBox = LinearLayout(this@MainActivity).apply { orientation = LinearLayout.VERTICAL }
            addView(readinessBox)
        })
        addView(collapsibleCard("Privacy", "", false) {
            addView(toggleRow("Share screen time with desktop", "", store.shareUsage) { on -> store.shareUsage = on })
            addView(toggleRow("Include app names", "", store.shareAppNames) { on -> store.shareAppNames = on })
            addView(toggleRow("Sync in the background", "", store.autoSync) { on -> if (on != store.autoSync) toggleAutoSync() })
            addView(settingRow(if (store.alarmPinHash == null) "Set an alarm PIN" else "Change alarm PIN", "") { showSetPinDialog() })
        })
        addView(collapsibleCard("Answer Lens", "", false) {
            val button = quietButton("Start phone markers") {
                val ctx = this@MainActivity
                val service = Intent(ctx, LensMarkerService::class.java)
                when {
                    LensMarkerService.running -> ctx.stopService(service)
                    !Settings.canDrawOverlays(ctx) -> {
                        startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName")))
                    }
                    else -> runCatching { ctx.startForegroundService(service) }
                        .onFailure { android.widget.Toast.makeText(ctx,"Could not start phone markers",android.widget.Toast.LENGTH_SHORT).show() }
                }
                lensButton?.postDelayed({refreshLensButton()},450)
            }.fullWidth()
            lensButton = button
            addView(button)
            refreshLensButton()
        })
        val appearance = getSharedPreferences("appearance", MODE_PRIVATE)
        val modes = listOf("system","graphite","paper")
        val names = arrayOf("System","Graphite","Paper")
        val active = modes.indexOf(appearance.getString("mode","system").orEmpty()).coerceAtLeast(0)
        addView(settingRow("Theme", names[active], 16f, if (paper) "sun" else "moon") {
                android.app.AlertDialog.Builder(this@MainActivity)
                    .setTitle("Theme")
                    .setSingleChoiceItems(names, active) { dialog, index ->
                        dialog.dismiss()
                        if (index != active) {
                            appearance.edit().putString("mode",modes[index]).apply()
                            recreate()
                        }
                    }.show()
        })
        val version = runCatching { packageManager.getPackageInfo(packageName, 0).versionName }.getOrNull()
        addView(label("Apex $version", 12f, faint, false).apply { setPadding(dp(4), dp(4), 0, dp(12)) })
    }

    private fun settingRow(title: String, value: String, size: Float = 14f, icon: String? = null, onClick: () -> Unit): LinearLayout = LinearLayout(this).apply {
        orientation = LinearLayout.HORIZONTAL
        gravity = Gravity.CENTER_VERTICAL
        minimumHeight = dp(if (size > 14f) 60 else 52)
        if (icon != null) addView(tile(icon))
        addView(label(title, size, textColor, size > 14f).apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        })
        addView(label(value, 14f, accent, true))
        setOnClickListener { hapticTap(this); onClick() }
    }

    // Palette tint shared by every Switch — the stock green clashes.
    private fun tintSwitch(sw: android.widget.Switch) {
        sw.thumbTintList = ColorStateList(
            arrayOf(intArrayOf(android.R.attr.state_checked), intArrayOf()),
            intArrayOf(accent, muted),
        )
        sw.trackTintList = ColorStateList(
            arrayOf(intArrayOf(android.R.attr.state_checked), intArrayOf()),
            intArrayOf(tint(accent, 110), border2),
        )
    }

    private fun renderLimits(box: LinearLayout) {
        val limits = PhoneLimits(this)
        box.removeAllViews()
        val access = WellbeingReader.hasUsageAccess(this)
        if (!access) {
            box.addView(label("Usage access is needed to count time.", 12.5f, amber, false))
            box.addView(space(8))
            box.addView(quietButton("Allow usage access") { startActivity(Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS)) }.fullWidth())
            return
        }
        if (limits.enabled && !Settings.canDrawOverlays(this)) {
            box.addView(label("Apex can only remind you until it may display over other apps.", 12.5f, amber, false))
            box.addView(space(8))
            box.addView(quietButton("Allow display over other apps") {
                startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName")))
            }.fullWidth())
            box.addView(space(8))
        }
        val used = limits.usedMinutes()
        for (g in PhoneLimits.GROUPS) {
            val now = limits.limit(g.key)
            val next = limits.tomorrow(g.key)
            val spent = (used[g.key] ?: 0.0).toInt()
            val detail = PhoneLimits.time(spent) + " today" + if (next != null) ". ${PhoneLimits.describe(next)} from tomorrow" else ""
            box.addView(LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                minimumHeight = dp(66)
                alpha = if (limits.enabled) 1f else 0.5f
                isClickable = limits.enabled
                contentDescription = "${g.label}. $detail. Limit ${PhoneLimits.describe(now)}. Double tap to change."
                if (limits.enabled) setOnClickListener {
                    hapticTap(this)
                    val picks = PhoneLimits.CHOICES
                    android.app.AlertDialog.Builder(this@MainActivity)
                        .setTitle(g.label + " a day")
                        .setSingleChoiceItems(picks.map { PhoneLimits.describe(it) }.toTypedArray(), picks.indexOf(next ?: now)) { d, i ->
                            limits.setLimit(g.key, picks[i])
                            d.dismiss()
                            renderLimits(box)
                        }.show()
                }
                addView(tile(when (g.key) { "games" -> "pad"; "social" -> "chat"; else -> "video" }))
                addView(LinearLayout(this@MainActivity).apply {
                    orientation = LinearLayout.VERTICAL
                    layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                    addView(label(g.label, 14f, textColor, false))
                    addView(label(detail, 12f, if (now != PhoneLimits.NONE && spent >= now) red else faint, false))
                    if (now != PhoneLimits.NONE && now > 0) {
                        addView(space(6))
                        addView(thinBar(spent.toFloat() / now, if (spent >= now) red else accent))
                    }
                })
                addView(label(PhoneLimits.describe(now), 14f, accent, true).apply { setPadding(dp(16), 0, 0, 0) })
            })
        }
    }

    private fun toggleRow(title: String, sub: String, initial: Boolean, onChange: (Boolean) -> Unit): LinearLayout {
        return LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            minimumHeight = dp(56)
            val col = LinearLayout(this@MainActivity).apply {
                orientation = LinearLayout.VERTICAL
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            }
            col.addView(label(title, 14f, textColor, false))
            if (sub.isNotBlank()) col.addView(label(sub, 12f, faint, false))
            addView(col)
            addView(android.widget.Switch(this@MainActivity).apply {
                isChecked = initial
                tintSwitch(this)
                setOnCheckedChangeListener { buttonView, on ->
                    if (buttonView.isPressed) hapticTap(buttonView)
                    onChange(on)
                }
            })
        }
    }

    private fun loadDevices() {
        if (!::devicesBox.isInitialized) return
        if (store.token.isNullOrBlank()) {
            devicesBox.removeAllViews()
            if (::deviceCountText.isInitialized) deviceCountText.text = "Devices"
            devicesBox.addView(label("Pair first to see linked devices.", 12.5f, muted, false))
            return
        }
        scope.launch {
            val (selfId, list) = try { client().devices() } catch (e: Throwable) {
                devicesBox.removeAllViews()
                if (::deviceCountText.isInitialized) deviceCountText.text = "Devices"
                devicesBox.addView(label("Could not load devices.", 12.5f, red, false))
                return@launch
            }
            devicesBox.removeAllViews()
            if (::deviceCountText.isInitialized) {
                deviceCountText.text = "Devices  ${list.size}"
            }
            list.forEachIndexed { i, d ->
                if (i > 0) devicesBox.addView(space(8))
                devicesBox.addView(deviceRow(d, d.id == selfId))
            }
        }
    }

    private fun deviceRow(d: DeviceInfo, isSelf: Boolean): LinearLayout {
        return LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, dp(6), 0, dp(6))
            val col = LinearLayout(this@MainActivity).apply {
                orientation = LinearLayout.VERTICAL
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            }
            col.addView(label(d.name + if (isSelf) ", this phone" else "", 13.5f, textColor, false))
            val seen = d.lastSeenAt?.let { "Last seen ${shortTime(it)}" } ?: ""
            if (seen.isNotBlank()) col.addView(label(seen, 12f, muted, false))
            addView(col)
            addView(linkText("Unlink", red) { unlinkDevice(d, isSelf) }.apply { setPadding(dp(16), dp(12), 0, dp(12)) })
        }
    }

    private fun unlinkDevice(d: DeviceInfo, isSelf: Boolean) {
        runTask(if (isSelf) "Unpairing this phone..." else "Unlinking ${d.name}...") {
            client().revokeDevice(d.id)
            if (isSelf) {
                forgetDevice()
                statusText.text = "This phone unpaired."
            } else {
                statusText.text = "Unlinked ${d.name}."
            }
            loadDevices()
        }
    }

    // Emergency stop from the phone — POST /focus/stop; the desktop watcher
    // force-ends the block (even a locked Zen) and the banner clears.
    private fun confirmEmergencyStop() {
        if (store.token.isNullOrBlank()) { statusText.text = "Pair first to stop a desktop block."; return }
        hapticPress()
        android.app.AlertDialog.Builder(this)
            .setTitle("Stop focus everywhere?")
            .setMessage("This ends the active timer or Zen block on desktop and clears the phone blocker.")
            .setPositiveButton("Stop now") { _, _ ->
                hapticConfirm()
                runTask("Stopping focus...") {
                    client().stopFocus()
                    if (::focusBanner.isInitialized) focusBanner.visibility = View.GONE
                    statusText.text = "Focus block stopped."
                }
            }
            .setNegativeButton("Cancel", null)
            .show()
    }

    private fun checkFocusState() {
        if (store.token.isNullOrBlank()) return
        scope.launch {
            val focus = try { client().focus() } catch (_: Throwable) { return@launch }
            if (::focusBanner.isInitialized) {
                if (focus.active) {
                    val until = focus.endsAt?.let { "Until ${shortTime(it)}" } ?: "No end time set"
                    // mode-derived so a plain timer reads "FOCUS TIMER" and a
                    // Zen block reads "ZEN - STRICT" etc. (was always strict).
                    val eff = focus.effectiveIntensity
                    val heading = if (eff == "notify") "Focus timer active" else "Zen ${eff.uppercase()} active"
                    focusBannerTitle.text = heading
                    focusBannerTitle.setTextColor(if (eff == "notify") accent else amber)
                    focusBannerDetail.text = "${focus.title ?: "Focus"}  ·  $until"
                    focusBanner.background = rippleRounded(panel2, dp(16), if (eff == "notify") accent else amber)
                    focusBanner.visibility = View.VISIBLE
                } else {
                    focusBanner.visibility = View.GONE
                }
            }
            // The guard is persistent: run it whenever the blocker is on (it
            // polls /focus itself and enforces only while a block is live), so a
            // desktop Zen that starts later is caught within seconds instead of
            // waiting for the app to be reopened.
            if (store.blockerEnabled) {
                ZenWatchService.start(this@MainActivity)
            } else {
                ZenWatchService.ensure(this@MainActivity)
            }
        }
    }

    // [sentinel] Arm/disarm speech capture on the desktop from the phone.
    private fun showSentinel() {
        if (store.token.isNullOrBlank()) { statusText.text = "Pair first to control Sentinel."; return }
        scope.launch {
            val s = try { client().sentinel() } catch (t: Throwable) {
                statusText.text = "Sentinel unavailable: ${t.message}"; return@launch
            }
            val st = s.optJSONObject("status")
            val statusAt = s.optString("status_at", "")
            val fresh = statusAt.isNotBlank() && try {
                java.time.Duration.between(java.time.OffsetDateTime.parse(statusAt).toInstant(), java.time.Instant.now()).toMinutes() < 5
            } catch (_: Throwable) { false }
            val running = st?.optBoolean("running", false) == true && fresh
            val armed = s.optBoolean("armed", false)
            val detail = buildString {
                append(when {
                    running -> "Listening on the desktop · ${st?.optInt("saved", 0) ?: 0} clips saved"
                    armed -> "Requested — waiting for the desktop. Apex must be open there with Phone control on."
                    else -> "Off. Starts listening on the desktop and keeps only Indian-language speech (audio + text, saved on the PC)."
                })
                if (st?.optBoolean("mic_silent", false) == true) append("\n\nThe desktop microphone is sending silence.")
                st?.optString("error", "")?.takeIf { it.isNotBlank() && it != "null" }?.let { append("\n\n$it") }
            }
            val dialog = android.app.AlertDialog.Builder(this@MainActivity).setTitle("Desktop Sentinel").setMessage(detail)
            if (running || armed) {
                dialog.setPositiveButton("Stop") { _, _ ->
                    hapticConfirm()
                    runTask("Stopping Sentinel...") { client().setSentinel(false); statusText.text = "Sentinel stop requested." }
                }
            } else {
                // A dialog with a message can't also show a list, so two buttons.
                fun arm(label: String, minutes: Int) {
                    hapticConfirm()
                    runTask("Starting Sentinel...") {
                        client().setSentinel(true, minutes)
                        statusText.text = "Sentinel requested for $label."
                    }
                }
                dialog.setPositiveButton("Start 2 h") { _, _ -> arm("2 hours", 120) }
                dialog.setNeutralButton("30 min") { _, _ -> arm("30 minutes", 30) }
            }
            dialog.setNegativeButton("Close", null).show()
        }
    }

    // ═══════════════════════════════════════════════════════════════════════
    // Pairing (QR + manual)
    // ═══════════════════════════════════════════════════════════════════════
    private fun launchScan() {
        val opts = ScanOptions()
            .setDesiredBarcodeFormats(ScanOptions.QR_CODE)
            .setPrompt("Scan the Apex pairing QR shown on your desktop")
            .setBeepEnabled(false)
            .setOrientationLocked(false)
        scanLauncher.launch(opts)
    }

    private fun handleScan(raw: String) {
        selectTab("settings")
        var apiBase: String? = null
        var code: String? = null
        try {
            val j = JSONObject(raw)
            if (j.optString("type") == "apex_pair") {
                apiBase = j.optString("api_base").ifBlank { null }
                code = j.optString("code").ifBlank { null }
            }
        } catch (_: Exception) { /* not JSON - fall through */ }
        if (code == null) {
            val m = Regex("/pairing-codes/(\\d{6})").find(raw)
            code = m?.groupValues?.getOrNull(1) ?: raw.trim().takeIf { it.matches(Regex("\\d{6}")) }
        }
        if (apiBase != null) { apiBaseInput.setText(apiBase); store.apiBase = apiBase }
        if (code != null) {
            codeInput.setText(code)
            statusText.text = "Pairing"
            pairDevice()
        } else {
            statusText.text = "That QR didn't contain an Apex pairing code."
        }
    }

    private fun pairDevice() {
        val code = codeInput.text.toString().trim()
        if (code.length != 6) { statusText.text = "Enter the 6 digit pairing code."; return }
        if (::pairButton.isInitialized) { pairButton.isEnabled = false; pairButton.text = "Pairing..." }
        if (::pairBadge.isInitialized) {
            pairBadge.text = "Connecting"
            pairBadge.setTextColor(amber)
        }
        runTask("Contacting server...") {
            try {
                val result = client().pair(code, deviceInput.text.toString().trim().ifBlank { store.deviceName })
                store.apiBase = result.apiBase
                store.token = result.token
                store.deviceId = result.deviceId
                store.deviceName = result.deviceName
                codeInput.setText("")
                renderStoredState()
                renderReadiness()
                hapticConfirm(pairBadge)
                statusText.text = "Paired. This phone is now linked."
                pingHealth()
                loadDevices()      // device list updates live, right where you are
                refreshFromServer()
            } finally {
                if (::pairButton.isInitialized) { pairButton.isEnabled = true; pairButton.text = "Pair with code" }
                renderStoredState() // resets the badge to PAIRED / NOT PAIRED even on failure
            }
        }
    }

    private fun forgetDevice() {
        store.clearToken()
        ApexApiClient.cacheOf(this).edit().clear().apply()
        tasks = emptyList(); notes = emptyList(); currentRoutine = null; tasksLoaded = false
        renderTasks(); renderNotesList(); renderScheduleControls()
        if (store.autoSync) { store.autoSync = false; WellbeingSyncWorker.cancel(this) }
        renderStoredState()
        renderReadiness()
        statusText.text = "Device unpaired."
    }

    // ═══════════════════════════════════════════════════════════════════════
    // State rendering + server I/O
    // ═══════════════════════════════════════════════════════════════════════
    private fun syncedAt(): String = store.lastSyncAt?.let { "Last sync ${shortTime(it)}" } ?: "Not synced yet"

    private fun renderStoredState() {
        if (!::pairBadge.isInitialized) return
        apiBaseInput.setText(store.apiBase)
        deviceInput.setText(store.deviceName)
        val paired = !store.token.isNullOrBlank()
        pairBadge.text = if (paired) syncedAt() else "Open Settings, Phone and sync on your desktop, then scan the code."
        pairBadge.setTextColor(if (paired) muted else amber)
        renderReadiness()
    }

    private fun renderLocalUsage() {
        if (!::usageTotalText.isInitialized) return
        if (!WellbeingReader.hasUsageAccess(this)) {
            usageTotalText.text = "Needs access"
            usageBarsBox.removeAllViews()
            return
        }
        scope.launch {
            val sessions = try {
                withContext(Dispatchers.IO) { WellbeingReader.readToday(this@MainActivity) }
            } catch (_: Throwable) { emptyList() }
            usageBarsBox.removeAllViews()
            if (sessions.isEmpty()) {
                usageTotalText.text = "No activity yet"
                return@launch
            }
            drawUsage(sessions)
        }
    }

    private fun drawUsage(sessions: List<WellbeingSession>) {
            usageBarsBox.removeAllViews()
            val total = sessions.sumOf { it.minutes }.roundToInt()
            val ranking = UsageRanking(sessions, usageGroup, sortByOpens, usageLimit)
            usageGroup = ranking.category
            val grouped = ranking.groups
            val matching = ranking.matching
            val top = ranking.visible
            usageTotalText.text = fmtMins(total)
            val most = if (sortByOpens) matching.maxOf { it.launches } else matching.maxOf { it.minutes }.roundToInt()
            fun chooseCategory(key: String) {
                usageGroup = key
                usageLimit = 7
                drawUsage(sessions)
            }
            val shares = grouped.entries.map { it.key to it.value.sumOf { s -> s.minutes } }.sortedByDescending { it.second }
            usageBarsBox.addView(LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                setPadding(0, dp(4), 0, dp(6))
                addView(FrameLayout(this@MainActivity).apply {
                    layoutParams = LinearLayout.LayoutParams(dp(128), dp(128)).also { it.marginEnd = dp(20) }
                    val donut = DonutView(this@MainActivity, panel2)
                    addView(donut, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
                    donut.setParts(shares.map { (key, m) -> (if (usageGroup.isEmpty() || usageGroup == key) categoryColor(key) else tint(categoryColor(key), 70)) to m.toFloat() }, !usageDrawn)
                    usageDrawn = true
                    val shown = shares.firstOrNull { it.first == usageGroup }?.second?.roundToInt() ?: total
                    addView(label(fmtMins(shown), 18f, textColor, true).apply { gravity = Gravity.CENTER },
                        FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
                })
                addView(LinearLayout(this@MainActivity).apply {
                    orientation = LinearLayout.VERTICAL
                    layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                    shares.forEach { (key, m) ->
                        val selected = key == usageGroup
                        addView(LinearLayout(this@MainActivity).apply {
                            orientation = LinearLayout.HORIZONTAL
                            gravity = Gravity.CENTER_VERTICAL
                            minimumHeight = dp(44)
                            addView(View(this@MainActivity).apply { background = dot(categoryColor(key)) }, LinearLayout.LayoutParams(dp(10), dp(10)).also { it.marginEnd = dp(12) })
                            addView(label(if (key == "mobile") "Unsorted" else key.replaceFirstChar { it.uppercase() }, 14.5f, if (selected) accent else textColor, selected).apply {
                                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                            })
                            addView(label(fmtMins(m.roundToInt()), 13.5f, muted, false))
                            isSelected = selected
                            setOnClickListener { hapticTap(this); chooseCategory(if (selected) "" else key) }
                        })
                    }
                })
            })
            usageBarsBox.addView(LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                setPadding(0, dp(12), 0, dp(4))
                addView(segment("By time", !sortByOpens) { sortByOpens = false; drawUsage(sessions) })
                addView(segment("By opens", sortByOpens) { sortByOpens = true; drawUsage(sessions) })
            })
            top.forEachIndexed { i, s ->
                if (i > 0) usageBarsBox.addView(space(6))
                usageBarsBox.addView(usageBarRow(
                    s.appName ?: s.packageName.substringAfterLast('.'),
                    s.minutes.roundToInt(),
                    most,
                    s.category,
                    s.launches,
                    s.packageName,
                ))
            }
            usageBarsBox.addView(space(8))
            if (matching.size > usageLimit || usageLimit > 7) {
                usageBarsBox.addView(linkText(if (matching.size > usageLimit) "More apps" else "Show fewer") {
                    usageLimit = if (matching.size > usageLimit) usageLimit + 7 else 7
                    drawUsage(sessions)
                })
            }
            val hidden = store.ignoredPkgs.size
            if (hidden > 0) {
                usageBarsBox.addView(space(6))
                usageBarsBox.addView(linkText("Show $hidden hidden app${if (hidden == 1) "" else "s"}", muted) {
                    store.ignoredPkgs = emptySet()
                    renderLocalUsage()
                    statusText.text = "All hidden apps restored."
                })
            }
    }

    private fun pingHealth(verbose: Boolean = false) {
        scope.launch {
            val ok = try { client().health().optBoolean("ok", false) } catch (_: Throwable) { false }
            setStatusDot(ok)
            if (verbose) statusText.text = if (ok) "Connected." else "Cannot reach your desktop."
            if (ok && !store.token.isNullOrBlank()) {
                try {
                    client().me()
                    if (::pairBadge.isInitialized) {
                        pairBadge.text = syncedAt()
                        pairBadge.setTextColor(muted)
                    }
                } catch (_: Throwable) {
                    if (::pairBadge.isInitialized) {
                        pairBadge.text = "Pairing was removed. Scan a new QR code."
                        pairBadge.setTextColor(red)
                                }
                    if (verbose) statusText.text = "This phone is no longer paired. Scan a new QR code."
                }
            }
        }
    }

    private fun renderLanLink() {
        if (!::lanStatusText.isInitialized) return
        lanStatusText.text = if (lanLink.linked) "Works on the same Wi-Fi too" else "Same Wi-Fi link"
        lanAction.text = if (lanLink.linked) "Remove" else "Set up"
    }

    private fun tryAutoLink() {
        scope.launch {
            val ok = withContext(Dispatchers.IO) { lanLink.autoLink(store.token, store.deviceName) }
            if (ok) {
                renderLanLink()
                statusText.text = "Apex now also works over your Wi-Fi."
            }
        }
    }

    private fun findLanHub() {
        runTask("Looking for Apex on this Wi-Fi...") {
            val found = withContext(Dispatchers.IO) { lanLink.rediscover() }
            renderLanLink()
            statusText.text = when {
                found == null -> "No Apex desktop answered. Is Apex open on the PC, on this same Wi-Fi?"
                lanLink.linked -> "Found your PC at ${found.removePrefix("http://")}."
                else -> "Found ${lanLink.hubName ?: "a PC"} - link it with the code from its Settings > Mobile."
            }
        }
    }

    private fun showLanCodeDialog() {
        val codeField = input("6-digit code").apply { inputType = InputType.TYPE_CLASS_NUMBER }
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(12), dp(20), dp(4))
            addView(field("Code from PC (Settings > Mobile > Wi-Fi link)", codeField))
        }
        android.app.AlertDialog.Builder(this)
            .setTitle("Link over Wi-Fi")
            .setView(root)
            .setPositiveButton("Link") { _, _ ->
                val code = codeField.text.toString().trim()
                runTask("Linking with your PC...") {
                    withContext(Dispatchers.IO) { lanLink.linkWithCode(code, store.deviceName) }
                    renderLanLink()
                    statusText.text = "Linked over Wi-Fi to ${lanLink.hubName ?: "your PC"}."
                }
            }
            .setNegativeButton("Cancel", null)
            .show()
    }

    private fun client(): ApexApiClient {
        val base = (if (::apiBaseInput.isInitialized) apiBaseInput.text.toString() else store.apiBase)
            .trim().trimEnd('/').ifBlank { ApexStore.DEFAULT_API_BASE }
        store.apiBase = base
        if (::deviceInput.isInitialized) store.deviceName = deviceInput.text.toString()
        return ApexApiClient(base, tokenProvider = { store.token }, lan = lanLink, cache = ApexApiClient.cacheOf(this))
    }

    // Loads quietly: the page already shows the last known plan, so only a
    // refresh the user asked for reports a problem. One part failing does not
    // hold back the others.
    private fun refreshFromServer(asked: Boolean = false) {
        if (store.token.isNullOrBlank()) { return }
        scope.launch {
            val api = client()
            var problem: Throwable? = null
            suspend fun <T> part(load: suspend () -> T): T? = try { load() }
                catch (stop: kotlinx.coroutines.CancellationException) { throw stop }
                catch (error: Throwable) { problem = problem ?: error; null }

            val routine = part { api.todayRoutine() }?.let { fresh ->
                // A wake/sleep time edited on this phone while offline/unpaired must
                // win over an older server copy — push it up rather than letting the
                // refresh reschedule the alarm from the server's stale time.
                val localEdit = store.routineLocalEditAt
                if (localEdit.isNullOrBlank() || localEdit <= (fresh.editedAt ?: "")) fresh else {
                    val local = fresh.copy(
                        wakeTime = store.lastWakeTime ?: fresh.wakeTime,
                        sleepTime = store.lastSleepTime ?: fresh.sleepTime,
                    )
                    runCatching { api.saveRoutineTimes(local) }.onSuccess { store.routineLocalEditAt = null }.getOrDefault(local)
                }
            }
            val loaded = part { api.tasks() }
            part { api.notes() }?.let { notes = it }
            part { api.dueReminders() }?.let { reminders = it }
            stopSpinners()

            if (routine != null) {
                currentRoutine = routine
                store.lastRoutineSummary = buildString {
                    append("Morning ${routine.wakeTime ?: "--"}   -   Night ${routine.sleepTime ?: "--"}")
                    routine.objective?.takeIf { it.isNotBlank() }?.let { append("\nMain goal: $it") }
                    routine.weekWorkLine?.let { append("\n$it") }
                }
                RoutineAlarmScheduler.scheduleConfigured(this@MainActivity, routine)
            }
            if (loaded != null) {
                tasks = loaded
                tasksLoaded = true
                TaskReminderScheduler.reconcile(this@MainActivity, tasks, currentRoutine?.contests)
            }
            renderScheduleControls()
            renderReminders()
            renderNotesList()
            renderTasks()
            if (routine == null && loaded == null) {
                setStatusDot(false)
                if (asked) statusText.text = friendly(problem)
                return@launch
            }
            setStatusDot(true)
            store.lastSyncAt = Instant.now().toString()
            if (asked) statusText.text = problem?.let { "Some of it did not load. ${friendly(it)}" } ?: "Up to date."
            checkFocusState()
            if (ApexApiClient.lastRoute == "cloud" && !lanLink.linked) tryAutoLink()
            loadProgress()
            runCatching { phoneFocus.sync(client()) }
            syncJournal(quiet = true)
        }
    }

    // Says what to do, never the server's own text.
    private fun friendly(error: Throwable?): String {
        val text = error?.message.orEmpty()
        val answered = Regex("^(Apex API|Desktop \\(Wi-Fi\\)) (\\d{3})").find(text)?.groupValues?.get(2)?.toInt()
        return when {
            answered == 401 || answered == 403 -> "This phone is no longer paired. Pair it again in Settings."
            answered == 404 -> "That is already gone. Pull down to refresh."
            answered != null || error is java.io.IOException || error is org.json.JSONException -> "Apex can't be reached. Try again in a minute."
            else -> text.ifBlank { "That did not work. Try again." }
        }
    }

    private fun markRoutine(kind: String) {
        if (store.token.isNullOrBlank()) { statusText.text = "Connect your desktop in Settings first."; return }
        runTask("Logging...") {
            client().markEvent(kind)
            reminders = client().dueReminders()
            renderReminders()
            statusText.text = "Logged."
        }
    }

    private fun markObjectiveDone() {
        if (store.token.isNullOrBlank()) { statusText.text = "Connect your desktop in Settings first."; return }
        runTask("Marking goal...") {
            client().markEvent("objective_done")
            statusText.text = "Goal marked done."
            refreshFromServer()
        }
    }

    private fun syncUsage() {
        if (store.token.isNullOrBlank()) { statusText.text = "Connect your desktop in Settings first."; return }
        if (!WellbeingReader.hasUsageAccess(this)) {
            statusText.text = "Allow screen time access first."
            startActivity(Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS))
            return
        }
        if (!store.shareUsage) {
            statusText.text = "Sharing screen time is off in Settings."
            return
        }
        runTask("Reading phone usage...") {
            var sessions = WellbeingReader.readToday(this)
            if (!store.shareAppNames) sessions = sessions.map { it.copy(appName = null) }
            if (sessions.isEmpty()) { statusText.text = "No screen time yet today."; return@runTask }
            client().pushWellbeing(sessions, store.deviceId)
            val total = sessions.sumOf { it.minutes }.roundToInt()
            store.lastSyncAt = Instant.now().toString()
            statusText.text = "Sync done."
            renderLocalUsage()
            renderReadiness()
        }
    }


    private fun toggleAutoSync() {
        val next = !store.autoSync
        if (next) {
            if (store.token.isNullOrBlank()) { statusText.text = "Pair first to enable background sync."; return }
            if (!WellbeingReader.hasUsageAccess(this)) {
                statusText.text = "Allow screen time access first."
                startActivity(Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS))
                return
            }
            store.autoSync = true
            WellbeingSyncWorker.enqueue(this)
            statusText.text = "Background sync on."
        } else {
            store.autoSync = false
            WellbeingSyncWorker.cancel(this)
            statusText.text = "Background sync off."
        }
        renderReadiness()
    }


    private fun renderReadiness() {
        if (!::readinessBox.isInitialized) return
        readinessBox.removeAllViews()
        fun row(title: String, ok: Boolean, fix: () -> Unit) {
            readinessBox.addView(settingRow(title, if (ok) "On" else "Allow", onClick = fix))
        }
        fun open(action: String, own: Boolean = true) = runCatching {
            startActivity(if (own) Intent(action, Uri.parse("package:$packageName")) else Intent(action))
        }
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as android.app.NotificationManager
        val pm = getSystemService(Context.POWER_SERVICE) as android.os.PowerManager
        row("Notifications", nm.areNotificationsEnabled()) { openNotificationSettings() }
        if (Build.VERSION.SDK_INT >= 34) row("Full-screen alarms", nm.canUseFullScreenIntent()) {
            open(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT)
        }
        row("Screen time access", WellbeingReader.hasUsageAccess(this)) { open(Settings.ACTION_USAGE_ACCESS_SETTINGS, own = false) }
        row("Display over other apps", Settings.canDrawOverlays(this)) { open(Settings.ACTION_MANAGE_OVERLAY_PERMISSION) }
        val awake = pm.isIgnoringBatteryOptimizations(packageName)
        row("Run in the background", awake) {
            @Suppress("BatteryLife")
            if (awake) open(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS, own = false)
            else open(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS)
        }
    }

    private fun readinessRow(title: String, detail: String, tone: Int, onTap: (() -> Unit)? = null): LinearLayout {
        return LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            minimumHeight = dp(48)
            setPadding(dp(10), dp(9), dp(10), dp(9))
            background = if (onTap != null) rippleRounded(panel2, dp(10), border2) else rounded(panel2, dp(10), border2)
            if (onTap != null) {
                isFocusable = true
                contentDescription = "$title. $detail. Double tap to open."
                pressable(0.98f)
                setOnClickListener {
                    hapticTap(this)
                    onTap()
                }
            }
            addView(View(this@MainActivity).apply {
                layoutParams = LinearLayout.LayoutParams(dp(9), dp(9)).also { it.marginEnd = dp(10) }
                background = dot(tone)
            })
            val col = LinearLayout(this@MainActivity).apply {
                orientation = LinearLayout.VERTICAL
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            }
            col.addView(label(title, 13.5f, textColor, true))
            col.addView(label(detail, 12f, muted, false))
            addView(col)
        }
    }

    private fun statusPill(textValue: String, tone: Int): TextView {
        return label(textValue, 12f, tone, true).apply {
            setPadding(dp(10), dp(5), dp(10), dp(5))
            background = rounded(tint(tone), dp(999), Color.TRANSPARENT)
            letterSpacing = 0.05f
        }
    }

    private fun runTask(label: String, block: suspend () -> Unit) {
        statusText.text = label
        scope.launch {
            try { block() }
            catch (error: Throwable) { statusText.text = friendly(error) }
            finally { stopSpinners() }
        }
    }

    private fun hapticTap(view: View? = null) {
        val target = view ?: if (::contentFrame.isInitialized) contentFrame else null
        target?.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY)
    }

    // Springy press feedback: tap dips the view, release overshoots back like a
    // physical key. Returns false so the underlying click still fires.
    @android.annotation.SuppressLint("ClickableViewAccessibility")
    private fun View.pressable(scaleTo: Float = 0.94f): View = apply {
        setOnTouchListener { v, e ->
            when (e.actionMasked) {
                MotionEvent.ACTION_DOWN ->
                    v.animate().scaleX(scaleTo).scaleY(scaleTo)
                        .setDuration(90).setInterpolator(DecelerateInterpolator()).start()
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL ->
                    v.animate().scaleX(1f).scaleY(1f)
                        .setDuration(220).setInterpolator(OvershootInterpolator(3f)).start()
            }
            false
        }
    }

    // Tab views are SwipeRefreshLayout > ScrollView > tabColumn. Drill down to
    // the column so its cards can be animated individually.
    private fun tabColumnOf(view: View): ViewGroup? {
        val scroll = (view as? ViewGroup)?.getChildAt(0) as? ViewGroup ?: return null
        return scroll.getChildAt(0) as? ViewGroup
    }

    // Cards/rows fade up one after another so a tab reads as "assembling"
    // rather than snapping in all at once.
    private fun staggerChildren(container: ViewGroup, rise: Int = 16, step: Long = 45L) {
        for (i in 0 until container.childCount) {
            val child = container.getChildAt(i)
            child.alpha = 0f
            child.translationY = dp(rise).toFloat()
            child.animate().alpha(1f).translationY(0f)
                .setStartDelay(step * i)
                .setDuration(360)
                .setInterpolator(DecelerateInterpolator())
                .start()
        }
    }

    private fun hapticPress(view: View? = null) {
        val target = view ?: if (::contentFrame.isInitialized) contentFrame else null
        target?.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS)
    }

    private fun hapticConfirm(view: View? = null) {
        val target = view ?: if (::contentFrame.isInitialized) contentFrame else null
        target?.performHapticFeedback(HapticFeedbackConstants.CONFIRM)
    }

    // ═══════════════════════════════════════════════════════════════════════
    // View builders
    // ═══════════════════════════════════════════════════════════════════════
    private fun card(content: LinearLayout.() -> Unit): LinearLayout {
        return LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(18), dp(18), dp(18), dp(18))
            background = rounded(panel, dp(22), border)
            elevation = 0f
            val params = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            )
            params.setMargins(0, 0, 0, dp(14))
            layoutParams = params
            content()
        }
    }

    private fun field(title: String, input: EditText): LinearLayout {
        return LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            addView(label(title, 12f, muted, true))
            addView(space(4))
            addView(input)
            val params = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            )
            params.setMargins(0, 0, 0, dp(12))
            layoutParams = params
        }
    }

    private fun divider(): View {
        return View(this).apply {
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(1))
            setBackgroundColor(border)
        }
    }

    private fun buttonRow(vararg buttons: Button): LinearLayout {
        return LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            buttons.forEachIndexed { index, button ->
                if (index > 0) addView(View(this@MainActivity).apply {
                    layoutParams = LinearLayout.LayoutParams(dp(8), 1)
                })
                button.layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                addView(button)
            }
        }
    }

    private fun Button.fullWidth(): Button = apply {
        layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
    }

    // Two-line capture tile: bold destination on top, muted explanation under
    // it, border tinted by destination so note vs todo reads at a glance.
    private fun captureChoice(title: String, sub: String, color: Int, onClick: () -> Unit): Button {
        val span = android.text.SpannableString("$title\n$sub")
        val split = title.length
        span.setSpan(android.text.style.RelativeSizeSpan(0.78f), split + 1, span.length, 0)
        span.setSpan(android.text.style.ForegroundColorSpan(muted), split + 1, span.length, 0)
        span.setSpan(android.text.style.StyleSpan(Typeface.BOLD), 0, split, 0)
        return Button(this).apply {
            text = span
            isAllCaps = false
            setTextColor(textColor)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            background = rippleRounded(tint(color, 30), dp(16), Color.TRANSPARENT)
            stateListAnimator = null
            minHeight = dp(62)
            setPadding(dp(12), dp(8), dp(12), dp(8))
            pressable(0.97f)
            setOnClickListener {
                hapticTap(this)
                onClick()
            }
        }
    }

    private fun actionButton(textValue: String, onClick: () -> Unit): Button =
        baseButton(textValue, accent, bg, onClick)

    private fun quietButton(textValue: String, onClick: () -> Unit): Button =
        baseButton(textValue, panel2, textColor, onClick).apply {
            background = rippleRounded(panel2, dp(14), Color.TRANSPARENT)
        }

    private fun wideButton(textValue: String, onClick: () -> Unit): Button =
        baseButton(textValue, accent, bg, onClick).apply {
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
            minHeight = dp(48)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
            setTypeface(typeface, Typeface.BOLD)
        }

    private fun baseButton(textValue: String, color: Int, txtColor: Int, onClick: () -> Unit): Button {
        return Button(this).apply {
            text = textValue
            isAllCaps = false
            setTextColor(txtColor)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f)
            background = rippleRounded(color, dp(14), Color.TRANSPARENT)
            setPadding(dp(14), 0, dp(14), 0)
            minHeight = dp(48)
            stateListAnimator = null
            pressable()
            setOnClickListener {
                hapticTap(this)
                onClick()
            }
        }
    }

    private fun iconButton(glyph: String, description: String, onClick: (View) -> Unit): TextView {
        return TextView(this).apply {
            text = glyph
            contentDescription = description
            isFocusable = true
            setTextColor(textColor)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 22f)
            gravity = Gravity.CENTER
            background = rippleRounded(panel2, dp(10), border2)
            val size = dp(48)
            layoutParams = LinearLayout.LayoutParams(size, size)
            pressable(0.86f)
            setOnClickListener {
                hapticTap(this)
                onClick(this)
            }
        }
    }

    private fun iconImage(res: Int, description: String, onClick: (View) -> Unit): android.widget.ImageView {
        return android.widget.ImageView(this).apply {
            setImageResource(res)
            imageTintList = ColorStateList.valueOf(textColor)
            contentDescription = description
            isFocusable = true
            setPadding(dp(12), dp(12), dp(12), dp(12))
            background = rippleRounded(panel2, dp(10), border2)
            layoutParams = LinearLayout.LayoutParams(dp(48), dp(48))
            pressable(0.86f)
            setOnClickListener {
                hapticTap(this)
                onClick(this)
            }
        }
    }

    private fun input(hintText: String): EditText {
        return EditText(this).apply {
            hint = hintText
            setHintTextColor(faint)
            setTextColor(textColor)
            setSingleLine(true)
            minHeight = dp(48)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            background = rounded(panel2, dp(14), Color.TRANSPARENT)
            setPadding(dp(14), dp(10), dp(14), dp(10))
            // Accent outline while focused so the active field is unmistakable.
            setOnFocusChangeListener { v, has ->
                v.background = rounded(panel2, dp(14), if (has) accent else Color.TRANSPARENT)
            }
        }
    }

    private fun label(value: String, sp: Float, color: Int, bold: Boolean): TextView {
        return TextView(this).apply {
            text = value
            setTextColor(color)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, sp)
            // Real medium weight — faux-bold smears on dark backgrounds.
            if (bold) typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
            setLineSpacing(dp(3).toFloat(), 1.0f)
        }
    }

    private fun space(height: Int): View =
        View(this).apply { layoutParams = LinearLayout.LayoutParams(1, dp(height)) }

    private fun dot(color: Int): GradientDrawable =
        GradientDrawable().apply { shape = GradientDrawable.OVAL; setColor(color) }

    private fun setStatusDot(ok: Boolean) {
        if (::offlineText.isInitialized) offlineText.visibility = if (ok || store.token.isNullOrBlank()) View.GONE else View.VISIBLE
    }

    private fun rounded(fill: Int, radius: Int, stroke: Int): GradientDrawable {
        return GradientDrawable().apply {
            setColor(fill)
            cornerRadius = radius.toFloat()
            if (stroke != Color.TRANSPARENT) setStroke(dp(1), stroke)
        }
    }

    private fun rippleRounded(fill: Int, radius: Int, stroke: Int): Drawable {
        val content = rounded(fill, radius, stroke)
        val mask = GradientDrawable().apply { setColor(Color.WHITE); cornerRadius = radius.toFloat() }
        return RippleDrawable(ColorStateList.valueOf(Color.parseColor("#33FFFFFF")), content, mask)
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).roundToInt()

    // ends_at / timestamps from the API are UTC ISO. Render them in the
    // phone's LOCAL zone — the old string-slice showed raw UTC (a 10:08 IST
    // block read as "04:08"), which looked like a broken/expired timer.
    private fun shortTime(iso: String): String = try {
        val instant = runCatching { java.time.Instant.parse(iso) }
            .getOrElse { java.time.OffsetDateTime.parse(iso).toInstant() }
        java.time.format.DateTimeFormatter.ofPattern("HH:mm")
            .withZone(java.time.ZoneId.systemDefault())
            .format(instant)
    } catch (_: Exception) { iso.substringAfter('T').take(5) }

    private fun requestNotificationPermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            notificationPermLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
    }

    // ── page pieces: every tab is built from these ───────────────────────────
    // A section that folds, with its count or state on the right. The choice is
    // remembered, so a page looks the way it was left.
    private val foldIcons = mapOf(
        "today.next" to "calendar", "today.alarms" to "bell", "journal.past" to "book",
        "activity.points" to "medal", "activity.recaps" to "laptop",
        "settings.Desktop" to "laptop", "settings.Reminders" to "bell", "settings.Daily limits" to "phone",
        "settings.Focus" to "timer", "settings.Permissions" to "lock", "settings.Privacy" to "shield", "settings.Answer Lens" to "help",
    )

    private class Fold(val view: LinearLayout, val body: LinearLayout, val summary: TextView)

    private fun fold(key: String, title: String, open: Boolean = false, onToggle: ((Boolean) -> Unit)? = null): Fold {
        val prefs = getSharedPreferences("folds", MODE_PRIVATE)
        val initially = if (onToggle != null) open else prefs.getBoolean(key, open)
        val summary = label("", 13f, muted, false)
        val body = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(0, 0, 0, dp(10))
            visibility = if (initially) View.VISIBLE else View.GONE
        }
        val arrow = android.widget.ImageView(this).apply {
            setImageResource(R.drawable.ic_chevron)
            imageTintList = ColorStateList.valueOf(faint)
            rotation = if (initially) 180f else 0f
            layoutParams = LinearLayout.LayoutParams(dp(20), dp(20)).also { it.marginStart = dp(8) }
        }
        val view = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            addView(LinearLayout(this@MainActivity).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                minimumHeight = dp(54)
                foldIcons[key]?.let { addView(tile(it)) }
                addView(label(title, 16f, textColor, true).apply {
                    layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                })
                addView(summary)
                addView(arrow)
                setOnClickListener {
                    hapticTap(this)
                    val now = body.visibility != View.VISIBLE
                    body.visibility = if (now) View.VISIBLE else View.GONE
                    arrow.animate().rotation(if (now) 180f else 0f).setDuration(150).start()
                    if (onToggle == null) prefs.edit().putBoolean(key, now).apply() else onToggle(now)
                }
            })
            addView(body)
            addView(hairline())
        }
        return Fold(view, body, summary)
    }

    private fun hairline(): View = View(this).apply {
        layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(1))
        setBackgroundColor(border)
    }

    private fun linkRow(title: String, summary: TextView, icon: String, onClick: () -> Unit): LinearLayout = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        addView(LinearLayout(this@MainActivity).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            minimumHeight = dp(54)
            addView(tile(icon))
            addView(label(title, 16f, textColor, true).apply {
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            })
            addView(summary)
            addView(android.widget.ImageView(this@MainActivity).apply {
                setImageResource(R.drawable.ic_chevron)
                imageTintList = ColorStateList.valueOf(faint)
                rotation = -90f
                layoutParams = LinearLayout.LayoutParams(dp(20), dp(20)).also { it.marginStart = dp(8) }
            })
            setOnClickListener { hapticTap(this); onClick() }
        })
        addView(hairline())
    }

    private fun linkText(text: String, color: Int = accent, onClick: (View) -> Unit): TextView = label(text, 14f, color, true).apply {
        setPadding(0, dp(12), 0, dp(12))
        setOnClickListener { hapticTap(this); onClick(this) }
    }

    private fun segment(text: String, on: Boolean, onClick: () -> Unit): TextView = label(text, 13.5f, if (on) accent else muted, on).apply {
        gravity = Gravity.CENTER
        setPadding(dp(4), dp(10), dp(4), dp(10))
        background = rippleRounded(if (on) accentSoft else Color.TRANSPARENT, dp(12), Color.TRANSPARENT)
        layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        setOnClickListener { hapticTap(this); onClick() }
    }

    // One quiet row that says what can be added; it becomes the form on tap.
    private fun composerRow(text: String, onClick: () -> Unit): LinearLayout = LinearLayout(this).apply {
        orientation = LinearLayout.HORIZONTAL
        gravity = Gravity.CENTER_VERTICAL
        minimumHeight = dp(50)
        setPadding(dp(14), 0, dp(14), 0)
        background = rippleRounded(panel, dp(14), Color.TRANSPARENT)
        layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
            .also { it.setMargins(0, dp(4), 0, dp(8)) }
        addView(android.widget.ImageView(this@MainActivity).apply {
            setImageResource(R.drawable.ic_add)
            imageTintList = ColorStateList.valueOf(accent)
            layoutParams = LinearLayout.LayoutParams(dp(20), dp(20)).also { it.marginEnd = dp(12) }
        })
        addView(label(text, 14.5f, muted, false))
        setOnClickListener { hapticTap(this); onClick() }
    }

    private fun composer(text: String, form: LinearLayout.(() -> Unit) -> EditText): LinearLayout = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        val panelBox = card { visibility = View.GONE }
        lateinit var field: EditText
        val row = composerRow(text) {}
        row.setOnClickListener {
            hapticTap(row)
            row.visibility = View.GONE
            panelBox.visibility = View.VISIBLE
            focusAndType(field)
        }
        field = panelBox.form { hideKeyboard(); panelBox.visibility = View.GONE; row.visibility = View.VISIBLE }
        addView(row)
        addView(panelBox)
    }

    private fun composerActions(close: () -> Unit, save: String, extra: Pair<String, () -> Unit>? = null, onSave: () -> Unit): LinearLayout =
        LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, dp(8), 0, 0)
            if (extra != null) addView(linkText(extra.first, muted) { extra.second() })
            addView(View(this@MainActivity).apply { layoutParams = LinearLayout.LayoutParams(0, 1, 1f) })
            addView(linkText("Close", muted) { close() }.apply { setPadding(0, dp(12), dp(16), dp(12)) })
            addView(actionButton(save) { onSave() })
        }

    private fun focusAndType(field: View?) {
        field ?: return
        field.requestFocus()
        field.postDelayed({
            (getSystemService(Context.INPUT_METHOD_SERVICE) as android.view.inputmethod.InputMethodManager)
                .showSoftInput(field, android.view.inputmethod.InputMethodManager.SHOW_IMPLICIT)
        }, 120)
    }

    private fun hideKeyboard() {
        currentFocus?.let { v ->
            (getSystemService(Context.INPUT_METHOD_SERVICE) as android.view.inputmethod.InputMethodManager)
                .hideSoftInputFromWindow(v.windowToken, 0)
            v.clearFocus()
        }
    }

    // Settings sections share the same fold, with a longer summary.
    private fun collapsibleCard(
        title: String,
        summary: String,
        initiallyOpen: Boolean = false,
        content: LinearLayout.() -> Unit,
    ): LinearLayout = fold("settings.$title", title, initiallyOpen).also {
        it.summary.text = summary
        it.body.content()
    }.view
}
