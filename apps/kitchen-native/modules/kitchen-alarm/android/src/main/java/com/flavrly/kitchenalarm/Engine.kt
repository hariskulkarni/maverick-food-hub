package com.flavrly.kitchenalarm

import android.annotation.SuppressLint
import android.app.KeyguardManager
import android.content.Context
import android.os.Handler
import android.os.HandlerThread
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log

/**
 * Brings the decisions of RingLogic together with the sound and the screen. One for the process, on a thread of its
 * own, so that neither a slow network nor a busy app delays a ring. The service feeds it; tests and previews also work
 * without the service.
 */
@SuppressLint("StaticFieldLeak") // the context of the application
object Engine {
  private const val TAG = "KitchenAlarm"
  private const val TICK_MS = 5_000L
  /** A longer pause than this gives the volume and the other apps back. */
  private const val LONG_PAUSE_MS = 20_000L

  private lateinit var context: Context
  private lateinit var store: AlarmStore
  private lateinit var handler: Handler
  lateinit var ringer: Ringer
    private set
  private val logic = RingLogic()
  private var watch: OfflineWatch? = null
  @Volatile private var ready = false

  /** The app is open in front of somebody. */
  @Volatile private var inFront = false
  /** JavaScript, and the page over the lock screen. */
  @Volatile var onState: ((Map<String, Any?>) -> Unit)? = null
  @Volatile var onPage: (() -> Unit)? = null
  @Volatile var page = Page(null, emptyList(), null, false)
    private set
  class Line(val number: String, val type: String, val items: Int, val minutes: Int, val branch: String)
  class Page(val kind: Kind?, val orders: List<Line>, val number: String?, val ringing: Boolean)

  @Volatile private var summary = Summary()
  private data class Summary(val offline: Boolean = false, val signedOut: Boolean = false, val waiting: Int = 0, val ringing: String? = null, val test: Boolean = false, val quietFor: Int = 0)

  fun init(c: Context) {
    if (ready) return
    synchronized(this) {
      if (ready) return
      context = c.applicationContext
      store = AlarmStore(context)
      handler = Handler(HandlerThread("kitchen-alarm", android.os.Process.THREAD_PRIORITY_URGENT_AUDIO).apply { start() }.looper)
      Notices.createChannels(context)
      ready = true
      handler.post {
        ringer = Ringer(context, handler, store)
        logic.settings = store.settings
        logic.firstSeen = store.firstSeen
      }
    }
  }

  /** An error must not end the alarm: then the channel of Android rings. */
  private fun safely(block: () -> Unit) {
    handler.post {
      try { block() } catch (e: RuntimeException) {
        Log.e(TAG, "alarm error", e)
        if (logic.waiting.isNotEmpty()) Notices.backup(context, Kind.NEW_ORDER)
      }
    }
  }

  // ── From the service ──────────────────────────────────────────────────────
  private val tick = object : Runnable {
    override fun run() {
      handler.removeCallbacks(this)
      if (watch == null) return
      handler.postDelayed(this, TICK_MS)
      safely { pump() }
    }
  }
  /** The service runs. From now on a minute without an answer is an alarm. */
  fun begin() = safely {
    if (watch == null) { watch = OfflineWatch(now()); logic.firstSeen = store.firstSeen; logic.doneEvents = store.doneEvents; done = store.doneEvents }
    ringer.warmUp(logic.settings)
    tick.run()
  }
  fun end() = safely { watch = null; cursor = ""; logic.clear(); if (!store.wanted) store.forget(); pump() }

  private var done = emptyList<String>()
  private var cursor = ""
  fun answer(server: Long, orders: List<Order>, events: List<Event>, next: String) = safely {
    watch?.let {
      it.ok(now())
      if (logic.signedOut) { logic.signedOut = false; logic.doneEvents = store.doneEvents }
      logic.settings = store.settings // the restaurant may have changed them
      val before = logic.firstSeen
      logic.answer(now(), server, orders, events)
      cursor = next
      if (logic.firstSeen != before) store.firstSeen = logic.firstSeen
      pump()
    }
  }
  fun signedOut() = safely { if (watch != null) { logic.clear(); store.firstSeen = emptyMap(); logic.signedOut = true; pump() } } // the events that have rung stay in the store

