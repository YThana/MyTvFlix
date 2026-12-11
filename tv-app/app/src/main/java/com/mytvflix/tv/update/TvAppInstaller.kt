package com.mytvflix.tv.update

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.IntentCompat
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.withContext
import java.io.File

/**
 * Installs a verified TV App APK on this TV: checks Android's one-time "Install unknown apps"
 * permission and hands the file to Android's [PackageInstaller].
 *
 * Screen logic depends on this interface so tests run on the computer without a TV or emulator.
 */
interface TvAppInstaller {
    /** Where the downloaded APK should be saved before [install] hands it to Android. */
    val downloadFile: File

    /** Whether Android allows this TV App to install updates without opening TV Settings first. */
    fun canInstall(): Boolean

    /** Outcomes emitted by Android's [PackageInstaller] after [install] commits a session. */
    val results: Flow<InstallResult>

    /** Copies the verified [apkFile] into a [PackageInstaller] session and commits it. */
    suspend fun install(apkFile: File)
}

/** What Android's [PackageInstaller] reports for a self-update session. */
sealed interface InstallResult {
    /** Android asks the viewer to confirm installing the update using [confirmIntent]. */
    data class NeedsConfirmation(val confirmIntent: Intent) : InstallResult

    /** The update was installed (Android normally stops this process as it replaces the app). */
    data object Succeeded : InstallResult

    /** The viewer pressed Cancel on Android's install dialog. */
    data object Cancelled : InstallResult

    /** Android couldn't install the update; [message] explains why and what to do. */
    data class Failed(val message: String) : InstallResult
}

/**
 * Intents to open Android's "Install unknown apps" permission screen for this app, most specific
 * first (some TVs only handle the general screen without a `package:` URI).
 */
fun unknownSourcesIntents(packageName: String): List<Intent> = listOf(
    Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:$packageName")),
    Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES),
)

/** Real [TvAppInstaller] backed by Android's [PackageInstaller]. Holds only the application context. */
class AndroidTvAppInstaller(
    context: Context,
    private val ioDispatcher: CoroutineDispatcher = Dispatchers.IO,
) : TvAppInstaller {
    private val appContext = context.applicationContext

    override val downloadFile: File
        get() = File(appContext.cacheDir, "mytvflix-update.apk")

    override fun canInstall(): Boolean = appContext.packageManager.canRequestPackageInstalls()

    override val results: Flow<InstallResult> = UpdateInstallBus.results

    override suspend fun install(apkFile: File) = withContext(ioDispatcher) {
        val packageInstaller = appContext.packageManager.packageInstaller
        var session: PackageInstaller.Session? = null
        try {
            val size = apkFile.length()
            val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
                setAppPackageName(appContext.packageName)
                if (size > 0) setSize(size)
            }
            val sessionId = packageInstaller.createSession(params)
            session = packageInstaller.openSession(sessionId)
            apkFile.inputStream().use { input ->
                session.openWrite("mytvflix-update.apk", 0, if (size > 0) size else -1).use { output ->
                    input.copyTo(output)
                    session.fsync(output)
                }
            }
            // Explicit PendingIntent targeting our non-exported receiver: required for FLAG_MUTABLE on Android 14+.
            val intent = Intent(appContext, UpdateInstallReceiver::class.java)
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
            val receiver = PendingIntent.getBroadcast(appContext, sessionId, intent, flags)
            session.commit(receiver.intentSender)
            session.close()
            session = null
        } catch (e: SecurityException) {
            session?.abandon()
            session?.close()
            UpdateInstallBus.emit(
                InstallResult.Failed("This TV doesn't allow MyTvFlix to install updates yet. Turn on \"Install unknown apps\" in TV Settings."),
            )
        } catch (e: Exception) {
            session?.abandon()
            session?.close()
            UpdateInstallBus.emit(
                InstallResult.Failed("Couldn't start the TV's installer. Check free space on the TV and try again."),
            )
        } finally {
            // Once written to PackageInstaller's staging session (or failed), our copy is no longer needed.
            apkFile.delete()
        }
    }
}

/** Receives [PackageInstaller] session results and forwards them to the active UI via [UpdateInstallBus]. */
class UpdateInstallReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
        val message = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)
        val confirm = IntentCompat.getParcelableExtra(intent, Intent.EXTRA_INTENT, Intent::class.java)
        UpdateInstallBus.emit(installResultFrom(status, message, confirm))
    }
}

/** Translates a [PackageInstaller] broadcast status into an [InstallResult] with a plain-English message. */
internal fun installResultFrom(status: Int, statusMessage: String?, confirmIntent: Intent?): InstallResult = when (status) {
    PackageInstaller.STATUS_PENDING_USER_ACTION ->
        if (confirmIntent != null) InstallResult.NeedsConfirmation(confirmIntent)
        else InstallResult.Failed("The TV couldn't open its install prompt. Try again.")

    PackageInstaller.STATUS_SUCCESS -> InstallResult.Succeeded
    PackageInstaller.STATUS_FAILURE_ABORTED -> InstallResult.Cancelled

    PackageInstaller.STATUS_FAILURE_INCOMPATIBLE, PackageInstaller.STATUS_FAILURE_CONFLICT ->
        InstallResult.Failed(
            "This TV App was built and signed somewhere else, so it can't update itself. " +
                "Uninstall MyTvFlix in TV Settings → Apps, then install it from your computer.",
        )

    PackageInstaller.STATUS_FAILURE_STORAGE ->
        InstallResult.Failed("The TV doesn't have enough free space for the update. Free some space in TV Settings → Apps and try again.")

    PackageInstaller.STATUS_FAILURE_BLOCKED ->
        InstallResult.Failed("The TV blocked installing this update. Check \"Install unknown apps\" for MyTvFlix in TV Settings.")

    PackageInstaller.STATUS_FAILURE_INVALID ->
        InstallResult.Failed("The TV didn't accept the update file. Try again.")

    else -> {
        val detail = statusMessage?.trim()?.takeIf { it.isNotEmpty() }?.let { " ($it)" }.orEmpty()
        InstallResult.Failed("Couldn't install the update$detail. Try again.")
    }
}

internal object UpdateInstallBus {
    private val _results = MutableSharedFlow<InstallResult>(extraBufferCapacity = 8)
    val results: Flow<InstallResult> = _results.asSharedFlow()

    fun emit(result: InstallResult) {
        _results.tryEmit(result)
    }
}
