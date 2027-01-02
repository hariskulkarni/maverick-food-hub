package com.flavrly.kitchenalarm

/** An order that needs an answer. Times are the server's, in milliseconds. */
data class Order(val id: String, val number: String, val type: String, val items: Int, val placedAt: Long, val branch: String)
data class Event(val id: String, val kind: Kind, val number: String, val at: Long)

/** `order`: what the sentence is about; null for the sentence about all orders that wait. */
data class Speech(val kind: Kind, val order: Order? = null, val number: String? = null, val waiting: Int = 0, val minutes: Int = 0)
/** One ring. `gain`: 0 to 1, on top of the volume. `extra`: with the strongest boost. */
data class Ring(val kind: Kind, val settings: EventSettings, val gain: Float, val extra: Boolean, val speech: Speech?, val event: Event? = null)

sealed interface Step {
  /** Stop what sounds, if anything, and start this. */
  data class Play(val ring: Ring) : Step
  /** The present ring goes on. */
  object Playing : Step
  data class Wait(val until: Long) : Step
  /** Nothing to ring for: stop. */
  object Idle : Step
}

/**
 * Decides what rings and when. No Android in here, so that plain unit tests cover it. `now` is always the time since
 * the start of the device (elapsedRealtime), which nobody can set; the age of an order uses only times of the server.
 */
class RingLogic(var settings: AlarmSettings = AlarmSettings()) {
  var waiting: List<Order> = emptyList()
    private set
  /** Order id to the time of the server when this tablet first saw it. Kept over a restart, so that the alarm goes on as loud as it was. */
  var firstSeen: Map<String, Long> = emptyMap()
  var offline = false
  var signedOut = false
  private var serverTime = 0L
  private var serverTimeAt = 0L

  /** Order id to the stage at which it last rang. */
  private val rung = HashMap<String, Int>()
  private val queue = ArrayList<Pair<Event, Long>>()
  private val known = LinkedHashSet<String>()
  private val heard = HashSet<String>()
  /** Events that must not ring again, also after a restart. One that was not heard yet is not among them. */
  var doneEvents: List<String>
    get() = queue.map { it.first.id }.filter { it !in heard }.let { owed -> known.filter { it !in owed } }
    set(ids) { known.addAll(ids) }
  /** An event still has to ring. Until then the server must be able to send it again after a kill. */
  val owesEvent get() = queue.any { it.first.id !in heard }
  private var quietUntil = 0L
  private var quietFor = emptySet<String>()
  private class Test(val kind: Kind, val from: Long)
  private var test: Test? = null

  private var playing: Ring? = null
  private var source: String? = null
  private var since = 0L
  private var count = 0
  private var dueAt = 0L

  // ── News ──────────────────────────────────────────────────────────────────
  fun answer(now: Long, server: Long, orders: List<Order>, events: List<Event>) {
    serverTime = server
    serverTimeAt = now
    waiting = orders
    firstSeen = orders.associate { it.id to (firstSeen[it.id] ?: server) }
    rung.keys.retainAll(firstSeen.keys)
    for (e in events) {
      // The server may send one twice, and after a long pause old ones.
      if (!known.add(e.id) || server - e.at > EVENT_KEEP_MS || !settings.of(e.kind).on) continue
      queue += e to now
      if (e.kind == Kind.NEW_ORDER) quietUntil = 0
    }
    while (known.size > 500) known.first().let { known.remove(it); heard.remove(it) }
    // The server sends the oldest first and the sort keeps that order: new orders, then what stops or hurries the cooking.
    queue.sortBy { URGENT.indexOf(it.first.kind) }
  }

  fun quiet(now: Long, ms: Long) {
    test = null
    source?.let { s -> queue.removeAll { it.first.id == s } }
    quietUntil = if (ms > 0) now + ms else 0
    quietFor = waiting.map { it.id }.toSet() + setOfNotNull(OFFLINE.takeIf { offline }, SIGNED_OUT.takeIf { signedOut })
  }
  fun quietLeft(now: Long) = (quietUntil - now).coerceAtLeast(0)

  fun test(now: Long, kind: Kind) {
    test = Test(kind, now)
    if (source == TEST) source = null // begins anew
  }
  fun endTest() { test = null }
  val testing get() = source == TEST

  /** Nothing may ring for the last account. */
  fun clear() {
    waiting = emptyList(); firstSeen = emptyMap(); offline = false; signedOut = false
    rung.clear(); queue.clear(); known.clear(); heard.clear()
    quietUntil = 0; test = null
  }

