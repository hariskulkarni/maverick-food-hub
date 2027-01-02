package com.flavrly.orderwatch

import android.annotation.SuppressLint
import android.app.NotificationManager
import android.app.StatusBarManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.drawable.Icon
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

class OrderWatchModule : Module() {
  private val context: Context get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("OrderWatch")
    /** A notification or shortcut was tapped while the app was open: { path }, a path of the website. */
    Events("onOpen")

    Function("configure") { base: String, userAgent: String, lang: String, sound: String, off: List<String>, device: String ->
      WatchStore(context).let {
        it.base = base
        it.userAgent = userAgent
        it.lang = lang
        it.sound = if (sound in WatchAlerts.SOUNDS) sound else "alarm"
        it.off = off.toSet()
        it.device = device
      }
      WatchAlerts.createChannels(context)
      OrderWatchService.running?.askNow()
      Unit
    }

    /** False when Android does not allow it now. */
    Function("start") { user: String ->
      val store = WatchStore(context)
      if (store.user != user) store.forget()
      store.user = user
      store.problem = ""
      store.wanted = true
      OrderWatchService.start(context)
    }
    Function("stop") { OrderWatchService.stop(context) }
    /** Sign-out, or another account: stop and forget. */
    Function("forget") {
      OrderWatchService.stop(context)
      WatchStore(context).forget()
    }
    /** The order is open or accepted in the app. */
    Function("handled") { key: String -> WatchAlerts.silence(context, key) }
    Function("checkNow") { OrderWatchService.running?.askNow(); Unit }
    Function("test") { WatchAlerts.test(context) }
    Function("status") { status() }

    /** What the tap that started the app asked for, once. */
    Function("takeOpened") { appContext.currentActivity?.intent?.let { takePath(it) } }
    OnNewIntent { intent -> takePath(intent)?.let { sendEvent("onOpen", mapOf("path" to it)) } }

    Function("setShortcuts") { list: List<Map<String, String>> ->
      ShortcutManagerCompat.setDynamicShortcuts(context, list.map {
        val path = it.getValue("path")
        val label = it.getValue("label")
        ShortcutInfoCompat.Builder(context, it.getValue("icon")).setShortLabel(label).setLongLabel(label)
          .setIcon(IconCompat.createWithResource(context, ICONS[it["icon"]] ?: R.drawable.orderwatch_orders))
          .setIntent(WatchAlerts.appIntent(context, path)).build()
      })
      Unit
    }

    Function("openSetting") { name: String -> openSetting(name) }
    /** Android 13 and later can offer the tile; before that the person adds it by hand. */
    Function("offerTile") {
      if (Build.VERSION.SDK_INT >= 33) {
        context.getSystemService(StatusBarManager::class.java).requestAddTileService(
          ComponentName(context, OrderTileService::class.java), WatchAlerts.local(context).getString(R.string.orderwatch_tile),
          Icon.createWithResource(context, R.drawable.orderwatch_bell), context.mainExecutor,
        ) {}
      }
    }
  }

  private fun takePath(intent: Intent): String? {
    val path = intent.getStringExtra(WatchAlerts.EXTRA_PATH)?.takeIf { it.startsWith("/") } ?: return null
    if (intent.getStringExtra(WatchAlerts.EXTRA_SILENCE) == WatchStore(context).tapKey) WatchAlerts.silence(context)
    intent.removeExtra(WatchAlerts.EXTRA_PATH)
    return path
  }

  private fun status(): Map<String, Any> {
    val store = WatchStore(context)
    val manager = context.getSystemService(NotificationManager::class.java)
    val audio = context.getSystemService(AudioManager::class.java)
    return mapOf(
      "wanted" to store.wanted,
      "running" to (OrderWatchService.running != null),
      "user" to store.user,
      "problem" to store.problem,
      "lastOk" to store.lastOk.toDouble(),
      "notifications" to NotificationManagerCompat.from(context).areNotificationsEnabled(),
      "channel" to (Build.VERSION.SDK_INT < 26 || (manager.getNotificationChannel(WatchAlerts.ordersChannel(context))?.importance ?: NotificationManager.IMPORTANCE_HIGH) >= NotificationManager.IMPORTANCE_HIGH),
      "fullScreen" to (Build.VERSION.SDK_INT < 34 || manager.canUseFullScreenIntent()),
      "battery" to context.getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(context.packageName),
      "silentMode" to (manager.currentInterruptionFilter == NotificationManager.INTERRUPTION_FILTER_NONE),
      "disturb" to (manager.currentInterruptionFilter > NotificationManager.INTERRUPTION_FILTER_ALL),
      "volume" to (audio.getStreamVolume(AudioManager.STREAM_ALARM).toDouble() / audio.getStreamMaxVolume(AudioManager.STREAM_ALARM)),
      "canOfferTile" to (Build.VERSION.SDK_INT >= 33),
    )
  }

  /** The screen of the phone that fixes one check. */
  @SuppressLint("BatteryLife") // not on Google Play, and the person presses a button that says what it is for
  private fun openSetting(name: String) {
    val app = Uri.parse("package:${context.packageName}")
    val details = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, app)
    val wanted = when {
      name == "notifications" && Build.VERSION.SDK_INT >= 26 -> Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
      name == "channel" && Build.VERSION.SDK_INT >= 26 -> Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
        .putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName).putExtra(Settings.EXTRA_CHANNEL_ID, WatchAlerts.ordersChannel(context))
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

  private companion object {
    val ICONS = mapOf("orders" to R.drawable.orderwatch_orders, "add" to R.drawable.orderwatch_add, "approve" to R.drawable.orderwatch_approve, "map" to R.drawable.orderwatch_map)
  }
}
