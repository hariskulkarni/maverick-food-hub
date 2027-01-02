package com.flavrly.orderwatch

import android.app.AlarmManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.Network
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log
import android.webkit.CookieManager
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import org.json.JSONObject

/**
 * Asks the server every 12 seconds what waits for this account, and rings. It uses the session cookie of the app, which
 * React Native keeps in the CookieManager; when the session ends, the watch ends.
 */
class OrderWatchService : Service() {
  private lateinit var thread: HandlerThread
  private lateinit var worker: Handler
  private lateinit var alarms: AlarmManager
  private lateinit var wake: PowerManager.WakeLock
  private val store by lazy { WatchStore(this) }
  private val poll = Runnable { pollNow() }
  // An alarm and not a timer: a timer stands still while the phone sleeps.
  private val alarm = AlarmManager.OnAlarmListener { pollNow() }
  private val network = object : ConnectivityManager.NetworkCallback() {
    override fun onAvailable(network: Network) { if (failures > 0) askNow() }
  }

  @Volatile private var failures = 0
  @Volatile private var ended = false
  private var refusals = 0
  private var renewedAt = SystemClock.elapsedRealtime()
  private var offlineSince = 0L
  private var offlineTold = false
  private var shown = ""

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    running = this
    alarms = getSystemService(AlarmManager::class.java)
    wake = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "flavrly:order-watch").apply { setReferenceCounted(false) }
    thread = HandlerThread("order-watch").apply { start() }
    worker = Handler(thread.looper)
    WatchAlerts.createChannels(this)
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    try {
      ServiceCompat.startForeground(this, WatchAlerts.WATCH_ID, WatchAlerts.watch(this, false, 0), ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
    } catch (e: RuntimeException) {
      // Android 12 and later may refuse a start from the background. Say it instead of being silently off.
      Log.w(TAG, "not allowed to start", e)
      if (store.wanted) WatchAlerts.ended(this, "stopped")
      stopSelf()
      return START_NOT_STICKY
    }
    if (!store.wanted) {
      stopSelf()
      return START_NOT_STICKY
    }
    WatchAlerts.cancelEnded(this)
    if (!listening) {
      listening = true
      getSystemService(ConnectivityManager::class.java).registerDefaultNetworkCallback(network)
    }
    askNow()
    return START_STICKY
  }
  private var listening = false

  override fun onDestroy() {
    ended = true
    if (running === this) running = null
    if (listening) getSystemService(ConnectivityManager::class.java).unregisterNetworkCallback(network)
    alarms.cancel(alarm)
    worker.removeCallbacksAndMessages(null)
    // After an answer that is being handled right now, so that nothing of it stays behind.
    worker.post {
      NotificationManagerCompat.from(this).cancel(WatchAlerts.WATCH_ID)
      if (!store.wanted) WatchAlerts.clear(this)
    }
    thread.quitSafely()
    super.onDestroy()
  }

  fun askNow() {
    worker.removeCallbacks(poll)
    worker.post(poll)
  }

  private fun pollNow() {
    if (ended) return
    wake.acquire(40_000)
    try {
      alarms.cancel(alarm)
      when (val status = ask()) {
        200 -> { failures = 0; refusals = 0; offlineSince = 0; if (offlineTold) { offlineTold = false; WatchAlerts.cancelOffline(this) } }
        // Once can be a hiccup of the server; three times in a row is an answer.
        401, 403 -> {
          if (++refusals >= 3) { finish(if (status == 401) "signin" else "refused"); return }
          failures = 0
        }
        else -> failed()
      }
      if (ended) return
      show()
      if (SystemClock.elapsedRealtime() - renewedAt > RENEW_MS) renew()
      alarms.setExact(AlarmManager.ELAPSED_REALTIME_WAKEUP, SystemClock.elapsedRealtime() + WatchLogic.delayMs(failures), TAG, alarm, worker)
    } finally {
      if (wake.isHeld) wake.release()
    }
  }

  private fun failed() {
    failures++
    val now = SystemClock.elapsedRealtime()
    if (offlineSince == 0L) offlineSince = now
    if (!offlineTold && now - offlineSince > TELL_OFFLINE_MS) { offlineTold = true; WatchAlerts.offline(this) }
  }

  /** Only when its text changes, so the system is not asked to draw the same thing five times a minute. */
  private fun show() {
    val waiting = store.seen.keys.count { it.startsWith("order-") }
    val offline = failures >= 2
    val state = "$offline $waiting ${store.lastOk / 60_000} ${store.lang}"
    if (state == shown || ended) return
    shown = state
    try { NotificationManagerCompat.from(this).notify(WatchAlerts.WATCH_ID, WatchAlerts.watch(this, offline, waiting)) } catch (_: SecurityException) {}
  }

  private fun finish(why: String) {
    ended = true
    store.problem = why
    WatchAlerts.clear(this)
    WatchAlerts.ended(this, why)
    stopSelf()
  }

  /** The HTTP status, or 0 without a usable answer. */
  private fun ask(): Int = try {
    val query = listOf("since" to store.since, "device" to store.device).filter { it.second.isNotEmpty() }.joinToString("&") { "${it.first}=${URLEncoder.encode(it.second, "UTF-8")}" }
    get("/api/app/admin/alerts?$query") { status, body, _ ->
      if (status == 200 && !ended) {
        val answer = JSONObject(body)
        WatchAlerts.apply(this, parseAlerts(answer.getJSONArray("alerts")), System.currentTimeMillis())
        store.since = answer.getString("now")
        store.lastOk = System.currentTimeMillis()
      }
      status
    }
  } catch (e: Exception) {
    Log.i(TAG, "no answer: ${e.javaClass.simpleName}")
    0
  }

  /** Like an open tab of the website: this call moves the end of the session forward. Otherwise alerts would stop 8 hours after the last use of the app. */
  private fun renew() {
    val cookies = CookieManager.getInstance()
    val before = cookies.getCookie(store.base)
    try {
      get("/api/auth/session") { status, _, headers ->
        // Signed out or in again meanwhile: the old session must not come back.
        if (status == 200 && !ended && cookies.getCookie(store.base) == before) {
          headers.forEach { cookies.setCookie(store.base, it) }
          cookies.flush()
          renewedAt = SystemClock.elapsedRealtime()
        }
      }
    } catch (e: Exception) {
      Log.i(TAG, "not renewed: ${e.javaClass.simpleName}")
    }
  }

  private fun <T> get(path: String, use: (status: Int, body: String, setCookie: List<String>) -> T): T {
    val c = URL(store.base + path).openConnection() as HttpURLConnection
    try {
      c.connectTimeout = 8_000
      c.readTimeout = 10_000
      c.instanceFollowRedirects = false
      c.useCaches = false
      c.setRequestProperty("Accept", "application/json")
      c.setRequestProperty("User-Agent", store.userAgent)
      CookieManager.getInstance().getCookie(store.base)?.let { c.setRequestProperty("Cookie", it) }
      val status = c.responseCode
      val body = if (status == 200) c.inputStream.bufferedReader().use { it.readText() } else ""
      return use(status, body, c.headerFields.filterKeys { it.equals("Set-Cookie", ignoreCase = true) }.values.flatten())
    } finally {
      c.disconnect()
    }
  }

  companion object {
    private const val TAG = "OrderWatch"
    private const val RENEW_MS = 20 * 60_000L
    private const val TELL_OFFLINE_MS = 3 * 60_000L

    @Volatile var running: OrderWatchService? = null
      private set

    /** False when Android does not allow it now. */
    fun start(context: Context): Boolean = try {
      ContextCompat.startForegroundService(context, Intent(context, OrderWatchService::class.java))
      true
    } catch (e: RuntimeException) {
      Log.w(TAG, "not allowed to start", e)
      false
    }

    /** Switched off by the person. */
    fun stop(context: Context) {
      WatchStore(context).apply { wanted = false; problem = "" }
      // One that is only now starting sees `wanted` and stops by itself.
      running?.let { it.ended = true; it.stopSelf() }
      WatchAlerts.clear(context)
      WatchAlerts.cancelEnded(context)
    }
  }
}
