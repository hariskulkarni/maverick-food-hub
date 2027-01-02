package com.flavrly.kitchenalarm

/** What can ring. `id` is the name in JavaScript. */
enum class Kind(val id: String) {
  NEW_ORDER("newOrder"), WAITING("waiting"), CANCELLED("cancelled"), RIDER_ARRIVED("riderArrived"), CHANGED("changed"), LATE("late"), OFFLINE("offline"),
  /** Rings with the sound of OFFLINE, but always and loud. */
  SIGNED_OUT("signedOut");

  companion object {
    fun of(id: Any?) = entries.firstOrNull { it.id == id }
  }
}

const val ONCE = -1
private val REPEATS = setOf(ONCE, 0, 3, 5, 10, 15)

/** `volume`: percent. `repeat`: seconds between two rings, or ONCE. */
data class EventSettings(val on: Boolean, val sound: String, val volume: Int, val repeat: Int) {
  fun change(c: Map<*, *>, sounds: Set<String>) = EventSettings(
    on = c["on"] as? Boolean ?: on,
    sound = (c["sound"] as? String)?.takeIf { it in sounds } ?: sound,
    volume = (c["volume"] as? Number)?.toInt()?.coerceIn(10, 100) ?: volume,
    repeat = (if (c["repeat"] == "once") ONCE else (c["repeat"] as? Number)?.toInt())?.takeIf { it in REPEATS } ?: repeat,
  )
  fun toMap() = mapOf("on" to on, "sound" to sound, "volume" to volume, "repeat" to if (repeat == ONCE) "once" else repeat)
}

/** All choices of this tablet. A missing or broken value always falls back, so it can never silence an order. */
data class AlarmSettings(
  val followRestaurant: Boolean = true,
  val events: Map<Kind, EventSettings> = DEFAULT_EVENTS,
  val boost: String = "loud",
  val output: String = "both",
  val vibrate: Boolean = true,
  val flashScreen: Boolean = false,
  val flashLight: Boolean = false,
  val speakOrders: Boolean = false,
  val speakWaiting: Boolean = true,
  val speechLang: String = "en",
) {
  /** Signed out, no order can ring at all: that is never silent or quiet, whatever is chosen for a lost connection. */
  fun of(kind: Kind) = if (kind != Kind.SIGNED_OUT) events.getValue(kind)
    else events.getValue(Kind.OFFLINE).let { it.copy(on = true, volume = 100, repeat = if (it.repeat == ONCE) 15 else it.repeat) }

  fun change(c: Map<*, *>): AlarmSettings {
    val changes = c["events"] as? Map<*, *>
    val follow = c["followRestaurant"] as? Boolean
    return AlarmSettings(
      followRestaurant = follow ?: (followRestaurant && changes.isNullOrEmpty()),
      events = if (follow == true) DEFAULT_EVENTS else events.mapValues { (kind, e) -> (changes?.get(kind.id) as? Map<*, *>)?.let { e.change(it, SOUND_IDS) } ?: e },
      boost = (c["boost"] as? String)?.takeIf { it in BOOSTS } ?: boost,
      output = (c["output"] as? String)?.takeIf { it in OUTPUTS } ?: output,
      vibrate = c["vibrate"] as? Boolean ?: vibrate,
      flashScreen = c["flashScreen"] as? Boolean ?: flashScreen,
      flashLight = c["flashLight"] as? Boolean ?: flashLight,
      speakOrders = c["speakOrders"] as? Boolean ?: speakOrders,
      speakWaiting = c["speakWaiting"] as? Boolean ?: speakWaiting,
      speechLang = (c["speechLang"] as? String)?.takeIf { it in LANGS } ?: speechLang,
    )
  }

  /** With the restaurant's kitchen settings (apps/web/src/lib/kitchen-settings.ts), as long as nobody chose sounds here. */
  fun withRestaurant(sounds: Map<*, *>?): AlarmSettings {
    if (!followRestaurant || sounds == null) return this
    val volume = sounds["volume"]
    return copy(events = events.mapValues { (kind, e) ->
      val own = sounds[kind.id] as? Map<*, *>
      e.change(mapOf("volume" to volume) + (own?.let { mapOf("on" to it["on"], "sound" to it["tone"], "repeat" to it["repeat"]) } ?: emptyMap()), SOUND_IDS)
    })
  }

  fun toMap() = mapOf(
    "followRestaurant" to followRestaurant, "events" to events.entries.associate { it.key.id to it.value.toMap() },
    "boost" to boost, "output" to output, "vibrate" to vibrate, "flashScreen" to flashScreen, "flashLight" to flashLight,
    "speakOrders" to speakOrders, "speakWaiting" to speakWaiting, "speechLang" to speechLang,
  )

  companion object {
    const val OWN = "own"
    /** In the order in which they are offered. The first five have the names of the website's sounds. */
    val BUILT_IN = listOf("classic", "bell", "chime", "beep", "alarm", "doubleBell", "schoolBell", "siren", "buzzer", "horn", "marimba", "phone", "whistle", "arcade")
    private val SOUND_IDS = BUILT_IN.toSet() + OWN
    private val BOOSTS = setOf("off", "loud", "extra")
    private val OUTPUTS = setOf("both", "speaker", "connected")
    val LANGS = setOf("en", "te", "hi")
    val DEFAULT_EVENTS = mapOf(
      Kind.NEW_ORDER to EventSettings(true, "classic", 100, 3),
      Kind.WAITING to EventSettings(true, "alarm", 100, 3),
      Kind.CANCELLED to EventSettings(true, "buzzer", 100, ONCE),
      Kind.RIDER_ARRIVED to EventSettings(true, "chime", 80, ONCE),
      Kind.CHANGED to EventSettings(true, "doubleBell", 100, ONCE),
      Kind.LATE to EventSettings(true, "horn", 100, ONCE),
      Kind.OFFLINE to EventSettings(true, "siren", 100, 15),
    )
  }
}
