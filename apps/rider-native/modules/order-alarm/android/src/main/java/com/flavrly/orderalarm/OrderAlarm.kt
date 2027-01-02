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
import android.os.SystemClock
import android.os.VibrationEffect
import android.os.Vibrator
import android.provider.Settings
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.edit
import java.util.Locale

/** An order assigned to this rider that waits for an answer. Nothing about the customer. */
data class RingingOrder(val id: String, val code: String, val orderId: String)

/** What the phone shows and plays for orders. All orders that ring share one notification: two alarms at once would stop each other. */
object OrderAlarm {
  private const val TAG = "order-alarm"
  private const val RING_ID = 7501
  private const val POOL_ID = 7502
  private const val TEST_ID = 7503
  private const val READY_ID = 7504
  private const val TEST_MS = 15_000L
  /** The order has gone to somebody else by then, and a phone without signal never hears that. */
  private const val RING_MS = 180_000L
  private const val POOL_MS = 300_000L
  private const val IMMUTABLE = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
  private const val QUIET = "sound_quiet"
  private val sounded = Sounded()

  /** The open page over the lock screen: called when the ringing orders change. */
  @Volatile var onChanged: (() -> Unit)? = null

  private fun prefs(context: Context): SharedPreferences = context.applicationContext.getSharedPreferences("order_alarm", Context.MODE_PRIVATE)
  fun setLang(context: Context, lang: String) = prefs(context).edit { putString("lang", lang) }

  /** Texts in the language of the app, which can differ from the phone's. */
  fun local(context: Context): Context = context.createConfigurationContext(
    Configuration(context.resources.configuration).apply { setLocale(Locale.forLanguageTag(prefs(context).getString("lang", null) ?: "en")) },
  )

  // ── The rider's choices ───────────────────────────────────────────────────
  /** `sound` is the choice of version 1.4.0, which had one sound for new orders. */
  fun choice(context: Context, event: Event): Choice =
    event.valid(Choice.read(prefs(context).getString("choice_${event.key}", null))
      ?: if (event == Event.NEW) event.standard.copy(sound = prefs(context).getString("sound", null) ?: event.standard.sound) else event.standard)

  /** Null: back to the standard sound. */
  @Synchronized fun choose(context: Context, event: Event, next: Choice?) {
    prefs(context).edit {
      if (next == null && event == Event.NEW) remove("sound")
      if (next == null) remove("choice_${event.key}") else putString("choice_${event.key}", event.valid(next).save())
    }
    val rings = if (event == Event.NEW && alarmRuns(context)) ringing(context) else emptyList()
    setUp(context)
    // Deleting a channel takes its notifications away, and an order may be ringing.
    if (rings.isNotEmpty()) post(context, RING_ID, assigned(context, rings))
  }

  /** The channels of the choices, and no others: of every older one only the sound would differ. */
  fun setUp(context: Context) {
    OwnSounds.tidy(context, Event.entries.map { choice(context, it) })
    if (Build.VERSION.SDK_INT < 26) return
    val now = Event.entries.map { channel(context, it) }
    val manager = context.getSystemService(NotificationManager::class.java)
    manager.notificationChannels.map { it.id }
      .filter { (it.startsWith("sound_") || it.startsWith("orders") || it == "messages") && it !in now && it != QUIET }
      .forEach { manager.deleteNotificationChannel(it) }
  }

  /** What plays now: the choice, or our standard sound when the rider's own file is gone or damaged. */
  private fun playable(context: Context, event: Event) = choice(context, event).let {
    if (it.own != null && OwnSounds.file(context, it) == null) it.copy(sound = event.standard.sound) else it
  }

  /** By name: a channel keeps this address for ever, and the numbers of resources change with every build. */
  private fun tone(context: Context, c: Choice): Uri? = when {
    c.sound == Event.SILENT -> null
    c.own != null -> OwnSounds.file(context, c)?.let { OwnSounds.uri(context, it) }
    else -> Uri.parse("android.resource://${context.packageName}/raw/order_${c.sound}${if (c.level == MAX_LEVEL) "" else "_${c.level}"}")
  }
  private fun loud(event: Event): AudioAttributes = AudioAttributes.Builder()
    .setUsage(if (event.alarm) AudioAttributes.USAGE_ALARM else AudioAttributes.USAGE_NOTIFICATION).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()

  /** The channel of an event, made when it is not there. Its sound and loudness work without the app, as Android plays them. */
  fun channel(context: Context, event: Event): String {
    val c = playable(context, event)
    val id = event.channel(c)
    val sound = tone(context, c) // also lets Android read the rider's own file again after a restart of the phone
    if (Build.VERSION.SDK_INT < 26) return id
    val name = when (event) {
      Event.NEW -> R.string.orderalarm_channel_new
      Event.CHANGED -> R.string.orderalarm_channel_changed
      Event.CANCELLED -> R.string.orderalarm_channel_cancelled
      Event.MESSAGES -> R.string.orderalarm_channel_messages
    }
    context.getSystemService(NotificationManager::class.java).createNotificationChannel(
      NotificationChannel(id, local(context).getString(name), NotificationManager.IMPORTANCE_HIGH).apply {
        lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        setSound(sound, loud(event))
        val pattern = event.pattern(c.vibration)
        enableVibration(pattern != null)
        if (pattern != null) vibrationPattern = pattern
      },
    )
    return id
  }

