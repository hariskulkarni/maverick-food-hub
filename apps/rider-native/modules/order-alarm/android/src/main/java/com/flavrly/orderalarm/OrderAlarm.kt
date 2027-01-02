package com.flavrly.orderalarm

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.content.res.Configuration
import android.graphics.Color
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.Ringtone
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.edit
import java.util.Locale

/** An order assigned to this rider that waits for an answer. Nothing about the customer. */
data class RingingOrder(val id: String, val code: String)

/** What the phone shows and plays for orders. All orders that ring share one notification: two alarms at once would stop each other. */
object OrderAlarm {
  private const val TAG = "order-alarm"
  private const val RING_ID = 7501
  private const val POOL_ID = 7502
  private const val TEST_ID = 7503
  private const val TEST_MS = 15_000L
  /** The order has gone to somebody else by then, and a phone without signal never hears that. */
  private const val RING_MS = 180_000L
  private const val POOL_MS = 300_000L
  private val BUZZ = longArrayOf(0, 800, 300, 800, 300, 1200, 600)
  private const val IMMUTABLE = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
  val SOUNDS = listOf("alarm", "bell", "siren")

  /** The open page over the lock screen: called when the ringing orders change. */
  @Volatile var onChanged: (() -> Unit)? = null

  private fun prefs(context: Context): SharedPreferences = context.applicationContext.getSharedPreferences("order_alarm", Context.MODE_PRIVATE)
  fun sound(context: Context) = prefs(context).getString("sound", null) ?: SOUNDS[0]
  fun setSound(context: Context, name: String) { if (name in SOUNDS) prefs(context).edit { putString("sound", name) } }
  fun setLang(context: Context, lang: String) = prefs(context).edit { putString("lang", lang) }

  /** Texts in the language of the app, which can differ from the phone's. */
  fun local(context: Context): Context = context.createConfigurationContext(
    Configuration(context.resources.configuration).apply { setLocale(Locale.forLanguageTag(prefs(context).getString("lang", null) ?: "en")) },
  )

  /** By name: a channel keeps this address for ever, and the numbers of resources change with every build. */
  private fun tone(context: Context): Uri = Uri.parse("android.resource://${context.packageName}/raw/order_${sound(context)}")
  private val loud: AudioAttributes get() = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()
  /** One channel for each sound: Android never changes the sound of a channel that exists. */
  fun channel(context: Context) = "orders_${sound(context)}"

  private fun createChannel(context: Context) {
    if (Build.VERSION.SDK_INT < 26) return
    val name = when (sound(context)) {
      "bell" -> R.string.orderalarm_sound_bell
      "siren" -> R.string.orderalarm_sound_siren
      else -> R.string.orderalarm_sound_alarm
    }
    context.getSystemService(NotificationManager::class.java).createNotificationChannel(
      NotificationChannel(channel(context), local(context).getString(name), NotificationManager.IMPORTANCE_HIGH).apply {
        lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        setSound(tone(context), loud)
        enableVibration(true)
        vibrationPattern = BUZZ
      },
    )
  }

  // ── Orders that wait for an answer ────────────────────────────────────────
  private fun read(context: Context, key: String) = (prefs(context).getString(key, null) ?: "").split("\n").filter { it.isNotEmpty() }
  fun ringing(context: Context) = read(context, "ringing").map { RingingOrder(it.substringBefore("\t"), it.substringAfter("\t")) }

  /** `waiting`: everything that waits now. What the rider silenced or opened stays quiet. Gives back what rings. */
  @Synchronized fun set(context: Context, waiting: List<RingingOrder>): List<RingingOrder> {
    val quiet = read(context, "quiet").filter { id -> waiting.any { it.id == id } }
    prefs(context).edit { putString("quiet", quiet.joinToString("\n")) }
    return ring(context, waiting.filter { it.id !in quiet })
  }

  private fun ring(context: Context, next: List<RingingOrder>): List<RingingOrder> {
    if (next == ringing(context)) return next
    prefs(context).edit { putString("ringing", next.joinToString("\n") { "${it.id}\t${it.code}" }) }
    if (next.isEmpty()) NotificationManagerCompat.from(context).cancel(TAG, RING_ID) else post(context, RING_ID, assigned(context, next))
    onChanged?.invoke()
    return next
  }

  /** The rider is looking: nothing that rings now makes a sound again. `opened`: also not this order, when it has not rung yet. */
  @Synchronized fun silence(context: Context, opened: String? = null) {
    val quiet = (read(context, "quiet") + ringing(context).map { it.id } + listOfNotNull(opened)).distinct()
    prefs(context).edit { putString("quiet", quiet.joinToString("\n")) }
    ring(context, emptyList())
  }