  // ── What rings ────────────────────────────────────────────────────────────
  fun age(order: Order, now: Long) = (serverTime + now - serverTimeAt - (firstSeen[order.id] ?: serverTime)).coerceAtLeast(0)
  fun minutesSincePlaced(order: Order, now: Long) = ((serverTime + now - serverTimeAt - order.placedAt) / 60_000).coerceAtLeast(0).toInt()
  private fun stage(o: Order, now: Long) = age(o, now).let { if (it >= LOUDEST_AFTER_MS) 2 else if (it >= LOUDER_AFTER_MS) 1 else 0 }
  /** Without an own sound for waiting orders they go on with the one of new orders. */
  private fun kindAt(stage: Int) = if (stage > 0 && (settings.of(Kind.WAITING).on || !settings.of(Kind.NEW_ORDER).on)) Kind.WAITING else Kind.NEW_ORDER
  private fun hushed(key: String, now: Long) = now < quietUntil && key in quietFor

  /** Orders that want to ring now: switched on, not hushed, and not one that rings only once and has. */
  private fun active(now: Long) = waiting.filter { o ->
    val stage = stage(o, now)
    val s = settings.of(kindAt(stage))
    s.on && !hushed(o.id, now) && (s.repeat != ONCE || (rung[o.id] ?: -1) < stage)
  }

  private fun find(now: Long): String? {
    queue.removeAll { now - it.second > EVENT_KEEP_MS && it.first.id != source }
    test?.let { if (now - it.from >= TEST_MS) test = null }
    return when {
      active(now).isNotEmpty() || (source == ORDERS && playing != null && waiting.any { !hushed(it.id, now) }) -> ORDERS
      test != null -> TEST
      queue.firstOrNull()?.first?.kind == Kind.NEW_ORDER -> queue.first().first.id
      signedOut && !hushed(SIGNED_OUT, now) -> SIGNED_OUT
      offline && !signedOut && settings.of(Kind.OFFLINE).on && !hushed(OFFLINE, now) -> OFFLINE
      now < quietUntil -> null
      else -> queue.firstOrNull()?.first?.id
    }
  }

  fun step(now: Long): Step {
    val next = find(now)
    if (next != source) { source = next; begin(now) }
    if (next == null) return Step.Idle
    val active = if (next == ORDERS) active(now) else emptyList()
    val fresh = active.filter { it.id !in rung }
    if (fresh.isNotEmpty()) { quietUntil = 0; begin(now) } // a second order starts the ring again at once
    // Two and five minutes are over: do not wait for the end of a long pause.
    else if (active.any { stage(it, now) > rung.getValue(it.id) }) dueAt = minOf(dueAt, now)
    if (playing != null) return Step.Playing
    if (now < dueAt) return Step.Wait(dueAt)
    return Step.Play(ring(next, active, fresh, now).also { playing = it })
  }

  private fun begin(now: Long) { playing = null; count = 0; since = now; dueAt = now }

  private fun ring(source: String, active: List<Order>, fresh: List<Order>, now: Long): Ring {
    fun make(kind: Kind, extra: Boolean = false, speech: Speech? = null, event: Event? = null): Ring {
      val s = settings.of(kind)
      return Ring(kind, s, if (extra || s.repeat == ONCE) 1f else GAIN[count.coerceAtMost(GAIN.size - 1)], extra, speech, event)
    }
    return when (source) {
      ORDERS -> {
        val stage = if (fresh.isNotEmpty()) 0 else active.maxOf { stage(it, now) }
        val entered = active.any { (rung[it.id] ?: 0) < stage(it, now) }
        active.forEach { rung[it.id] = if (it in fresh) 0 else stage(it, now) }
        val speech = when {
          stage > 0 -> if (settings.speakWaiting && (entered || count % 5 == 0)) Speech(Kind.WAITING, waiting = active.size, minutes = active.maxOf { age(it, now) / 60_000 }.toInt()) else null
          settings.speakOrders && count % 4 == 0 -> Speech(Kind.NEW_ORDER, (fresh.ifEmpty { active }).last())
          else -> null
        }
        make(kindAt(stage), stage > 0, speech)
      }
      TEST -> test!!.kind.let { kind ->
        make(kind, kind == Kind.WAITING, when {
          kind == Kind.WAITING -> if (settings.speakWaiting && count == 0) Speech(kind, waiting = 1, minutes = 2) else null
          settings.speakOrders && count == 0 -> Speech(kind, TEST_ORDER, TEST_ORDER.number)
          else -> null
        })
      }
      SIGNED_OUT -> make(Kind.SIGNED_OUT, speech = if ((settings.speakOrders || settings.speakWaiting) && count % 4 == 0) Speech(Kind.SIGNED_OUT) else null)
      OFFLINE -> make(Kind.OFFLINE, speech = if (settings.speakOrders) Speech(Kind.OFFLINE) else null)
      else -> queue.first().first.let { e -> make(e.kind, speech = if (settings.speakOrders && count == 0) Speech(e.kind, number = e.number) else null, event = e) }
    }
  }

