package com.flavrly.orderwatch

/** One line of GET /api/app/admin/alerts. `key` is the same as in a push about it. */
data class WatchAlert(
  val key: String,
  val kind: String,
  val path: String,
  val code: String? = null,
  val amount: Double? = null,
  val items: Int? = null,
  val people: Int? = null,
  val branch: String? = null,
  val at: String? = null,
  val repeatSec: Int? = null,
)

/** The decisions of the order watch, without Android, so that a plain unit test covers them. */
object WatchLogic {
  const val POLL_MS = 12_000L
  private const val KEEP_MS = 25 * 3_600_000L
  private val BACKOFF_MS = longArrayOf(POLL_MS, 15_000, 30_000, 60_000, 120_000)

  /** Time to the next question after this many failed ones in a row. */
  fun delayMs(failures: Int) = BACKOFF_MS[failures.coerceIn(0, BACKOFF_MS.size - 1)]

  /** What alerts now: new keys, and repeating ones whose time has come. `seen`: key to the time it last alerted. */
  fun due(feed: List<WatchAlert>, seen: Map<String, Long>, off: Set<String>, now: Long) = feed.filter { a ->
    val last = seen[a.key]
    a.kind !in off && (last == null || (a.repeatSec != null && now - last >= a.repeatSec * 1000L))
  }

  /**
   * `seen` for the next round. Kinds that are switched off count as seen, so switching them on rings for nothing old.
   * A booking is in the feed only once, so its key stays for longer than the server can send it again.
   */
  fun remember(feed: List<WatchAlert>, seen: Map<String, Long>, due: List<WatchAlert>, now: Long): Map<String, Long> {
    val rang = due.map { it.key }.toSet()
    val kept = seen.filter { (key, at) -> key.startsWith("booking-") && now - at < KEEP_MS }
    return kept + feed.associate { it.key to (if (it.key in rang) now else seen[it.key] ?: now) }
  }
}
