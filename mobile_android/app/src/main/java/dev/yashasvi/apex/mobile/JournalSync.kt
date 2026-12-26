package dev.yashasvi.apex.mobile

import android.util.Base64
import org.json.JSONObject
import java.time.OffsetDateTime

// Uploads unsent phone journal entries, then marks entries the desktop has
// already imported. Shared by the Journal tab and the background worker.
object JournalSync {
    data class Result(val sent: Int, val failed: Int, val error: String?)

    suspend fun run(journal: JournalStore, client: ApexApiClient): Result {
        var sent = 0
        var failed = 0
        var error: String? = null
        for (e in journal.all().filter { it.sentAt == null }) {
            try {
                val body = JSONObject()
                    .put("id", e.id).put("date", e.date).put("created_at", e.createdAt)
                    .put("text", e.text).put("audio_seconds", e.audioSeconds)
                if (e.mood != null) body.put("mood", e.mood)
                e.audioFile?.let { journal.audioFile(it) }?.takeIf { it.exists() }?.let { f ->
                    body.put("audio_b64", Base64.encodeToString(f.readBytes(), Base64.NO_WRAP))
                    body.put("audio_mime", "audio/mp4")
                }
                client.pushJournalEntry(body)
                journal.update(e.id) { it.copy(sentAt = OffsetDateTime.now().withNano(0).toString()) }
                sent++
            } catch (t: Throwable) {
                failed++
                error = t.message
            }
        }
        val waiting = journal.all().filter { it.sentAt != null && !it.onDesktop }
        if (waiting.isNotEmpty()) {
            runCatching { client.journalPendingIds() }.onSuccess { pending ->
                waiting.filter { it.id !in pending }.forEach { e -> journal.update(e.id) { it.copy(onDesktop = true) } }
            }
        }
        return Result(sent, failed, error)
    }
}
