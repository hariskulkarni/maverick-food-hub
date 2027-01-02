package com.flavrly.orderwatch

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Color
import android.media.AudioAttributes
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.text.format.DateFormat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import java.text.NumberFormat
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/**
 * Everything the phone shows and plays. Channel ids are also used by the server (push/staff-devices.ts).
 * All orders that wait share one ringing notification: two alarms at once would stop each other.
 */
object WatchAlerts {
  const val WATCH_ID = 7401
  private const val ORDERS = "order-watch"
  private const val ORDERS_ID = 7402
  private const val TEST_ID = 7403
  private const val STATE_ID = 7404
  private const val OFFLINE_ID = 7405
  private const val TEST_MS = 15_000L
  const val EXTRA_PATH = "flavrlyPath"
  const val EXTRA_SILENCE = "flavrlySilence"
  private val BUZZ = longArrayOf(0, 800, 300, 800, 300, 1200, 600)
  val SOUNDS = setOf("alarm", "bell", "siren")

  /** The open "New order" screen: called when the ringing orders change. */
  @Volatile var onRingingChanged: (() -> Unit)? = null

  /** Texts in the language of the app, which can differ from the phone's. */
  fun local(context: Context): Context = context.createConfigurationContext(
    Configuration(context.resources.configuration).apply { setLocale(Locale.forLanguageTag(WatchStore(context).lang)) },
  )

  /** By name: a channel keeps this address for ever, and the numbers of resources change with every build. */
  private fun sound(context: Context, name: String): Uri = Uri.parse("android.resource://${context.packageName}/raw/order_$name")
  fun ordersChannel(context: Context) = "orders_${WatchStore(context).sound}"

