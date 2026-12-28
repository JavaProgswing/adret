package dev.adret.mobile

import android.content.Context
import android.media.MediaRecorder
import android.os.Build
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.time.LocalDate
import java.time.OffsetDateTime
import java.util.UUID

// A journal entry written on the phone. The phone keeps its own copy (text +
// voice note file) and queues it to the desktop journal through the cloud
// inbox; `sentAt` marks a successful upload, `onDesktop` that the desktop has
// imported it (the cloud no longer lists it).
data class JournalEntry(
    val id: String,
    val date: String,
    val createdAt: String,
    val text: String,
    val mood: Int? = null,
    val audioFile: String? = null,
    val audioSeconds: Int = 0,
    val sentAt: String? = null,
    val onDesktop: Boolean = false,
)

class JournalStore(context: Context) {
    private val dir = File(context.filesDir, "journal").apply { mkdirs() }
    private val audioDir = File(dir, "audio").apply { mkdirs() }
    private val file = File(dir, "entries.json")
    private val prefs = context.getSharedPreferences("adret_journal", Context.MODE_PRIVATE)

    @Synchronized
    fun all(): List<JournalEntry> = runCatching {
        val arr = JSONArray(file.takeIf { it.exists() }?.readText() ?: "[]")
        (0 until arr.length()).map { i ->
            val o = arr.getJSONObject(i)
            JournalEntry(
                id = o.getString("id"),
                date = o.getString("date"),
                createdAt = o.getString("createdAt"),
                text = o.optString("text"),
                mood = o.optInt("mood", 0).takeIf { it in 1..5 },
                audioFile = o.optString("audioFile").takeIf { it.isNotBlank() },
                audioSeconds = o.optInt("audioSeconds", 0),
                sentAt = o.optString("sentAt").takeIf { it.isNotBlank() },
                onDesktop = o.optBoolean("onDesktop", false),
            )
        }.sortedByDescending { it.createdAt }
    }.getOrDefault(emptyList())

    @Synchronized
    private fun write(entries: List<JournalEntry>) {
        val arr = JSONArray()
        entries.forEach { e ->
            arr.put(JSONObject()
                .put("id", e.id).put("date", e.date).put("createdAt", e.createdAt).put("text", e.text)
                .put("mood", e.mood ?: 0).put("audioFile", e.audioFile ?: "")
                .put("audioSeconds", e.audioSeconds).put("sentAt", e.sentAt ?: "")
                .put("onDesktop", e.onDesktop))
        }
        // Write-then-rename so a crash mid-save never leaves a truncated journal.
        val tmp = File(dir, "entries.json.tmp")
        tmp.writeText(arr.toString())
        tmp.renameTo(file)
    }

    @Synchronized
    fun add(text: String, mood: Int?, audio: File?, audioSeconds: Int, date: String = LocalDate.now().toString()): JournalEntry {
        val entry = JournalEntry(
            id = UUID.randomUUID().toString(),
            date = date,
            createdAt = OffsetDateTime.now().withNano(0).toString(),
            text = text.trim(),
            mood = mood,
            audioFile = audio?.name,
            audioSeconds = audioSeconds,
        )
        write(listOf(entry) + all())
        return entry
    }

    @Synchronized
    fun update(id: String, change: (JournalEntry) -> JournalEntry) {
        write(all().map { if (it.id == id) change(it) else it })
    }

    @Synchronized
    fun delete(id: String) {
        val entries = all()
        entries.find { it.id == id }?.audioFile?.let { audioFile(it).delete() }
        write(entries.filter { it.id != id })
    }

    fun audioFile(name: String): File = File(audioDir, name)
    fun newRecordingFile(): File = File(audioDir, "voice-${System.currentTimeMillis()}.m4a")

    // Day streak: consecutive days, ending today or yesterday, with an entry.
    fun streak(entries: List<JournalEntry> = all()): Int {
        val days = entries.map { it.date }.toSet()
        var day = LocalDate.now()
        if (day.toString() !in days) day = day.minusDays(1)
        var n = 0
        while (day.toString() in days) { n++; day = day.minusDays(1) }
        return n
    }

    // Optional 4-8 digit lock, separate from the alarm PIN.
    var pinHash: String?
        get() = prefs.getString("pin_hash", null)
        set(value) = prefs.edit().putString("pin_hash", value).apply()
    fun setPin(pin: String) { pinHash = sha256(pin) }
    fun checkPin(pin: String): Boolean = pinHash != null && pinHash == sha256(pin)
    private fun sha256(s: String): String =
        java.security.MessageDigest.getInstance("SHA-256").digest(((prefs.getString("pin_salt", null) ?: "adret-journal:") + s).toByteArray())
            .joinToString("") { "%02x".format(it) }
}

// Thin MediaRecorder wrapper: AAC in an MP4 container (.m4a), which the
// desktop journal plays as audio/mp4.
class VoiceRecorder(private val context: Context) {
    private var recorder: MediaRecorder? = null
    var file: File? = null
        private set
    private var startedAt = 0L

    val isRecording get() = recorder != null
    val elapsedSeconds get() = if (recorder == null) 0 else ((System.currentTimeMillis() - startedAt) / 1000).toInt()

    fun start(target: File) {
        val r = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) MediaRecorder(context) else @Suppress("DEPRECATION") MediaRecorder()
        r.setAudioSource(MediaRecorder.AudioSource.MIC)
        r.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
        r.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
        r.setAudioEncodingBitRate(64_000)
        r.setAudioSamplingRate(44_100)
        r.setOutputFile(target.absolutePath)
        r.prepare()
        r.start()
        recorder = r
        file = target
        startedAt = System.currentTimeMillis()
    }

    // Returns the recorded seconds, or 0 if nothing usable was captured.
    fun stop(): Int {
        val r = recorder ?: return 0
        val secs = elapsedSeconds
        recorder = null
        val ok = runCatching { r.stop() }.isSuccess
        r.release()
        if (!ok || secs < 1) { file?.delete(); file = null; return 0 }
        return secs
    }

    fun cancel() {
        recorder?.let { r -> runCatching { r.stop() }; r.release() }
        recorder = null
        file?.delete()
        file = null
    }
}
