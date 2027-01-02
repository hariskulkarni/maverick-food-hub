package com.flavrly.kitchenalarm

import java.io.File
import java.io.InputStream
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class OwnSoundsTest {
  @get:Rule val folder = TemporaryFolder()
  private var saved = emptyList<OwnSound>()
  private val sounds by lazy { OwnSounds(folder.root, { saved }) { saved = it } }
  private fun part(text: String) = File(folder.root, "part").apply { writeText(text) }
  private fun file(id: String) = OwnSounds.file(folder.root, id)

  @Test fun copiesAndNamesWhatWasChosen() {
    val to = File(folder.root, "part")
    assertEquals(OwnSounds.Copy.Good(30), OwnSounds.copy("song".byteInputStream(), to) { 240 }) // 30 seconds of it are played
    val a = sounds.add(to, " My song.mp3 ", 30)!!
    assertEquals(OwnSound("own-1", "My song.mp3", 30), a)
    assertArrayEquals("song".toByteArray(), file(a.id).readBytes())
    assertFalse(to.exists())
    assertEquals("own-2", sounds.add(part("b"), "", 1)!!.id)
    assertTrue(OwnSounds.isOwn("own-2") && !OwnSounds.isOwn("own-../x") && !OwnSounds.isOwn("owner"))
  }

  @Test fun refusesWhatIsTooBigOrCannotBePlayed() {
    val endless = object : InputStream() { override fun read() = 1; override fun read(b: ByteArray, off: Int, len: Int) = len }
    assertEquals(OwnSounds.Copy.Refused("tooBig"), OwnSounds.copy(endless, part("")) { 1 })
    assertTrue(part("").length() <= OwnSounds.MAX_BYTES)
    assertEquals(OwnSounds.Copy.Refused("unreadable"), OwnSounds.copy("text".byteInputStream(), part("")) { null })
    assertEquals(emptyList<OwnSound>(), saved)
  }

  @Test fun aFileThatEndsEarlyIsDamaged() {
    assertTrue(OwnSounds.brokeOff(500, 6_000))
    assertFalse(OwnSounds.brokeOff(5_900, 6_000) || OwnSounds.brokeOff(3_000, 6_000) || OwnSounds.brokeOff(900, 1_000))
  }

  @Test fun onlyCopiesThatAreUsedStay() {
    saved = listOf(OwnSound(OwnSounds.FIRST, "Old", 5)) // of version 1.0.0
    file(OwnSounds.FIRST).writeText("old")
    val a = sounds.add(part("a"), "a", 1)!!
    val b = sounds.add(part("b"), "b", 1)!!
    val s = AlarmSettings().change(mapOf("events" to mapOf("newOrder" to mapOf("sound" to a.id), "late" to mapOf("sound" to a.id), "changed" to mapOf("sound" to "own"))))
    sounds.keep(s.ownSounds)
    assertEquals(listOf("own", a.id), saved.map { it.id })
    assertFalse(file(b.id).exists())
    val without = s.without(a.id)
    assertEquals(listOf("classic", "horn"), listOf(Kind.NEW_ORDER, Kind.LATE).map { without.of(it).sound })
    sounds.keep(without.ownSounds)
    assertFalse(file(a.id).exists())
    assertTrue(file(OwnSounds.FIRST).exists())
  }
}