  /** The sound has ended by itself. */
  fun finished(now: Long) {
    val ring = playing ?: return
    ring.event?.let { heard += it.id }
    playing = null
    count++
    val once = ring.settings.repeat == ONCE
    val pause = ring.settings.repeat * 1000L
    dueAt = when (source) {
      ORDERS -> {
        val stage = waiting.maxOfOrNull { stage(it, now) } ?: 0
        now + when { once -> 0; stage == 2 -> 0; stage == 1 -> minOf(pause, LOUDER_PAUSE_MS); else -> pause }
      }
      // A closed kitchen without a network must not howl the whole night.
      OFFLINE, SIGNED_OUT -> if (once) Long.MAX_VALUE else if (now - since < STATE_RING_MS) now + pause else now + STATE_PAUSE_MS
      TEST -> if (once) Long.MAX_VALUE else now + pause
      else -> {
        // Of an order that was accepted by itself the server says it rings once.
        if (once || ring.kind == Kind.NEW_ORDER || now - since + pause > EVENT_RING_MS) { queue.removeAll { it.first.id == source }; now } else now + pause
      }
    }
  }

  // ── What is shown ─────────────────────────────────────────────────────────
  /** What the page over the lock screen is about, also between two rings and after an order that rings only once. */
  fun shown(now: Long): Kind? = when {
    waiting.any { !hushed(it.id, now) } -> Kind.NEW_ORDER
    source == TEST -> test?.kind
    source == SIGNED_OUT -> Kind.SIGNED_OUT
    source == OFFLINE -> Kind.OFFLINE
    queue.firstOrNull()?.let { it.first.id == source && it.first.kind == Kind.NEW_ORDER } == true -> Kind.NEW_ORDER
    else -> null
  }
  /** The orders on that page. */
  fun shownOrders(now: Long): List<Order> = waiting.filter { !hushed(it.id, now) }.ifEmpty {
    if (source == TEST && test.let { it?.kind == Kind.NEW_ORDER || it?.kind == Kind.WAITING }) listOf(TEST_ORDER.copy(placedAt = serverTime + now - serverTimeAt)) else emptyList()
  }
  /** An order that was accepted by itself has only its number. */
  fun shownNumber(): String? = queue.firstOrNull()?.first?.takeIf { it.id == source && it.kind == Kind.NEW_ORDER }?.number

  companion object {
    private const val ORDERS = "orders"
    private const val TEST = "test"
    private const val OFFLINE = "offline"
    private const val SIGNED_OUT = "signedOut"
    const val LOUDER_AFTER_MS = 2 * 60_000L
    const val LOUDEST_AFTER_MS = 5 * 60_000L
    private const val LOUDER_PAUSE_MS = 1_000L
    const val TEST_MS = 20_000L
    private const val EVENT_RING_MS = 60_000L
    private const val EVENT_KEEP_MS = 10 * 60_000L
    private const val STATE_RING_MS = 2 * 60_000L
    private const val STATE_PAUSE_MS = 5 * 60_000L
    /** Louder from the second ring on. */
    private val GAIN = floatArrayOf(0.7f, 0.85f, 1f)
    private val URGENT = listOf(Kind.NEW_ORDER, Kind.CANCELLED, Kind.LATE, Kind.CHANGED, Kind.RIDER_ARRIVED)
    val TEST_ORDER = Order("test", "TEST-42", "DELIVERY", 5, 0, "")
  }
}

/** No good answer for a minute: orders may come in that nobody hears. */
class OfflineWatch(private var lastOk: Long) {
  fun ok(now: Long) { lastOk = now }
  fun offline(now: Long) = now - lastOk >= LIMIT_MS
  companion object { const val LIMIT_MS = 60_000L }
}

/** What the server's refusals mean. One or two can be a hiccup of its database. */
class RefusalWatch {
  private var refused = 0
  private var renewed = false
  enum class Act { AGAIN, RENEW, SIGNED_OUT }
  fun ok() { refused = 0; renewed = false }
  fun refused(status: Int): Act {
    if (++refused < 3) return Act.AGAIN
    return if (status == 401 && !renewed) Act.RENEW else Act.SIGNED_OUT
  }
  /** The saved login has given a new session. When that one is refused too, it is over. */
  fun renewed() { refused = 0; renewed = true }
}

/**
 * Raises the alarm volume for a ring and puts the old one back exactly once. The old one is written down before the
 * change, so a kill in between loses nothing.
 */
class VolumeKeeper(private val load: () -> Saved?, private val save: (Saved?) -> Unit) {
  data class Saved(val old: Int, val set: Int)
  val held get() = load() != null
  val old get() = load()?.old

  /** The level to set, or null when it is right already. */
  fun raise(current: Int, target: Int): Int? {
    val saved = load()
    if (saved?.set != target) save(Saved(saved?.old ?: current, target))
    return target.takeIf { it != current }
  }
  fun release(current: Int): Int? {
    val saved = load() ?: return null
    save(null)
    return saved.old.takeIf { it != current }
  }
  /** After a kill: only when nobody has changed the volume by hand since. */
  fun recover(current: Int): Int? {
    val saved = load() ?: return null
    save(null)
    return saved.old.takeIf { current == saved.set && it != current }
  }
}