  private fun quietChannel(context: Context): String {
    if (Build.VERSION.SDK_INT >= 26) context.getSystemService(NotificationManager::class.java).createNotificationChannel(
      NotificationChannel(QUIET, local(context).getString(R.string.orderalarm_channel_quiet), NotificationManager.IMPORTANCE_LOW).apply {
        lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        setSound(null, null)
      },
    )
    return QUIET
  }

  // ── Pushes of the server ──────────────────────────────────────────────────
  /**
   * The channel for an arriving push. Android plays one notification sound at a time: a message must not end the
   * alarm of an order that rings, and an order that already sounded does not sound again.
   */
  fun pushChannel(context: Context, kind: String?, event: String?, orderId: String?): String {
    val what = Event.ofPush(kind, event)
    val lost = what == Event.CANCELLED || event == "reassigned"
    if (alarmRuns(context) && !(lost && ringing(context).all { it.orderId == orderId })) return quietChannel(context)
    if (kind == "order:new" && orderId != null && !sounded.first(orderId, SystemClock.elapsedRealtime())) return quietChannel(context)
    return channel(context, what)
  }

  private fun alarmRuns(context: Context) =
    context.getSystemService(NotificationManager::class.java).activeNotifications.any { it.tag == TAG && it.id == RING_ID }

  // ── Orders that wait for an answer ────────────────────────────────────────
  private fun read(context: Context, key: String) = (prefs(context).getString(key, null) ?: "").split("\n").filter { it.isNotEmpty() }
  fun ringing(context: Context) = read(context, "ringing").map { it.split("\t").let { o -> RingingOrder(o[0], o.getOrElse(1) { "" }, o.getOrElse(2) { "" }) } }

  /** `waiting`: everything that waits now. What the rider silenced or opened stays quiet. Gives back what rings. */
  @Synchronized fun set(context: Context, waiting: List<RingingOrder>): List<RingingOrder> {
    val quiet = read(context, "quiet").filter { id -> waiting.any { it.id == id } }
    prefs(context).edit { putString("quiet", quiet.joinToString("\n")) }
    return ring(context, waiting.filter { it.id !in quiet })
  }

  private fun ring(context: Context, next: List<RingingOrder>): List<RingingOrder> {
    if (next == ringing(context)) return next
    prefs(context).edit { putString("ringing", next.joinToString("\n") { "${it.id}\t${it.code}\t${it.orderId}" }) }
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
    NotificationManagerCompat.from(context).apply { cancel(TAG, POOL_ID); cancel(TAG, READY_ID) }
  }

  // ── Notifications ─────────────────────────────────────────────────────────
  private fun builder(context: Context, title: String, body: String, event: Event = Event.NEW): NotificationCompat.Builder {
    val c = playable(context, event)
    return NotificationCompat.Builder(context, channel(context, event))
      .setSmallIcon(R.drawable.orderalarm_bell).setColor(Color.rgb(209, 26, 60)).setContentTitle(title).setContentText(body)
      .setStyle(NotificationCompat.BigTextStyle().bigText(body)).setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setPriority(NotificationCompat.PRIORITY_MAX).setCategory(if (event.alarm) NotificationCompat.CATEGORY_ALARM else NotificationCompat.CATEGORY_STATUS).setAutoCancel(true)
      .setSound(tone(context, c), if (event.alarm) AudioManager.STREAM_ALARM else AudioManager.STREAM_NOTIFICATION).setVibrate(event.pattern(c.vibration)) // Android 7, which has no channels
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

  /** Rings once: many riders hear about the same order. Without a sound when the push already made it. */
  fun pool(context: Context, orderIds: List<String>) {
    val text = local(context)
    val first = orderIds.map { sounded.first(it, SystemClock.elapsedRealtime()) }.any { it }
    post(context, POOL_ID, builder(context, text.getString(R.string.orderalarm_pool), text.getString(R.string.orderalarm_pool_body))
      .setContentIntent(open(context, "pool")).setTimeoutAfter(POOL_MS).setSilent(!first).build())
  }

  /** The kitchen finished an order that this rider accepted. */
  fun foodReady(context: Context, assignmentId: String, code: String) {
    val text = local(context)
    post(context, READY_ID, builder(context, text.getString(R.string.orderalarm_ready, code), text.getString(R.string.orderalarm_ready_body), Event.CHANGED)
      .setContentIntent(open(context, "delivery/${Uri.encode(assignmentId)}")).setTimeoutAfter(POOL_MS).setSilent(alarmRuns(context)).build())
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

  // ── Inside the open app: pop-ups, and Play on the sounds screen ───────────
  private var playing: Ringtone? = null
  @Synchronized fun play(context: Context, event: Event) {
    stop(context)
    val c = playable(context, event)
    fun start(uri: Uri?) = uri?.let { RingtoneManager.getRingtone(context, it) }?.apply { audioAttributes = loud(event); play() }
    playing = start(tone(context, c))
    if (c.own != null && playing?.isPlaying != true) playing = start(tone(context, c.copy(sound = event.standard.sound)))
    val pattern = event.pattern(c.vibration) ?: return
    val vibrator = vibrator(context)
    if (Build.VERSION.SDK_INT >= 26) vibrator.vibrate(VibrationEffect.createWaveform(pattern, -1), loud(event))
    else @Suppress("DEPRECATION") vibrator.vibrate(pattern, -1)
  }
  @Synchronized fun stop(context: Context) {
    playing?.stop()
    playing = null
    vibrator(context).cancel()
  }
  fun plays() = playing?.isPlaying == true
  private fun vibrator(context: Context) = @Suppress("DEPRECATION") (context.getSystemService(Context.VIBRATOR_SERVICE) as Vibrator)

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
