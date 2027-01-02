package com.flavrly.kitchenalarm

/** What can ring. `id` is the name in JavaScript. */
enum class Kind(val id: String) {
  NEW_ORDER("newOrder"), WAITING("waiting"), CANCELLED("cancelled"), RIDER_ARRIVED("riderArrived"), CHANGED("changed"), LATE("late"), OFFLINE("offline"),
  /** Rings with the sound of OFFLINE, but always and loud. */
  SIGNED_OUT("signedOut");

  /** An order is lost when nobody hears these: never silent, and never quieter than VOLUME_FLOOR. */
  val vital get() = this == NEW_ORDER || this == WAITING || this == OFFLINE
  val quietest get() = if (vital) VOLUME_FLOOR else 10

  companion object {
    fun of(id: Any?) = entries.firstOrNull { it.id == id }
  }
}

const val ONCE = -1
private val REPEATS = setOf(ONCE, 0, 3, 5, 10, 15)

const val VOLUME_FLOOR = 50
private val VIBRATIONS = setOf("off", "normal", "strong")

/** `volume`: percent. `repeat`: seconds between two rings, or ONCE. */
data class EventSettings(val on: Boolean, val sound: String, val volume: Int, val repeat: Int, val vibrate: String = "normal") {
  fun change(c: Map<*, *>, quietest: Int) = EventSettings(
    on = c["on"] as? Boolean ?: on,
    sound = (c["sound"] as? String)?.takeIf { it in AlarmSettings.BUILT_IN || OwnSounds.isOwn(it) } ?: sound,
    volume = ((c["volume"] as? Number)?.toInt() ?: volume).coerceIn(quietest, 100),
    repeat = (if (c["repeat"] == "once") ONCE else (c["repeat"] as? Number)?.toInt())?.takeIf { it in REPEATS } ?: repeat,
    vibrate = (c["vibrate"] as? String)?.takeIf { it in VIBRATIONS } ?: vibrate,
  )
  fun toMap() = mapOf("on" to on, "sound" to sound, "volume" to volume, "repeat" to if (repeat == ONCE) "once" else repeat, "vibrate" to vibrate)
}

/** All choices of this tablet. A missing or broken value always falls back, so it can never silence an order. */
data class AlarmSettings(
  val followRestaurant: Boolean = true,
  val events: Map<Kind, EventSettings> = DEFAULT_EVENTS,
  val boost: String = "loud",
  val output: String = "both",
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
    // Version 1.0.0 had one switch for all.
    val noVibration = if (c["vibrate"] == false) mapOf("vibrate" to "off") else emptyMap()
    return AlarmSettings(
      followRestaurant = follow ?: (followRestaurant && changes.isNullOrEmpty()),
      events = if (follow == true) DEFAULT_EVENTS.mapValues { (kind, e) -> e.copy(vibrate = events.getValue(kind).vibrate) }
        else events.mapValues { (kind, e) -> e.change(noVibration + ((changes?.get(kind.id) as? Map<*, *>) ?: emptyMap<String, Any?>()), kind.quietest) },
      boost = (c["boost"] as? String)?.takeIf { it in BOOSTS } ?: boost,
      output = (c["output"] as? String)?.takeIf { it in OUTPUTS } ?: output,
      flashScreen = c["flashScreen"] as? Boolean ?: flashScreen,
      flashLight = c["flashLight"] as? Boolean ?: flashLight,
      speakOrders = c["speakOrders"] as? Boolean ?: speakOrders,
      speakWaiting = c["speakWaiting"] as? Boolean ?: speakWaiting,
      speechLang = (c["speechLang"] as? String)?.takeIf { it in LANGS } ?: speechLang,
    )
  }

  /** What a person chooses on this tablet: a vital sound can be switched on, but not off. One that is off already stays so. */
  fun choose(c: Map<*, *>): AlarmSettings = change(c).let { new ->
    new.copy(events = new.events.mapValues { (kind, e) -> if (kind.vital && !e.on && events.getValue(kind).on) e.copy(on = true) else e })
  }
  /** The own sound `id` is gone: its events ring with their standard sound. */
  fun without(id: String) = copy(events = events.mapValues { (kind, e) -> if (e.sound == id) e.copy(sound = DEFAULT_EVENTS.getValue(kind).sound) else e })
  val ownSounds get() = events.values.map { it.sound }.filter(OwnSounds::isOwn).toSet()

  /** With the restaurant's kitchen settings (apps/web/src/lib/kitchen-settings.ts), as long as nobody chose sounds here. */
  fun withRestaurant(sounds: Map<*, *>?): AlarmSettings {
    if (!followRestaurant || sounds == null) return this
    val volume = sounds["volume"]
    return copy(events = events.mapValues { (kind, e) ->
      val own = sounds[kind.id] as? Map<*, *>
      e.change(mapOf("volume" to volume) + (own?.let { mapOf("on" to it["on"], "sound" to it["tone"], "repeat" to it["repeat"]) } ?: emptyMap()), kind.quietest)
    })
  }

  fun toMap() = mapOf(
    "followRestaurant" to followRestaurant, "events" to events.entries.associate { it.key.id to it.value.toMap() },
    "boost" to boost, "output" to output, "flashScreen" to flashScreen, "flashLight" to flashLight,
    "speakOrders" to speakOrders, "speakWaiting" to speakWaiting, "speechLang" to speechLang,
  )

  companion object {
    /** In the order in which they are offered. The first five have the names of the website's sounds. */
    val BUILT_IN = listOf("classic", "bell", "chime", "beep", "alarm", "doubleBell", "schoolBell", "siren", "buzzer", "horn", "marimba", "phone", "whistle", "arcade", "gong", "sonar", "cuckoo", "trumpet", "knock", "falling")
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
