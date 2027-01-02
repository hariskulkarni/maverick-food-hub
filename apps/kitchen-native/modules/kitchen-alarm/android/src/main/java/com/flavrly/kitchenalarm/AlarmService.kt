package com.flavrly.kitchenalarm

import android.app.AlarmManager
import android.app.KeyguardManager
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.Network
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import java.net.URLEncoder
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone
import org.json.JSONObject

/** Asks the server every 5 seconds which orders wait, and tells the Engine. Runs from the sign-in to the sign-out. */
class AlarmService : Service() {
  private lateinit var thread: HandlerThread
  private lateinit var worker: Handler
  private lateinit var wake: PowerManager.WakeLock
  private val store by lazy { AlarmStore(this) }
  private val poll = Runnable { pollNow() }
  private val network = object : ConnectivityManager.NetworkCallback() {
    override fun onAvailable(network: Network) = askNow()
  }
  private var listening = false
  @Volatile private var ended = false
  private val refusals = RefusalWatch()
  private var signedOut = false
  private var slidAt = SystemClock.elapsedRealtime()
  private var shown = ""
  private var revivedAt = 0L

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    running = this
    Engine.init(this)
    // For the whole time and not only for each question: with one every 5 seconds the tablet would hardly sleep, and
    // an alarm of Android every 5 seconds is not exact while it dozes.
    wake = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "flavrly:kitchen-alarm").apply { setReferenceCounted(false) }
    thread = HandlerThread("kitchen-poll").apply { start() }
    worker = Handler(thread.looper)
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    try {
      ServiceCompat.startForeground(this, Notices.WATCH_ID, Notices.watch(this, false, false, 0), ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
    } catch (e: RuntimeException) {
      Log.w(TAG, "not allowed to start", e)
      if (store.wanted) Notices.stopped(this)
      stopSelf()
      return START_NOT_STICKY
    }
    if (!store.wanted || store.base.isEmpty()) {
      stopSelf()
      return START_NOT_STICKY
    }
    Notices.cancelStopped(this)
    wake.acquire()
    if (!listening) {
      listening = true
      getSystemService(ConnectivityManager::class.java).registerDefaultNetworkCallback(network)
      Engine.begin()
    }
    shown = ""
    askNow()
    return START_STICKY
  }

  /** Swiped away. Most devices leave the service alone; some end the whole app a moment later. */
  override fun onTaskRemoved(rootIntent: Intent?) { if (store.wanted) revive(this, 2_000) }

  override fun onDestroy() {
    ended = true
    if (running === this) running = null
    if (listening) getSystemService(ConnectivityManager::class.java).unregisterNetworkCallback(network)
    worker.removeCallbacksAndMessages(null)
    thread.quitSafely()
    Engine.end()
    if (wake.isHeld) wake.release()
    if (store.wanted) revive(this, 2_000)
    super.onDestroy()
  }

  fun askNow() {
    worker.removeCallbacks(poll)
    worker.post(poll)
  }

  private fun pollNow() {
    if (ended) return
    val began = SystemClock.elapsedRealtime()
    // If Android ends the app and does not start it again by itself, this does.
    if (began - revivedAt > REVIVE_MS / 2 || revivedAt == 0L) { revivedAt = began; revive(this, REVIVE_MS) }
    var next = POLL_MS
    try {
      val status = ask()
      if (ended) return
      when (status) {
        200 -> { refusals.ok(); signedOut = false }
        401, 403 -> if (signedOut) next = SLOW_POLL_MS else when (refusals.refused(status)) {
          RefusalWatch.Act.AGAIN -> next = 1_500
          RefusalWatch.Act.RENEW -> when (KitchenLogin.renew(this, store.base)) {
            KitchenLogin.Result.OK -> { refusals.renewed(); next = 0 }
            KitchenLogin.Result.LATER -> next = SLOW_POLL_MS // no answer: the offline alarm is on its way
            else -> over()
          }
          RefusalWatch.Act.SIGNED_OUT -> over()
        }
        429 -> next = SLOW_POLL_MS // only the questions wait: the Engine rings on for the orders it knows
      }
      if (status == 200 && began - slidAt > SLIDE_MS) slide(began)
      show()
    } catch (e: RuntimeException) {
      Log.e(TAG, "poll error", e)
    } finally {
      if (!ended) {
        worker.removeCallbacks(poll)
        worker.postDelayed(poll, (next - (SystemClock.elapsedRealtime() - began)).coerceIn(0, next))
      }
    }
  }

  private fun over() { signedOut = true; Engine.signedOut() }

  /** The HTTP status, or 0 without a usable answer. */
  private fun ask(): Int = try {
    val cursor = store.cursor
    val answer = Server.call(this, store.base, "/api/app/kitchen/alerts" + if (cursor.isEmpty()) "" else "?since=${URLEncoder.encode(cursor, "UTF-8")}")
    if (answer.status == 200 && !ended) {
      val o = JSONObject(answer.body)
      val orders = o.getJSONArray("waiting").let { a -> (0 until a.length()).map { a.getJSONObject(it) } }
        .map { Order(it.getString("id"), it.getString("number"), it.optString("type"), it.optInt("items"), time(it.optString("placedAt")), it.optString("branch")) }
      val events = o.getJSONArray("events").let { a -> (0 until a.length()).map { a.getJSONObject(it) } }.mapNotNull {
        val kind = if (it.getString("kind") == "new") Kind.NEW_ORDER else Kind.of(it.getString("kind")) // 'new': accepted by itself
        kind?.let { k -> Event(it.getString("id"), k, it.optString("number"), time(it.optString("at"))) }
      }
      o.optJSONObject("settings")?.optJSONObject("sounds")?.let { store.restaurant = it }
      store.lastOk = System.currentTimeMillis()
      Engine.answer(time(o.getString("now")), orders, events, o.optString("cursor"))
    }
    answer.status
  } catch (e: Exception) {
    Log.i(TAG, "no answer: ${e.javaClass.simpleName}")
    0
  }

  /** Like an open tab of the website: this call moves the end of the session forward. */
  private fun slide(now: Long) {
    try { if (Server.call(this, store.base, "/api/auth/session").status == 200) slidAt = now } catch (e: Exception) { Log.i(TAG, "session: ${e.javaClass.simpleName}") }
  }

  /** Only when its text changes, so that Android is not asked to draw the same thing twelve times a minute. */
  private fun show() {
    val state = Engine.state()
    val now = "${state["offline"]} ${state["signedOut"]} ${state["waiting"]} ${store.lastOk / 60_000} ${store.lang}"
    if (now == shown) return
    shown = now
    Notices.showWatch(this, state["offline"] == true, state["signedOut"] == true, state["waiting"] as Int)
  }

  companion object {
    private const val TAG = "KitchenAlarm"
    private const val POLL_MS = 5_000L
    private const val SLOW_POLL_MS = 30_000L
    private const val SLIDE_MS = 10 * 60_000L
    private const val REVIVE_MS = 10 * 60_000L

    @Volatile var running: AlarmService? = null
      private set

    /** False when Android does not allow it now. */
    fun start(context: Context): Boolean = try {
      ContextCompat.startForegroundService(context, Intent(context, AlarmService::class.java))
      true
    } catch (e: RuntimeException) {
      Log.w(TAG, "not allowed to start", e)
      false
    }

    /** At the sign-out. */
    fun stop(context: Context) {
      AlarmStore(context).forget()
      context.getSystemService(AlarmManager::class.java).cancel(Notices.receiver(context, AlarmReceiver.REVIVE))
      Notices.cancelStopped(context)
      // One that is only now starting sees `wanted` and stops by itself.
      running?.let { it.ended = true; it.stopSelf() }
    }

    /** An exact alarm may also start a service while the app is in the background, and wakes a dozing tablet. */
    fun revive(context: Context, inMs: Long) {
      val alarms = context.getSystemService(AlarmManager::class.java)
      val at = SystemClock.elapsedRealtime() + inMs
      val intent = Notices.receiver(context, AlarmReceiver.REVIVE)
      try {
        if (Build.VERSION.SDK_INT < 31 || alarms.canScheduleExactAlarms()) alarms.setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, intent)
        else alarms.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, intent)
      } catch (e: RuntimeException) { Log.w(TAG, "alarm", e) }
    }

    /** ISO time in UTC to milliseconds; 0 when it is not one. */
    private fun time(iso: String): Long = try {
      SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }.parse(iso)!!.time
    } catch (_: java.text.ParseException) { 0 }
  }
}

/** A tablet with a PIN was restarted, for example by a power cut, and nobody has unlocked it yet. */
class LockedReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val lang = beforeUnlock(context).getString("lang", null) ?: return
    // Without a PIN Android unlocks by itself a moment later, and then AlarmReceiver starts the alarm.
    if (context.getSystemService(KeyguardManager::class.java).isDeviceSecure) Notices.locked(context, lang)
  }
}

/** The start after a restart of the tablet, an update of the app or a kill, and the button of the notification. */
class AlarmReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    Engine.init(context) // also puts the volume back that a killed ring has left
    when (intent.action) {
      QUIET -> Engine.quiet(60_000)
      REVIVE, Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED ->
        if (AlarmStore(context).wanted && !AlarmService.start(context)) { Notices.stopped(context); AlarmService.revive(context, 10 * 60_000L) }
    }
  }

  companion object {
    const val QUIET = "com.flavrly.kitchenalarm.QUIET"
    const val REVIVE = "com.flavrly.kitchenalarm.REVIVE"
  }
}