  /** Off duty or signed out: nothing rings or stays. */
  @Synchronized fun clear(context: Context) {
    ring(context, emptyList())
    prefs(context).edit { remove("quiet") }
    NotificationManagerCompat.from(context).cancel(TAG, POOL_ID)
  }

  // ── Notifications ─────────────────────────────────────────────────────────
  private fun builder(context: Context, title: String, body: String): NotificationCompat.Builder {
    createChannel(context)
    return NotificationCompat.Builder(context, channel(context))
      .setSmallIcon(R.drawable.orderalarm_bell).setColor(Color.rgb(209, 26, 60)).setContentTitle(title).setContentText(body)
      .setStyle(NotificationCompat.BigTextStyle().bigText(body)).setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setPriority(NotificationCompat.PRIORITY_MAX).setCategory(NotificationCompat.CATEGORY_ALARM).setAutoCancel(true)
      .setSound(tone(context), AudioManager.STREAM_ALARM).setVibrate(BUZZ) // Android 7, which has no channels
  }

  /** The sound repeats until somebody reacts. */
  private fun NotificationCompat.Builder.repeating(ms: Long) = setTimeoutAfter(ms).build().apply { flags = flags or Notification.FLAG_INSISTENT }

  private fun assigned(context: Context, list: List<RingingOrder>): Notification {
    val text = local(context)
    val title = if (list.size == 1) text.getString(R.string.orderalarm_assigned_code, list[0].code)
      else text.resources.getQuantityString(R.plurals.orderalarm_assigned_many, list.size, list.size)
    val page = PendingIntent.getActivity(context, 1, Intent(context, OrderAlarmActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), IMMUTABLE)
    val silence = PendingIntent.getBroadcast(context, 0, Intent(context, SilenceReceiver::class.java), IMMUTABLE)
    return builder(context, title, text.getString(R.string.orderalarm_assigned_body))
      .setContentIntent(open(context, path(list)))
      .setDeleteIntent(silence)
      // An action leaves the notification ringing; the page of one order silences it, Home with several does not.
      .apply { if (list.size == 1) addAction(0, text.getString(R.string.orderalarm_open), open(context, path(list))) }
      .addAction(0, text.getString(R.string.orderalarm_silence), silence)
      .setFullScreenIntent(page, true)
      .repeating(RING_MS)
  }

  /** Rings once: many riders hear about the same order. */
  fun pool(context: Context) {
    val text = local(context)
    post(context, POOL_ID, builder(context, text.getString(R.string.orderalarm_pool), text.getString(R.string.orderalarm_pool_body))
      .setContentIntent(open(context, "pool")).setTimeoutAfter(POOL_MS).build())
  }

  fun test(context: Context) {
    val text = local(context)
    post(context, TEST_ID, builder(context, text.getString(R.string.orderalarm_test_title), text.getString(R.string.orderalarm_test_body))
      .setContentIntent(open(context, "phone-check")).repeating(TEST_MS))
  }

  private fun post(context: Context, id: Int, notification: Notification) {
    val manager = NotificationManagerCompat.from(context)
    // Android shows an alarm again only after a cancel; without the permission it drops it, which the phone check shows.
    manager.cancel(TAG, id)
    try { if (manager.areNotificationsEnabled()) manager.notify(TAG, id, notification) } catch (_: SecurityException) {}
  }

  // ── The sound of the pop-up inside the open app ───────────────────────────
  private var cue: Ringtone? = null
  @Synchronized fun cue(context: Context, on: Boolean) {
    cue?.stop()
    cue = if (on) RingtoneManager.getRingtone(context, tone(context))?.apply { audioAttributes = loud; play() } else null
  }

  // ── Opening the app ───────────────────────────────────────────────────────
  fun path(list: List<RingingOrder>) = list.singleOrNull()?.let { "delivery/${Uri.encode(it.id)}" } ?: ""

  /** The app's own link, only ever to this app. */
  fun appIntent(context: Context, path: String): Intent =
    (context.packageManager.getLaunchIntentForPackage(context.packageName) ?: Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}")))
      .apply { if (action == Intent.ACTION_MAIN) setAction(Intent.ACTION_VIEW).setData(Uri.parse("flavrlyrider:///$path")) }
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)

  private fun open(context: Context, path: String): PendingIntent = PendingIntent.getActivity(context, 0, appIntent(context, path), IMMUTABLE)
}

/** "Silence", or the notification was swiped away. */
class SilenceReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) = OrderAlarm.silence(context)
}