  // ── From the app ──────────────────────────────────────────────────────────
  fun settingsChanged() = safely { logic.settings = store.settings; ringer.warmUp(logic.settings); pump() }
  fun quiet(ms: Long) = safely { logic.quiet(now(), ms); pump() }
  fun setInFront(front: Boolean) { inFront = front; safely { pump() } }
  fun preview(sound: String, percent: Int, vibration: String) = safely {
    if (page.ringing && !logic.testing) return@safely
    logic.endTest()
    pump()
    ringer.play(sound, percent.coerceIn(10, 100), 1f, false, vibration, logic.settings.copy(flashLight = false), null, {}) { if (playing == null) ringer.release() }
  }
  fun stopSound() = safely { logic.endTest(); pump(); if (playing == null) ringer.release() }
  /** With the screen off and without the service the tablet would sleep before the test comes. */
  fun test(kind: Kind, inMs: Long) {
    val wake = context.getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "flavrly:kitchen-test").apply { setReferenceCounted(false) }
    wake.acquire(inMs + RingLogic.TEST_MS + 10_000)
    handler.postDelayed({
      safely { logic.test(now(), kind); pump() }
      // Without the service no tick ends it.
      handler.postDelayed({ safely { pump() }; wake.release() }, RingLogic.TEST_MS + 500)
    }, inMs)
  }

  // ── The heart ─────────────────────────────────────────────────────────────
  private fun now() = SystemClock.elapsedRealtime()
  private var playing: Ring? = null
  private var ringingKind: Kind? = null
  private var shown = ""
  private val again = Runnable { safely { pump() } }

  private fun pump() {
    val now = now()
    handler.removeCallbacks(again)
    logic.offline = watch?.offline(now) == true
    when (val step = logic.step(now)) {
      is Step.Play -> start(step.ring)
      is Step.Playing -> {}
      is Step.Wait -> {
        silence()
        val pause = step.until - now
        if (pause > LONG_PAUSE_MS) rest() else handler.postDelayed(again, pause)
        // A long pause ends with a tick of the service.
      }
      is Step.Idle -> { silence(); rest() }
    }
    show(now)
    remember()
  }
  /** The cursor moves on only when every event was heard. Until then the server sends them again, and `doneEvents` sorts them out. */
  private fun remember() {
    if (watch == null || logic.signedOut) return
    logic.doneEvents.let { if (it != done) { done = it; store.doneEvents = it } }
    if (cursor.isNotEmpty() && !logic.owesEvent && cursor != store.cursor) store.cursor = cursor
  }
  private fun silence() { if (playing != null) { playing = null; ringer.stopSound() } }
  private fun rest() {
    if (ringingKind == null) return
    ringingKind = null
    ringer.release()
    Notices.cancelBackup(context)
  }

  private fun start(ring: Ring) {
    playing = ring
    ringingKind = ring.kind
    ring.event?.let { Notices.event(context, it) }
    val speech = ring.speech?.let { Notices.sentence(context, logic.settings.speechLang, it) }
    ringer.play(ring.settings.sound, ring.settings.volume, ring.gain, ring.extra, ring.settings.vibrate, logic.settings, speech, { Notices.backup(context, ring.kind) }) {
      safely { if (playing === ring) { playing = null; logic.finished(now()); pump() } }
    }
  }

  private fun show(now: Long) {
    val kind = logic.shown(now)
    val orders = logic.shownOrders(now)
    val looking = inFront && context.getSystemService(PowerManager::class.java).isInteractive && !context.getSystemService(KeyguardManager::class.java).isKeyguardLocked
    val next = if (kind == null) "" else "$kind $looking ${logic.testing} ${logic.shownNumber()} ${orders.map { it.id }}"
    page = Page(kind, orders.map { Line(Notices.short(it.number), it.type, it.items, logic.minutesSincePlaced(it, now), it.branch) }, logic.shownNumber(), ringingKind != null)
    if (next != shown) {
      shown = next
      if (kind == null) Notices.cancelRing(context)
      else {
        Notices.ring(context, kind, orders, logic.shownNumber(), looking)
        if (!looking) wakeScreen()
      }
    }
    onPage?.invoke()
    summary = Summary(logic.offline, logic.signedOut, logic.waiting.size, ringingKind?.id, logic.testing, ((logic.quietLeft(now) + 999) / 1000).toInt())
    onState?.invoke(state())
  }

  /** The page does this itself. This is for a tablet on which Android does not allow the page. */
  @Suppress("DEPRECATION") private fun wakeScreen() {
    try {
      context.getSystemService(PowerManager::class.java)
        .newWakeLock(PowerManager.SCREEN_BRIGHT_WAKE_LOCK or PowerManager.ACQUIRE_CAUSES_WAKEUP, "flavrly:kitchen-screen").acquire(15_000)
    } catch (e: RuntimeException) { Log.i(TAG, "screen: ${e.javaClass.simpleName}") }
  }

  fun state(): Map<String, Any?> {
    val s = summary
    return mapOf(
      "running" to (AlarmService.running != null), "lastOkAt" to store.lastOk.toDouble(), "offline" to s.offline, "signedOut" to s.signedOut,
      "waiting" to s.waiting, "ringing" to s.ringing, "test" to s.test, "quietFor" to s.quietFor, "problems" to problems(s.offline, s.signedOut),
    )
  }
  private fun problems(offline: Boolean, signedOut: Boolean): List<String> =
    if (!::ringer.isInitialized) emptyList() else Checks.problems(context, store, ringer, offline, signedOut)

  val canVibrate get() = ::ringer.isInitialized && ringer.canVibrate()
  val flashScreen get() = store.settings.flashScreen
}