  fun createChannels(context: Context) {
    if (Build.VERSION.SDK_INT < 26) return
    val text = local(context)
    val alarm = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()
    fun channel(id: String, name: Int, importance: Int, tone: Uri? = null) = NotificationChannel(id, text.getString(name), importance).apply {
      lockscreenVisibility = Notification.VISIBILITY_PUBLIC
      if (tone != null) {
        setSound(tone, alarm)
        enableVibration(true)
        vibrationPattern = BUZZ
      }
    }
    context.getSystemService(NotificationManager::class.java).createNotificationChannels(
      listOf(
        channel("orders_alarm", R.string.orderwatch_sound_alarm, NotificationManager.IMPORTANCE_HIGH, sound(context, "alarm")),
        channel("orders_bell", R.string.orderwatch_sound_bell, NotificationManager.IMPORTANCE_HIGH, sound(context, "bell")),
        channel("orders_siren", R.string.orderwatch_sound_siren, NotificationManager.IMPORTANCE_HIGH, sound(context, "siren")),
        channel("late", R.string.orderwatch_channel_late, NotificationManager.IMPORTANCE_HIGH, sound(context, "bell")),
        channel("sos", R.string.orderwatch_channel_sos, NotificationManager.IMPORTANCE_HIGH, sound(context, "siren")),
        channel("bookings", R.string.orderwatch_channel_bookings, NotificationManager.IMPORTANCE_HIGH),
        channel("approvals", R.string.orderwatch_channel_approvals, NotificationManager.IMPORTANCE_DEFAULT),
        channel("other", R.string.orderwatch_channel_other, NotificationManager.IMPORTANCE_HIGH),
        channel("watch", R.string.orderwatch_channel_watch, NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false) },
      ),
    )
  }

  // ── What the server answered ──────────────────────────────────────────────
  @Synchronized fun apply(context: Context, feed: List<WatchAlert>, now: Long) {
    val store = WatchStore(context)
    val before = store.seen
    val off = store.off
    val due = WatchLogic.due(feed, before, off, now)
    val seen = WatchLogic.remember(feed, before, due, now)
    store.seen = seen

    val manager = NotificationManagerCompat.from(context)
    // Accepted or handled somewhere else: its notification goes too, also one that came as a push.
    (before.keys - seen.keys).filterNot { it.startsWith("booking-") }.forEach { manager.cancel(it, 0) }

    val waiting = feed.map { it.key }.toSet()
    setRinging(context, store.ringing.filter { it.key in waiting && "order" !in off } + due.filter { it.kind == "order" })
    due.filter { it.kind == "late" || it.kind == "sos" || it.kind == "booking" || it.kind == "session" }.forEach { post(context, it.key, 0, single(context, it)) }

    val approvals = feed.filter { it.kind == "approval" }
    if (approvals.isEmpty()) manager.cancel("approvals", 0)
    else due.firstOrNull { it.kind == "approval" }?.let { post(context, "approvals", 0, single(context, it, approvals.size)) }
  }

  private fun setRinging(context: Context, next: List<WatchAlert>) {
    val store = WatchStore(context)
    if (next.map { it.key } == store.ringing.map { it.key }) return
    store.ringing = next
    val manager = NotificationManagerCompat.from(context)
    next.forEach { manager.cancel(it.key, 0) }
    if (next.isEmpty()) manager.cancel(ORDERS, ORDERS_ID) else post(context, ORDERS, ORDERS_ID, orders(context, next))
    onRingingChanged?.invoke()
  }

  /** Somebody is looking: no more sound for what rings now. Null: all orders. */
  @Synchronized fun silence(context: Context, key: String? = null) {
    if (key != null) NotificationManagerCompat.from(context).cancel(key, 0)
    setRinging(context, if (key == null) emptyList() else WatchStore(context).ringing.filter { it.key != key })
  }

  /** At the end of the watch. */
  @Synchronized fun clear(context: Context) {
    setRinging(context, emptyList())
    val manager = NotificationManagerCompat.from(context)
    WatchStore(context).seen.keys.forEach { manager.cancel(it, 0) }
    manager.cancel("approvals", 0)
    manager.cancel(TEST_ID)
    manager.cancel(OFFLINE_ID)
  }

  // ── Notifications ─────────────────────────────────────────────────────────
  private fun builder(context: Context, channel: String, title: String, body: String) = NotificationCompat.Builder(context, channel)
    .setSmallIcon(R.drawable.orderwatch_bell).setColor(Color.rgb(209, 26, 60)).setContentTitle(title).setContentText(body)
    .setStyle(NotificationCompat.BigTextStyle().bigText(body)).setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
    .setAutoCancel(true).setShowWhen(true)

  /** Alarm sound that repeats until somebody reacts. */
  private fun NotificationCompat.Builder.alarm(context: Context, tone: String) = setPriority(NotificationCompat.PRIORITY_MAX)
    .setCategory(NotificationCompat.CATEGORY_ALARM)
    .setSound(sound(context, tone), android.media.AudioManager.STREAM_ALARM).setVibrate(BUZZ) // Android 7, which has no channels
    .build().apply { flags = flags or Notification.FLAG_INSISTENT }

  private fun orders(context: Context, list: List<WatchAlert>): Notification {
    val text = local(context)
    val first = list.last()
    val title = if (list.size == 1) text.getString(R.string.orderwatch_new_order_code, first.code)
      else text.resources.getQuantityString(R.plurals.orderwatch_new_orders, list.size, list.size)
    val body = if (list.size == 1) listOfNotNull(summary(text, first), first.branch).joinToString(" · ")
      else list.joinToString("\n") { "${it.code} · ${summary(text, it)}" }
    val screen = PendingIntent.getActivity(context, 1, Intent(context, NewOrderActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), IMMUTABLE)
    return builder(context, ordersChannel(context), title, body)
      .setNumber(list.size)
      .setContentIntent(openApp(context, orderPath(list), true))
      .setDeleteIntent(receiver(context, WatchReceiver.SILENCE))
      .addAction(0, text.getString(R.string.orderwatch_open), openApp(context, orderPath(list), true))
      .addAction(0, text.getString(R.string.orderwatch_silence), receiver(context, WatchReceiver.SILENCE))
      .setFullScreenIntent(screen, true)
      .alarm(context, WatchStore(context).sound)
  }

  fun orderPath(list: List<WatchAlert>) = list.singleOrNull()?.path ?: "/admin/orders"

  /** "₹450 · 3 items" */
  fun summary(text: Context, a: WatchAlert) = listOfNotNull(
    a.amount?.let { "₹" + NumberFormat.getInstance(Locale.forLanguageTag("en-IN")).apply { minimumFractionDigits = if (it % 1.0 == 0.0) 0 else 2; maximumFractionDigits = 2 }.format(it) },
    a.items?.let { text.resources.getQuantityString(R.plurals.orderwatch_items, it, it) },
  ).joinToString(" · ")

  private fun single(context: Context, a: WatchAlert, count: Int = 1): Notification {
    val text = local(context)
    fun make(channel: String, title: String, body: String) = builder(context, channel, title, body).setContentIntent(openApp(context, a.path)).setNumber(count)
    return when (a.kind) {
      "sos" -> make("sos", text.getString(R.string.orderwatch_sos_title), text.getString(R.string.orderwatch_sos_body))
        .addAction(0, text.getString(R.string.orderwatch_silence), receiver(context, WatchReceiver.SILENCE, a.key))
        .alarm(context, "siren")
      "late" -> make("late", text.getString(R.string.orderwatch_late_code, a.code), listOfNotNull(a.branch, text.getString(R.string.orderwatch_late_body)).joinToString(": "))
        .setCategory(NotificationCompat.CATEGORY_REMINDER).setPriority(NotificationCompat.PRIORITY_HIGH).build()
      "booking" -> make("bookings", text.getString(R.string.orderwatch_booking_code, a.code),
        listOfNotNull(a.people?.let { text.resources.getQuantityString(R.plurals.orderwatch_people, it, it) }, a.at?.let { indiaTime(it) }, a.branch).joinToString(" · "))
        .setCategory(NotificationCompat.CATEGORY_EVENT).setPriority(NotificationCompat.PRIORITY_HIGH).build()
      "session" -> make("other", text.getString(R.string.orderwatch_ending_title), text.getString(R.string.orderwatch_ending_body, a.at?.let { indiaTime(it) } ?: ""))
        .setPriority(NotificationCompat.PRIORITY_HIGH).build()
      else -> make("approvals", text.getString(R.string.orderwatch_approval_title), text.getString(R.string.orderwatch_approval_body)).build()
    }
  }

  private fun indiaTime(iso: String): String? = runCatching {
    val at = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }.parse(iso)!!
    SimpleDateFormat("d MMM, h:mm a", Locale.ENGLISH).apply { timeZone = TimeZone.getTimeZone("Asia/Kolkata") }.format(at)
  }.getOrNull()

  /** The permanent quiet one. `waiting`: orders nobody accepted yet. */
  fun watch(context: Context, offline: Boolean, waiting: Int): Notification {
    val text = local(context)
    val last = WatchStore(context).lastOk
    val time = if (last == 0L) text.getString(R.string.orderwatch_never) else DateFormat.getTimeFormat(context).format(Date(last))
    val body = when {
      offline -> text.getString(R.string.orderwatch_offline, time)
      last == 0L -> text.getString(R.string.orderwatch_checking)
      else -> listOfNotNull(text.getString(R.string.orderwatch_checked, time), if (waiting > 0) text.resources.getQuantityString(R.plurals.orderwatch_waiting, waiting, waiting) else null).joinToString(" · ")
    }
    return builder(context, "watch", text.getString(R.string.orderwatch_watching), body)
      .setOngoing(true).setAutoCancel(false).setSilent(true).setShowWhen(false).setPriority(NotificationCompat.PRIORITY_LOW)
      .setCategory(NotificationCompat.CATEGORY_SERVICE).setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
      .setContentIntent(openApp(context, "/alerts"))
      .addAction(stopAction(context, text.getString(R.string.orderwatch_stop)))
      .build()
  }

  /** Like the tile: on a locked phone it needs the owner. Before Android 12 only a screen of the app can ask for that. */
  private fun stopAction(context: Context, title: String) =
    if (Build.VERSION.SDK_INT >= 31) NotificationCompat.Action.Builder(0, title, receiver(context, WatchReceiver.STOP)).setAuthenticationRequired(true).build()
    else NotificationCompat.Action.Builder(0, title, openApp(context, "/alerts")).build()

  /** The watch ended by itself: "signin", "refused" or "stopped". */
  fun ended(context: Context, why: String) {
    val (title, body) = when (why) {
      "signin" -> R.string.orderwatch_signin_title to R.string.orderwatch_signin_body
      "refused" -> R.string.orderwatch_refused_title to R.string.orderwatch_refused_body
      else -> R.string.orderwatch_stopped_title to R.string.orderwatch_stopped_body
    }
    notice(context, STATE_ID, title, body)
  }
  fun offline(context: Context) = notice(context, OFFLINE_ID, R.string.orderwatch_offline_title, R.string.orderwatch_offline_body)
  fun cancelEnded(context: Context) = NotificationManagerCompat.from(context).cancel(STATE_ID)
  fun cancelOffline(context: Context) = NotificationManagerCompat.from(context).cancel(OFFLINE_ID)

  private fun notice(context: Context, id: Int, title: Int, body: Int) {
    createChannels(context)
    val text = local(context)
    post(context, null, id, builder(context, "other", text.getString(title), text.getString(body))
      .setPriority(NotificationCompat.PRIORITY_HIGH).setContentIntent(openApp(context, "/alerts")).build())
  }

  /** Rings like a new order, for 15 seconds. */
  fun test(context: Context) {
    createChannels(context)
    val text = local(context)
    post(context, null, TEST_ID, builder(context, ordersChannel(context), text.getString(R.string.orderwatch_test_title), text.getString(R.string.orderwatch_test_body))
      .setContentIntent(openApp(context, "/alerts")).setTimeoutAfter(TEST_MS)
      .alarm(context, WatchStore(context).sound))
  }

  private fun post(context: Context, tag: String?, id: Int, notification: Notification) {
    val manager = NotificationManagerCompat.from(context)
    // Without the permission Android drops it; the alerts screen shows that and fixes it.
    try { if (manager.areNotificationsEnabled()) manager.notify(tag, id, notification) } catch (_: SecurityException) {}
  }

  // ── Intents ───────────────────────────────────────────────────────────────
  private const val IMMUTABLE = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE

  fun appIntent(context: Context, path: String, silence: Boolean = false): Intent =
    (context.packageManager.getLaunchIntentForPackage(context.packageName) ?: Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}")))
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK).putExtra(EXTRA_PATH, path)
      .apply { if (silence) putExtra(EXTRA_SILENCE, WatchStore(context).tapKey) }

  fun openApp(context: Context, path: String, silence: Boolean = false): PendingIntent =
    PendingIntent.getActivity(context, path.hashCode() + (if (silence) 1 else 0), appIntent(context, path, silence), IMMUTABLE)

  private fun receiver(context: Context, action: String, key: String? = null): PendingIntent =
    PendingIntent.getBroadcast(context, key.hashCode(), Intent(context, WatchReceiver::class.java).setAction(action).putExtra("key", key), IMMUTABLE)
}
