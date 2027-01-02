package com.flavrly.kitchenalarm

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Color
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.text.format.DateFormat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import java.util.Date
import java.util.Locale

/** What Android shows. All channels but one are silent, because the Ringer plays: two alarms at once would be a mess. */
object Notices {
  const val WATCH_ID = 7501
  private const val RING_ID = 7502
  private const val BACKUP_ID = 7503
  private const val STOPPED_ID = 7504
  private const val LOCKED_ID = 7505
  private const val EVENT = "event"
  const val RING = "kitchen_ring"
  private const val QUIET = "kitchen_quiet"
  private const val WATCH = "kitchen_watch"
  /** Rings by itself: for the case that the Ringer cannot. */
  private const val BACKUP = "kitchen_backup"
  private const val IMMUTABLE = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
  private val BUZZ = longArrayOf(0, 800, 300, 800, 300, 1200, 600)

  /** Texts in the language of the app, which can differ from the tablet's. */
  fun local(context: Context, lang: String = AlarmStore(context).lang): Context =
    context.createConfigurationContext(Configuration(context.resources.configuration).apply { setLocale(Locale.forLanguageTag(lang)) })

  private fun backupSound(context: Context) = Uri.parse("android.resource://${context.packageName}/raw/kitchen_alarm")

  fun createChannels(context: Context) {
    if (Build.VERSION.SDK_INT < 26) return
    val text = local(context)
    fun channel(id: String, name: Int, importance: Int) = NotificationChannel(id, text.getString(name), importance).apply {
      lockscreenVisibility = Notification.VISIBILITY_PUBLIC
      setSound(null, null)
      enableVibration(false)
    }
    context.getSystemService(NotificationManager::class.java).createNotificationChannels(listOf(
      channel(RING, R.string.kitchenalarm_channel_ring, NotificationManager.IMPORTANCE_HIGH),
      channel(BACKUP, R.string.kitchenalarm_channel_backup, NotificationManager.IMPORTANCE_HIGH).apply {
        setSound(backupSound(context), Ringer.ALARM)
        enableVibration(true)
        vibrationPattern = BUZZ
      },
      channel(QUIET, R.string.kitchenalarm_channel_quiet, NotificationManager.IMPORTANCE_LOW),
      channel(WATCH, R.string.kitchenalarm_channel_watch, NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false) },
    ))
  }

  // ── Texts ─────────────────────────────────────────────────────────────────
  /** "ORD-AB12CD" → "AB12CD": what people say. */
  fun short(number: String) = number.substringAfterLast('-')
  fun type(text: Context, type: String) = when (type) {
    "DELIVERY" -> text.getString(R.string.kitchenalarm_delivery)
    "PICKUP" -> text.getString(R.string.kitchenalarm_pickup)
    "DINE_IN" -> text.getString(R.string.kitchenalarm_dine_in)
    else -> type
  }
  fun items(text: Context, n: Int): String = text.resources.getQuantityString(R.plurals.kitchenalarm_items, n, n)
  fun title(text: Context, kind: Kind, orders: Int = 1, number: String? = null): String = when (kind) {
    Kind.NEW_ORDER, Kind.WAITING ->
      if (orders > 1) text.resources.getQuantityString(R.plurals.kitchenalarm_new_orders, orders, orders)
      else if (number != null) text.getString(R.string.kitchenalarm_new_order_number, short(number)) else text.getString(R.string.kitchenalarm_new_order)
    Kind.CANCELLED -> text.getString(R.string.kitchenalarm_cancelled, short(number ?: ""))
    Kind.RIDER_ARRIVED -> text.getString(R.string.kitchenalarm_rider, short(number ?: ""))
    Kind.CHANGED -> text.getString(R.string.kitchenalarm_changed, short(number ?: ""))
    Kind.LATE -> text.getString(R.string.kitchenalarm_late, short(number ?: ""))
    Kind.OFFLINE -> text.getString(R.string.kitchenalarm_offline_title)
    Kind.SIGNED_OUT -> text.getString(R.string.kitchenalarm_signed_out_title)
  }
  fun body(text: Context, kind: Kind): String? = when (kind) {
    Kind.OFFLINE -> text.getString(R.string.kitchenalarm_offline_body)
    Kind.SIGNED_OUT -> text.getString(R.string.kitchenalarm_signed_out_body)
    else -> null
  }

  /** Only number and count: everybody in the room hears it. */
  fun sentence(context: Context, lang: String, s: Speech): String {
    val text = local(context, lang)
    // Letter by letter, so that no voice makes a word of it.
    fun spelled(number: String) = short(number).toCharArray().joinToString(" ").let { if (short(number).all(Char::isDigit)) short(number) else it }
    return when {
      s.kind == Kind.WAITING -> text.resources.getQuantityString(R.plurals.kitchenalarm_say_waiting, s.waiting, s.waiting, s.minutes)
      s.order != null && s.kind == Kind.NEW_ORDER -> text.getString(R.string.kitchenalarm_say_new, spelled(s.order.number), items(text, s.order.items))
      s.kind == Kind.SIGNED_OUT -> "${title(text, s.kind)}. ${body(text, s.kind)}"
      else -> title(text, s.kind, 1, s.number?.let(::spelled))
    }
  }

  // ── Notifications ─────────────────────────────────────────────────────────
  private fun builder(context: Context, channel: String, title: String, body: String?) = NotificationCompat.Builder(context, channel)
    .setSmallIcon(R.drawable.kitchenalarm_bell).setColor(Color.rgb(209, 26, 60)).setContentTitle(title).setContentText(body)
    .setStyle(NotificationCompat.BigTextStyle().bigText(body)).setVisibility(NotificationCompat.VISIBILITY_PUBLIC).setContentIntent(openApp(context))

  /**
   * As long as something wants an answer. `looking`: the app is open in front of somebody, and its board shows it, so
   * nothing may cover that. Else it opens the page over the lock screen.
   */
  fun ring(context: Context, kind: Kind, orders: List<Order>, number: String?, looking: Boolean) {
    val text = local(context)
    val body = if (orders.isEmpty()) body(text, kind) else orders.joinToString("\n") { "${short(it.number)} · ${type(text, it.type)} · ${items(text, it.items)}" }
    val b = builder(context, if (looking) QUIET else RING, title(text, kind, orders.size.coerceAtLeast(1), orders.singleOrNull()?.number ?: number), body)
      .setOngoing(true).setCategory(NotificationCompat.CATEGORY_ALARM).setPriority(if (looking) NotificationCompat.PRIORITY_LOW else NotificationCompat.PRIORITY_MAX)
      .addAction(0, text.getString(R.string.kitchenalarm_open), openApp(context))
      .addAction(0, text.getString(R.string.kitchenalarm_quiet), receiver(context, AlarmReceiver.QUIET))
    if (!looking) b.setFullScreenIntent(PendingIntent.getActivity(context, 1, pageIntent(context), IMMUTABLE), true)
    val manager = NotificationManagerCompat.from(context)
    manager.cancel(RING_ID) // a changed one would not open the page again
    post(context, null, RING_ID, b.build())
  }
  fun cancelRing(context: Context) = NotificationManagerCompat.from(context).cancel(RING_ID)

  fun event(context: Context, e: Event) = post(context, EVENT, e.id.hashCode(),
    builder(context, RING, title(local(context), e.kind, 1, e.number), null).setAutoCancel(true).setPriority(NotificationCompat.PRIORITY_HIGH).setTimeoutAfter(10 * 60_000L).build())

  /** The last resort: Android itself plays the sound of the channel, again and again. */
  fun backup(context: Context, kind: Kind) = post(context, null, BACKUP_ID,
    builder(context, BACKUP, title(local(context), kind, 1, ""), null).setCategory(NotificationCompat.CATEGORY_ALARM).setPriority(NotificationCompat.PRIORITY_MAX)
      .setOnlyAlertOnce(true).setSound(backupSound(context), AudioManager.STREAM_ALARM).setVibrate(BUZZ) // Android 7, which has no channels
      .build().apply { flags = flags or Notification.FLAG_INSISTENT })
  fun cancelBackup(context: Context) = NotificationManagerCompat.from(context).cancel(BACKUP_ID)

  /** The permanent one of the service. */
  fun watch(context: Context, offline: Boolean, signedOut: Boolean, waiting: Int): Notification {
    val text = local(context)
    val last = AlarmStore(context).lastOk
    val time = if (last == 0L) text.getString(R.string.kitchenalarm_never) else DateFormat.getTimeFormat(context).format(Date(last))
    val body = when {
      signedOut -> text.getString(R.string.kitchenalarm_signed_out_body)
      offline -> text.getString(R.string.kitchenalarm_last_contact, time)
      waiting > 0 -> text.resources.getQuantityString(R.plurals.kitchenalarm_new_orders, waiting, waiting)
      else -> text.getString(R.string.kitchenalarm_checked, time)
    }
    val title = when { signedOut -> R.string.kitchenalarm_signed_out_title; offline -> R.string.kitchenalarm_offline_title; else -> R.string.kitchenalarm_watching }
    return builder(context, WATCH, text.getString(title), body).setOngoing(true).setSilent(true).setShowWhen(false).setPriority(NotificationCompat.PRIORITY_LOW)
      .setCategory(NotificationCompat.CATEGORY_SERVICE).setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE).build()
  }
  fun showWatch(context: Context, offline: Boolean, signedOut: Boolean, waiting: Int) = post(context, null, WATCH_ID, watch(context, offline, signedOut, waiting))

  /** Android did not let the service start. It rings by the channel, because nothing else can. */
  fun stopped(context: Context) {
    createChannels(context)
    val text = local(context)
    post(context, null, STOPPED_ID, builder(context, BACKUP, text.getString(R.string.kitchenalarm_stopped_title), text.getString(R.string.kitchenalarm_stopped_body))
      .setPriority(NotificationCompat.PRIORITY_MAX).setSound(backupSound(context), AudioManager.STREAM_ALARM).build())
  }
  /** Restarted and waiting for the PIN: until then Android keeps the sign-in of the app shut, so no order can be heard. Two minutes loud, then only to read. */
  fun locked(context: Context, lang: String) {
    val text = local(context, lang)
    fun notice(channel: String) = builder(context, channel, text.getString(R.string.kitchenalarm_stopped_title), text.getString(R.string.kitchenalarm_locked_body)).setPriority(NotificationCompat.PRIORITY_MAX)
    post(context, null, STOPPED_ID, notice(RING).build())
    post(context, null, LOCKED_ID, notice(BACKUP).setCategory(NotificationCompat.CATEGORY_ALARM).setSound(backupSound(context), AudioManager.STREAM_ALARM).setTimeoutAfter(2 * 60_000L)
      .build().apply { flags = flags or Notification.FLAG_INSISTENT })
  }
  fun cancelStopped(context: Context) = NotificationManagerCompat.from(context).run { cancel(STOPPED_ID); cancel(LOCKED_ID) }

  private fun post(context: Context, tag: String?, id: Int, n: Notification) {
    // Without the permission Android drops it. The sound does not need it, and the alarm check shows it.
    try { NotificationManagerCompat.from(context).notify(tag, id, n) } catch (_: SecurityException) {}
  }

  // ── Intents ───────────────────────────────────────────────────────────────
  fun pageIntent(context: Context): Intent = Intent(context, AlarmActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
  fun appIntent(context: Context): Intent =
    (context.packageManager.getLaunchIntentForPackage(context.packageName) ?: Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}")))
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
  private fun openApp(context: Context) = PendingIntent.getActivity(context, 0, appIntent(context), IMMUTABLE)
  fun receiver(context: Context, action: String): PendingIntent =
    PendingIntent.getBroadcast(context, 0, Intent(context, AlarmReceiver::class.java).setAction(action), IMMUTABLE)
}
