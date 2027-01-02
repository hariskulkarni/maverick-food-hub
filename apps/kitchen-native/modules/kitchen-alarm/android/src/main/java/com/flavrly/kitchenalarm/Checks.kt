package com.flavrly.kitchenalarm

import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlarmManager
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import android.speech.tts.TextToSpeech
import androidx.core.app.NotificationManagerCompat

/** Everything on the tablet that could make an order unheard. The names are those of index.ts. */
object Checks {
  fun problems(context: Context, store: AlarmStore, ringer: Ringer, offline: Boolean, signedOut: Boolean): List<String> {
    val notifications = context.getSystemService(NotificationManager::class.java)
    val settings = store.settings
    return buildList {
      fun check(name: String, bad: Boolean) { if (bad) add(name) }
      check("signedOut", signedOut)
      check("offline", offline)
      check("stopped", store.wanted && AlarmService.running == null)
      check("newOrderOff", !settings.of(Kind.NEW_ORDER).on)
      check("notifications", !NotificationManagerCompat.from(context).areNotificationsEnabled())
      check("channel", Build.VERSION.SDK_INT >= 26 && notifications.getNotificationChannel(Notices.RING)?.let { it.importance < NotificationManager.IMPORTANCE_HIGH } == true)
      check("fullScreen", Build.VERSION.SDK_INT >= 34 && !notifications.canUseFullScreenIntent())
      check("disturb", alarmsBlocked(notifications))
      check("volume", ringer.volumeRefused || (!context.getSystemService(AudioManager::class.java).isVolumeFixed && ringer.ownLevel() < 0.5f))
      check("speaker", !ringer.hasOutput())
      check("battery", !isFreeOfBatteryLimits(context))
      check("exactAlarm", Build.VERSION.SDK_INT >= 31 && !context.getSystemService(AlarmManager::class.java).canScheduleExactAlarms())
      check("soundFailed", ringer.soundFailed)
      check("speech", (settings.speakOrders || settings.speakWaiting) && ringer.canSpeak == false)
    }
  }

  private fun alarmsBlocked(n: NotificationManager): Boolean = when (n.currentInterruptionFilter) {
    NotificationManager.INTERRUPTION_FILTER_NONE -> true
    NotificationManager.INTERRUPTION_FILTER_PRIORITY -> Build.VERSION.SDK_INT >= 30 &&
      try { n.consolidatedNotificationPolicy.priorityCategories and NotificationManager.Policy.PRIORITY_CATEGORY_ALARMS == 0 } catch (_: RuntimeException) { false }
    else -> false
  }

  fun isFreeOfBatteryLimits(context: Context) = context.getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(context.packageName)

  @SuppressLint("BatteryLife") // not on Google Play, and an alarm is what this exemption is for
  fun batteryIntent(context: Context) = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, app(context))
  private fun app(context: Context) = Uri.parse("package:${context.packageName}")

  fun fix(activity: Activity, problem: String) {
    val details = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, app(activity))
    when (problem) {
      "stopped" -> { AlarmService.start(activity); return }
      "soundFailed" -> { Engine.test(Kind.NEW_ORDER, 0); return }
      "newOrderOff" -> {
        val store = AlarmStore(activity)
        store.own = store.settings.change(mapOf("events" to mapOf("newOrder" to mapOf("on" to true))))
        Engine.settingsChanged()
        return
      }
      "volume" -> {
        val audio = activity.getSystemService(AudioManager::class.java)
        try { audio.setStreamVolume(AudioManager.STREAM_ALARM, audio.getStreamMaxVolume(AudioManager.STREAM_ALARM), AudioManager.FLAG_SHOW_UI); return } catch (_: RuntimeException) {}
      }
    }
    val page = when {
      problem == "offline" -> Intent(Settings.ACTION_WIFI_SETTINGS)
      problem == "notifications" && Build.VERSION.SDK_INT >= 26 -> Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, activity.packageName)
      problem == "channel" && Build.VERSION.SDK_INT >= 26 -> Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
        .putExtra(Settings.EXTRA_APP_PACKAGE, activity.packageName).putExtra(Settings.EXTRA_CHANNEL_ID, Notices.RING)
      problem == "fullScreen" && Build.VERSION.SDK_INT >= 34 -> Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, app(activity))
      problem == "battery" -> batteryIntent(activity)
      problem == "exactAlarm" && Build.VERSION.SDK_INT >= 31 -> Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, app(activity))
      problem == "disturb" && Build.VERSION.SDK_INT >= 26 -> Intent(Settings.ACTION_ZEN_MODE_PRIORITY_SETTINGS)
      problem == "disturb" || problem == "volume" -> Intent(Settings.ACTION_SOUND_SETTINGS)
      problem == "speaker" -> Intent(Settings.ACTION_BLUETOOTH_SETTINGS)
      problem == "speech" -> Intent(TextToSpeech.Engine.ACTION_INSTALL_TTS_DATA)
      else -> details
    }
    // Some makers leave a settings page out.
    try { activity.startActivity(page) } catch (_: RuntimeException) { activity.startActivity(details) }
  }
}
