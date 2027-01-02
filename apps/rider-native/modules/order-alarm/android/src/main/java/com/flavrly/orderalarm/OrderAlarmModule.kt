package com.flavrly.orderalarm

import android.annotation.SuppressLint
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class OrderAlarmModule : Module() {
  private val context: Context get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("OrderAlarm")

    /** After sign-in and after a change of language. */
    Function("setLang") { lang: String ->
      OrderAlarm.setLang(context, lang)
      setShortcuts()
    }
    Function("setSound") { name: String -> OrderAlarm.setSound(context, name) }
    /** Every order that waits for an answer: [{ id, code }]. Gives back the ids that ring. */
    Function("setWaiting") { list: List<Map<String, String>> ->
      OrderAlarm.set(context, list.map { RingingOrder(it.getValue("id"), it.getValue("code")) }).map { it.id }
    }
    Function("silence") { opened: String? -> OrderAlarm.silence(context, opened) }
    Function("clear") { OrderAlarm.clear(context) }
    Function("pool") { OrderAlarm.pool(context) }
    Function("cue") { on: Boolean -> OrderAlarm.cue(context, on) }
    Function("test") { OrderAlarm.test(context) }
    Function("status") { status() }
    Function("openSetting") { name: String -> openSetting(name) }
  }

  private fun setShortcuts() {
    val text = OrderAlarm.local(context)
    fun shortcut(path: String, label: Int, icon: Int) = ShortcutInfoCompat.Builder(context, path.ifEmpty { "home" })
      .setShortLabel(text.getString(label)).setIcon(IconCompat.createWithResource(context, icon)).setIntent(OrderAlarm.appIntent(context, path)).build()
    ShortcutManagerCompat.setDynamicShortcuts(context, listOf(
      shortcut("", R.string.orderalarm_short_home, R.drawable.orderalarm_home),
      shortcut("pool", R.string.orderalarm_short_orders, R.drawable.orderalarm_orders),
      shortcut("earnings", R.string.orderalarm_short_earnings, R.drawable.orderalarm_earnings),
      shortcut("help", R.string.orderalarm_short_help, R.drawable.orderalarm_help),
    ))
  }

  private fun status(): Map<String, Any> {
    val manager = context.getSystemService(NotificationManager::class.java)
    val audio = context.getSystemService(AudioManager::class.java)
    return mapOf(
      "sound" to OrderAlarm.sound(context),
      "notifications" to NotificationManagerCompat.from(context).areNotificationsEnabled(),
      "channel" to (Build.VERSION.SDK_INT < 26 || (manager.getNotificationChannel(OrderAlarm.channel(context))?.importance ?: NotificationManager.IMPORTANCE_HIGH) >= NotificationManager.IMPORTANCE_HIGH),
      "fullScreen" to (Build.VERSION.SDK_INT < 34 || manager.canUseFullScreenIntent()),
      "battery" to context.getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(context.packageName),
      "disturb" to (manager.currentInterruptionFilter > NotificationManager.INTERRUPTION_FILTER_ALL),
      "volume" to (audio.getStreamVolume(AudioManager.STREAM_ALARM).toDouble() / audio.getStreamMaxVolume(AudioManager.STREAM_ALARM)),
    )
  }

  /** The screen of the phone that fixes one check. */
  @SuppressLint("BatteryLife") // not on Google Play, and the rider presses a button that says what it is for
  private fun openSetting(name: String) {
    val app = Uri.parse("package:${context.packageName}")
    val details = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, app)
    val wanted = when {
      name == "channel" && Build.VERSION.SDK_INT >= 26 -> Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
        .putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName).putExtra(Settings.EXTRA_CHANNEL_ID, OrderAlarm.channel(context))
      name == "fullScreen" && Build.VERSION.SDK_INT >= 34 -> Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, app)
      name == "battery" -> Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, app)
      name == "disturb" && Build.VERSION.SDK_INT >= 26 -> Intent(Settings.ACTION_ZEN_MODE_PRIORITY_SETTINGS)
      name == "disturb" || name == "volume" -> Intent(Settings.ACTION_SOUND_SETTINGS)
      else -> details
    }
    val from = appContext.currentActivity ?: throw Exceptions.MissingActivity()
    // Some makers leave a settings screen out.
    try { from.startActivity(wanted) } catch (_: RuntimeException) { from.startActivity(details) }
  }
}
