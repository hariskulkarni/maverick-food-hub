package com.flavrly.orderalarm

import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.abs
import kotlin.math.pow

const val MAX_LEVEL = 5

/** What a rider can give a sound of its own. No Android in this file: it is tested in src/test. */
enum class Event(val key: String, /** Alarm volume; otherwise the notification volume. */ val alarm: Boolean, val standard: Choice, val minLevel: Int = 1) {
  NEW("new", true, Choice("alarm", MAX_LEVEL, Choice.STRONG), minLevel = 3),
  CHANGED("changed", false, Choice("chime", MAX_LEVEL, Choice.NORMAL)),
  CANCELLED("cancelled", true, Choice("falling", MAX_LEVEL, Choice.STRONG)),
  MESSAGES("messages", false, Choice("ping", 4, Choice.NORMAL));

  val canBeSilent get() = this != NEW

  /** A saved or asked-for choice, made valid: a new order is never silent and never below its smallest loudness. */
  fun valid(c: Choice) = Choice(
    if (c.sound in BUILT_IN || c.own != null || (c.sound == SILENT && canBeSilent)) c.sound else standard.sound,
    c.level.coerceIn(minLevel, MAX_LEVEL), c.vibration.coerceIn(Choice.OFF, Choice.STRONG), c.name.replace('\n', ' ').take(80),
  )

  /** One repetition; a new order repeats it with its sound. */
  fun pattern(vibration: Int): LongArray? = when {
    vibration == Choice.OFF -> null
    !alarm -> if (vibration == Choice.STRONG) longArrayOf(0, 500, 200, 500, 200, 700) else longArrayOf(0, 250, 200, 250)
    vibration == Choice.STRONG -> longArrayOf(0, 800, 300, 800, 300, 1200, 600)
    else -> longArrayOf(0, 400, 400, 400, 800)
  }

  /** One channel for each choice: Android never changes the sound of a channel that exists. Version 1.4.0 named the loudest ones `orders_…`. */
  fun channel(c: Choice) =
    if (this == NEW && c.sound in OLD && c.level == MAX_LEVEL && c.vibration == Choice.STRONG) "orders_${c.sound}"
    else "sound_${key}_${c.sound.replace(':', '_')}_${c.level}_${c.vibration}"

  companion object {
    const val SILENT = "silent"
    /** The sounds of version 1.4.0. */
    val OLD = listOf("alarm", "bell", "siren")
    val BUILT_IN = OLD + listOf("chime", "falling", "ping", "beeps", "horn")
    fun of(key: String) = entries.first { it.key == key }

    /** `kind` and `event` of a push. An older server sends no `event`: then an assignment push counts as a new order, as before. */
    fun ofPush(kind: String?, event: String?) = when (kind) {
      "assigned" -> when (event) { "cancelled" -> CANCELLED; "reassigned" -> CHANGED; else -> NEW }
      "order:new", "batch:invitation" -> NEW
      "message", "ticket" -> MESSAGES
      else -> CHANGED
    }
  }
}

/** `sound`: a built-in name, "silent", or "own:<id>" for a copy of the rider's own sound, which `name` describes. */
data class Choice(val sound: String, val level: Int, val vibration: Int, val name: String = "") {
  val own get() = sound.removePrefix("own:").takeIf { it != sound && it.isNotEmpty() && it.all(Char::isLetterOrDigit) }
  fun save() = "$sound\n$level\n$vibration\n$name"

  companion object {
    const val OFF = 0
    const val NORMAL = 1
    const val STRONG = 2
    fun read(text: String?): Choice? = text?.split("\n")?.takeIf { it.size == 4 }?.let { (sound, level, vibration, name) ->
      Choice(sound, level.toIntOrNull() ?: return null, vibration.toIntOrNull() ?: return null, name)
    }
  }
}

/** The same order arrives by push and by the app's own look at the server: only the first one may sound. */
class Sounded(private val ms: Long = 120_000) {
  private val at = HashMap<String, Long>()
  /** True the first time for this order. */
  @Synchronized fun first(key: String, now: Long): Boolean {
    at.values.removeAll { now - it > ms }
    return at.put(key, at[key] ?: now) == null
  }
}

/** The rider's own sounds are kept as plain 16-bit mono WAV: every phone plays that, and the loudness is in the samples. */
object Wav {
  private const val HEAD = 44

  fun write(samples: ShortArray, rate: Int): ByteArray = ByteBuffer.allocate(HEAD + samples.size * 2).order(ByteOrder.LITTLE_ENDIAN).apply {
    put("RIFF".toByteArray()).putInt(36 + samples.size * 2).put("WAVEfmt ".toByteArray())
    putInt(16).putShort(1).putShort(1).putInt(rate).putInt(rate * 2).putShort(2).putShort(16)
    put("data".toByteArray()).putInt(samples.size * 2)
    samples.forEach { putShort(it) }
  }.array()

  /** Steps of 5 dB, as scripts/make-sounds.mjs does for the built-in sounds. */
  fun quieter(wav: ByteArray, level: Int): ByteArray {
    val share = 10.0.pow(-5.0 * (MAX_LEVEL - level) / 20)
    val out = ByteBuffer.wrap(wav.copyOf()).order(ByteOrder.LITTLE_ENDIAN)
    for (i in HEAD until wav.size - 1 step 2) out.putShort(i, (out.getShort(i) * share).toInt().toShort())
    return out.array()
  }

  /** Whole, not cut off or overwritten: `head` is the start of a file of `length` bytes. */
  fun whole(head: ByteArray, length: Long): Boolean {
    if (head.size < HEAD || length <= HEAD || String(head, 0, 4, Charsets.ISO_8859_1) != "RIFF" || String(head, 36, 4, Charsets.ISO_8859_1) != "data") return false
    return ByteBuffer.wrap(head).order(ByteOrder.LITTLE_ENDIAN).getInt(40) + HEAD.toLong() == length
  }

  /** Its loudest moment at full strength, so that a quiet recording cannot go below what the steps promise. */
  fun full(samples: ShortArray): ShortArray {
    val peak = samples.maxOfOrNull { abs(it.toInt()) }?.takeIf { it > 0 } ?: return samples
    return ShortArray(samples.size) { (samples[it] * 32767L / peak).toInt().toShort() }
  }

  /** Nothing to hear in it. A very quiet recording still passes: the rider tests it with Play. */
  fun empty(samples: ShortArray) = samples.none { abs(it.toInt()) > 300 }
}
