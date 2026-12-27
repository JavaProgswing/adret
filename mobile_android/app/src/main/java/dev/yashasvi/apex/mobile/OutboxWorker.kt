package dev.yashasvi.apex.mobile

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit

/** Sends edits made without a connection once there is one, also with the app closed. */
class OutboxWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val desk = LocalDesk(applicationContext)
        if (!hasPc(applicationContext) || desk.waiting == 0) return Result.success()
        // Any read sends what waits first.
        runCatching { ApexApiClient.forStore(applicationContext, ApexStore(applicationContext)).tasks() }
        return if (desk.waiting == 0) Result.success() else Result.retry()
    }

    companion object {
        fun enqueue(context: Context) = WorkManager.getInstance(context).enqueueUniqueWork("apex-outbox", ExistingWorkPolicy.REPLACE,
            OneTimeWorkRequestBuilder<OutboxWorker>()
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .setInitialDelay(20, TimeUnit.SECONDS)
                .setBackoffCriteria(BackoffPolicy.LINEAR, 3, TimeUnit.MINUTES).build())
    }
}
