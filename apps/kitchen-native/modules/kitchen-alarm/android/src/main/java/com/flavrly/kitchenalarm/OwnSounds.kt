package com.flavrly.kitchenalarm

import java.io.File
import java.io.InputStream

/** `seconds`: what is played of it. */
data class OwnSound(val id: String, val name: String, val seconds: Int)

/**
 * The sounds a person has chosen, copied into the private storage of the app: they go on when the file is moved, and
 * the alarm can play them without the app. No Android in here, so that plain unit tests cover it.
 */
class OwnSounds(private val dir: File, private val load: () -> List<OwnSound>, private val save: (List<OwnSound>) -> Unit) {
  val all get() = load()

  /** `part`: a copy that has passed the check. Null when it cannot be stored. */
  fun add(part: File, name: String, seconds: Int): OwnSound? {
    val id = "$PREFIX${(all.mapNotNull { it.id.removePrefix(PREFIX).toIntOrNull() }.maxOrNull() ?: 0) + 1}"
    if (!part.renameTo(file(dir, id))) return null
    return OwnSound(id, name.trim().take(80).ifEmpty { "?" }, seconds).also { save(all + it) }
  }

  /** Deletes every copy that no event rings with. */
  fun keep(used: Set<String>) {
    val (stay, go) = all.partition { it.id in used }
    if (go.isEmpty()) return
    save(stay)
    go.forEach { file(dir, it.id).delete() }
  }

  sealed interface Copy {
    data class Good(val seconds: Int) : Copy
    /** The name is the one of index.ts. */
    data class Refused(val why: String) : Copy
  }

  companion object {
    /** `playable`: its seconds, or null when Android cannot play the file. */
    fun copy(from: InputStream, to: File, playable: (File) -> Int?): Copy {
      var total = 0L
      to.outputStream().use { out ->
        val buffer = ByteArray(64 * 1024)
        while (true) {
          val n = from.read(buffer)
          if (n < 0) break
          total += n
          if (total > MAX_BYTES) return Copy.Refused("tooBig")
          out.write(buffer, 0, n)
        }
      }
      return playable(to)?.let { Copy.Good(it.coerceIn(1, MAX_SECONDS)) } ?: Copy.Refused("unreadable")
    }

    /** A quarter: the length of an MP3 can be an estimate. */
    fun brokeOff(playedMs: Long, lengthMs: Int) = playedMs * 4 < lengthMs

    const val MAX_BYTES = 10L * 1024 * 1024
    const val MAX_SECONDS = 30
    private const val PREFIX = "own-"
    /** The only one that version 1.0.0 knew. */
    const val FIRST = "own"
    private val ID = Regex("own(-\\d{1,9})?")
    fun isOwn(id: String) = ID.matches(id)
    fun file(dir: File, id: String) = File(dir, if (id == FIRST) "kitchen_own_sound" else "kitchen_sound_$id")
  }
}
