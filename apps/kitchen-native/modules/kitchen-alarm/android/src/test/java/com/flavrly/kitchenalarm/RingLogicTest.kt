package com.flavrly.kitchenalarm

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class RingLogicTest {
  private val server = 1_800_000_000_000L
  private val logic = RingLogic()
  private fun order(id: String) = Order(id, "ORD-$id", "DELIVERY", 3, server, "Main")
  private fun event(id: String, kind: Kind, at: Long = server) = Event(id, kind, "ORD-$id", at)
  /** What the server says at device time `now`. */
  private fun answer(now: Long, orders: List<String> = emptyList(), vararg events: Event) = logic.answer(now, server + now, orders.map(::order), events.toList())
  private fun change(kind: Kind, vararg c: Pair<String, Any?>) { logic.settings = logic.settings.change(mapOf("events" to mapOf(kind.id to mapOf(*c)))) }
  private fun play(now: Long): Ring = (logic.step(now) as Step.Play).ring
  /** Plays all that is due until `end`, each sound 1 second long. Answers with the time and kind of each ring. */
  private fun rings(from: Long, end: Long): List<Pair<Long, Ring>> {
    val out = ArrayList<Pair<Long, Ring>>()
    var now = from
    while (now < end) {
      when (val s = logic.step(now)) {
        is Step.Play -> { out += now to s.ring; now += 1_000; logic.finished(now) }
        else -> now += 500
      }
    }
    return out
  }

  // ── Ring schedule ─────────────────────────────────────────────────────────
  @Test fun ringsAtOnceWithThePauseAndLouderFromTheSecondRing() {
    answer(0, listOf("a"))
    val r = rings(0, 13_000)
    assertEquals(listOf(0L, 4_000L, 8_000L, 12_000L), r.map { it.first })
    assertEquals(listOf(0.7f, 0.85f, 1f, 1f), r.map { it.second.gain })
    assertTrue(r.all { it.second.kind == Kind.NEW_ORDER && !it.second.extra })
  }

  @Test fun stopsInTheMiddleOfASoundWhenTheOrderIsAnsweredAnywhere() {
    answer(0, listOf("a"))
    play(0)
    assertEquals(Step.Playing, logic.step(300))
    answer(500)
    assertEquals(Step.Idle, logic.step(500))
    logic.finished(600) // the late end of that sound changes nothing
    assertEquals(Step.Idle, logic.step(10_000))
    assertNull(logic.shown(10_000))
  }

  @Test fun aSecondOrderStartsTheRingAgainAtOnce() {
    answer(0, listOf("a"))
    play(0)
    logic.finished(1_000)
    assertEquals(Step.Wait(4_000), logic.step(1_500))
    answer(2_000, listOf("a", "b"))
    assertEquals(0.7f, play(2_000).gain)
    answer(2_500, listOf("a", "b", "c")) // also while it sounds
    assertEquals(Kind.NEW_ORDER, play(2_500).kind)
    answer(2_600, listOf("b", "c")) // one answered: the others go on
    assertEquals(Step.Playing, logic.step(2_600))
  }

  @Test fun onceRingsOnceForEachOrderAndStaysOnTheScreen() {
    change(Kind.NEW_ORDER, "repeat" to "once")
    answer(0, listOf("a"))
    play(0)
    assertEquals(Step.Playing, logic.step(500))
    logic.finished(1_000)
    assertEquals(Step.Idle, logic.step(1_000))
    assertEquals(Kind.NEW_ORDER, logic.shown(1_000))
    answer(5_000, listOf("a", "b"))
    assertEquals(1f, play(5_000).gain)
    logic.finished(6_000)
    assertEquals(Step.Idle, logic.step(7_000))
    assertEquals(Kind.WAITING, play(120_000).kind) // but it is not forgotten
  }

  @Test fun withoutPause() {
    change(Kind.NEW_ORDER, "repeat" to 0)
    answer(0, listOf("a"))
    assertEquals(listOf(0L, 1_000L, 2_000L), rings(0, 3_000).map { it.first })
  }

  // ── Escalation ────────────────────────────────────────────────────────────
  @Test fun louderAndFasterAfterTwoAndFiveMinutes() {
    change(Kind.NEW_ORDER, "repeat" to 15)
    answer(0, listOf("a"))
    val r = rings(0, 310_000)
    val first = r.first { it.second.extra }
    assertTrue(first.first in 120_000L..121_000L) // not at the end of the 15 seconds
    assertEquals(Kind.WAITING, first.second.kind)
    assertEquals(Speech(Kind.WAITING, waiting = 1, minutes = 2), first.second.speech)
    val between = r.map { it.first }.filter { it in 130_000L..290_000L }.zipWithNext { a, b -> b - a }
    assertEquals(setOf(2_000L), between.toSet())
    assertEquals(setOf(1_000L), r.map { it.first }.filter { it > 302_000 }.zipWithNext { a, b -> b - a }.toSet())
    assertTrue(r.any { it.first in 300_000L..302_000L && it.second.speech?.minutes == 5 })
    assertTrue(r.filter { it.first >= 120_000 }.all { it.second.gain == 1f })
  }

  @Test fun withoutTheWaitingSoundTheOrderSoundGoesOn() {
    change(Kind.WAITING, "on" to false)
    answer(0, listOf("a"))
    rings(0, 119_000)
    assertEquals(Kind.NEW_ORDER, rings(125_000, 130_000).first().second.kind)
  }

  @Test fun aNewOrderIsHeardAsNewBesideAnOldOne() {
    answer(0, listOf("a"))
    rings(0, 130_000)
    answer(130_000, listOf("a", "b"))
    assertEquals(Kind.NEW_ORDER, play(130_000).kind)
    logic.finished(131_000)
    assertEquals(Kind.WAITING, rings(131_000, 135_000).first().second.kind)
  }

  @Test fun escalationSurvivesAKillAndAnotherClock() {
    logic.firstSeen = mapOf("a" to server - 180_000, "gone" to server)
    logic.answer(77, server, listOf(order("a")), emptyList()) // the device has just started
    assertEquals(mapOf("a" to server - 180_000), logic.firstSeen)
    assertEquals(180_000, logic.age(order("a"), 77))
    assertEquals(Kind.WAITING, rings(77, 5_000)[1].second.kind)
  }

  // ── Queue ─────────────────────────────────────────────────────────────────
  @Test fun theNewOrderWinsAndTheOthersFollow() {
    answer(0, emptyList(), event("r", Kind.RIDER_ARRIVED), event("c", Kind.CANCELLED))
    assertEquals("c", play(0).event?.id) // the more important one
    answer(300, listOf("a"))
    assertEquals(Kind.NEW_ORDER, play(300).kind)
    logic.finished(1_300)
    answer(2_000)
    assertEquals(listOf("c", "r"), rings(2_000, 20_000).map { it.second.event?.id })
  }

  @Test fun anEventRingsOnceAlsoWhenItComesTwice() {
    val c = event("c", Kind.CANCELLED)
    answer(0, emptyList(), c)
    assertEquals(1, rings(0, 10_000).size)
    answer(10_000, emptyList(), c)
    assertEquals(Step.Idle, logic.step(10_000))
    answer(11_000, emptyList(), event("old", Kind.CANCELLED, server - 11 * 60_000))
    assertEquals(Step.Idle, logic.step(11_000))
  }

  @Test fun anEventRingsOnceAlsoAfterARestartAndIsNotLostBefore() {
    val n = event("n", Kind.NEW_ORDER)
    answer(0, emptyList(), n)
    play(0)
    assertTrue(logic.owesEvent) // killed here it must come again
    assertEquals(emptyList<String>(), logic.doneEvents)
    logic.finished(1_000)
    assertFalse(logic.owesEvent)
    val restarted = RingLogic().apply { doneEvents = logic.doneEvents }
    restarted.answer(5, server + 2_000, emptyList(), listOf(n))
    assertEquals(Step.Idle, restarted.step(5))
  }

  @Test fun signedOutIsLoudEvenWhenTheOfflineSoundIsOff() {
    change(Kind.OFFLINE, "on" to false, "volume" to 10, "repeat" to "once")
    logic.offline = true
    assertEquals(Step.Idle, logic.step(0))
    logic.signedOut = true
    val r = rings(0, 60_000)
    assertTrue(r.size >= 3 && r.all { it.second.kind == Kind.SIGNED_OUT && it.second.settings.volume == 100 })
    assertEquals(Kind.SIGNED_OUT, r.first().second.speech?.kind)
  }

  @Test fun anEventThatRepeatsEndsAfterAMinute() {
    change(Kind.LATE, "repeat" to 10)
    answer(0, emptyList(), event("l", Kind.LATE))
    assertEquals(6, rings(0, 300_000).size)
  }

  @Test fun anOrderThatWasAcceptedByItselfRingsOnceAndEndsTheSilence() {
    answer(0, listOf("a"))
    logic.quiet(0, 60_000)
    answer(1_000, listOf("a"), event("n", Kind.NEW_ORDER))
    assertEquals(Kind.NEW_ORDER, play(1_000).kind)
    val alone = RingLogic()
    alone.answer(0, server, emptyList(), listOf(event("n", Kind.NEW_ORDER)))
    assertTrue(alone.step(0) is Step.Play)
    assertEquals("ORD-n", alone.shownNumber())
    alone.finished(1_000)
    assertEquals(Step.Idle, alone.step(1_000))
  }

  // ── Quiet minute ──────────────────────────────────────────────────────────
  @Test fun quietForAMinuteButNotForANewOrder() {
    answer(0, listOf("a"))
    play(0)
    logic.quiet(1_000, 60_000)
    assertEquals(Step.Idle, logic.step(1_000))
    assertNull(logic.shown(1_000))
    assertEquals(60_000, logic.quietLeft(1_000))
    assertEquals(Step.Idle, logic.step(60_900))
    assertTrue(logic.step(61_000) is Step.Play)
    logic.quiet(62_000, 60_000)
    answer(63_000, listOf("a", "b"))
    assertTrue(logic.step(63_000) is Step.Play)
    assertEquals(0, logic.quietLeft(63_000))
  }

  // ── Offline, signed out, test ─────────────────────────────────────────────
  @Test fun offlineAfterAMinuteAndNotTheWholeNight() {
    val watch = OfflineWatch(1_000)
    assertFalse(watch.offline(60_999))
    assertTrue(watch.offline(61_000))
    watch.ok(61_500)
    assertFalse(watch.offline(70_000))
    logic.offline = true
    val r = rings(0, 3_600_000)
    assertTrue(r.all { it.second.kind == Kind.OFFLINE })
    assertTrue(r.count { it.first < 120_000 } >= 7)
    assertTrue(r.count { it.first > 130_000 } in 10..12) // every five minutes
    logic.offline = false
    assertEquals(Step.Idle, logic.step(3_600_000))
  }

  @Test fun anOrderThatWaitsGoesOnWithoutANetwork() {
    answer(0, listOf("a"))
    logic.offline = true
    assertEquals(Kind.NEW_ORDER, play(70_000).kind)
  }

  @Test fun refusalsAreBelievedAfterThree() {
    val w = RefusalWatch()
    assertEquals(List(2) { RefusalWatch.Act.AGAIN } + RefusalWatch.Act.RENEW, List(3) { w.refused(401) })
    w.renewed()
    assertEquals(RefusalWatch.Act.SIGNED_OUT, List(3) { w.refused(401) }.last()) // once only
    w.ok()
    assertEquals(RefusalWatch.Act.SIGNED_OUT, List(3) { w.refused(403) }.last())
  }

  @Test fun aTestRingsLikeTheRealThingAndGivesWayToIt() {
    logic.test(0, Kind.NEW_ORDER)
    assertEquals(Kind.NEW_ORDER, play(0).kind)
    assertEquals("TEST-42", logic.shownOrders(0).single().number)
    assertTrue(logic.testing)
    logic.test(500, Kind.OFFLINE)
    assertEquals(Kind.OFFLINE, play(500).kind)
    answer(1_000, listOf("a"))
    assertEquals(Kind.NEW_ORDER, play(1_000).kind)
    assertFalse(logic.testing)
    answer(2_000)
    logic.test(2_000, Kind.CANCELLED)
    play(2_000)
    assertEquals(Step.Idle, logic.step(2_000 + RingLogic.TEST_MS))
  }

  @Test fun nothingOfTheLastAccountStays() {
    answer(0, listOf("a"), event("c", Kind.CANCELLED))
    play(0)
    logic.clear()
    assertEquals(Step.Idle, logic.step(1))
  }

  // ── Speaking and settings ─────────────────────────────────────────────────
  @Test fun speaksOnlyWhenAsked() {
    answer(0, listOf("a"))
    assertNull(play(0).speech)
    logic.settings = logic.settings.change(mapOf("speakOrders" to true))
    answer(1_000, listOf("a", "b"))
    assertEquals("b", play(1_000).speech?.order?.id)
  }

  @Test fun aBrokenChoiceNeverSilencesAnOrder() {
    val s = AlarmSettings().change(mapOf("boost" to "x", "events" to mapOf("newOrder" to mapOf("volume" to 0, "sound" to "gone", "repeat" to 7, "on" to null))))
    assertEquals(EventSettings(true, "classic", VOLUME_FLOOR, 3), s.of(Kind.NEW_ORDER))
    assertEquals("loud", s.boost)
    assertEquals(s, AlarmSettings().change(s.toMap()))
  }

  @Test fun followsTheRestaurantUntilASoundIsChosenHere() {
    val restaurant = mapOf("volume" to 70, "newOrder" to mapOf("on" to true, "tone" to "bell", "repeat" to "once"), "cancelled" to mapOf("on" to false, "tone" to "beep"))
    val s = AlarmSettings().change(mapOf("flashScreen" to true)).withRestaurant(restaurant)
    assertEquals(EventSettings(true, "bell", 70, ONCE), s.of(Kind.NEW_ORDER))
    assertFalse(s.of(Kind.CANCELLED).on)
    val own = s.change(mapOf("events" to mapOf("newOrder" to mapOf("sound" to "siren"))))
    assertFalse(own.followRestaurant)
    assertEquals(own, own.withRestaurant(mapOf("volume" to 10)))
    assertTrue(own.change(mapOf("followRestaurant" to true)).withRestaurant(restaurant).of(Kind.NEW_ORDER).sound == "bell")
  }

  @Test fun vitalSoundsAreNeverSwitchedOffHereNorTooQuiet() {
    fun all(vararg c: Pair<String, Any?>) = mapOf("events" to Kind.entries.associate { it.id to mapOf(*c) })
    val s = AlarmSettings().choose(all("on" to false, "volume" to 10))
    for (kind in AlarmSettings.DEFAULT_EVENTS.keys) {
      assertEquals(kind.id, kind.vital, s.of(kind).on)
      assertEquals(kind.id, if (kind.vital) VOLUME_FLOOR else 10, s.of(kind).volume)
    }
    assertEquals(VOLUME_FLOOR, AlarmSettings().withRestaurant(mapOf("volume" to 20)).of(Kind.NEW_ORDER).volume)
  }

  @Test fun theChoicesOfVersionOneAreCarriedOver() {
    val old = mapOf("followRestaurant" to false, "vibrate" to false, "boost" to "extra", "events" to mapOf(
      "newOrder" to mapOf("on" to false, "sound" to "own", "volume" to 80, "repeat" to 5), "late" to mapOf("on" to true, "sound" to "gone", "volume" to 30, "repeat" to "once")))
    val s = AlarmSettings().change(old)
    assertEquals(EventSettings(false, "own", 80, 5, "off"), s.of(Kind.NEW_ORDER)) // the red warning stays until somebody switches it on
    assertEquals(EventSettings(true, "horn", 30, ONCE, "off"), s.of(Kind.LATE))
    assertTrue(s.events.values.all { it.vibrate == "off" })
    assertEquals(setOf("own"), s.ownSounds)
    assertFalse(s.choose(mapOf("boost" to "off")).of(Kind.NEW_ORDER).on)
    assertTrue(s.choose(mapOf("events" to mapOf("newOrder" to mapOf("on" to true)))).of(Kind.NEW_ORDER).on)
    assertEquals(s, AlarmSettings().change(s.toMap()))
    assertTrue(AlarmSettings().change(mapOf("vibrate" to true)).events.values.all { it.vibrate == "normal" })
  }

  @Test fun eachEventRingsWithItsOwnChoice() {
    val sounds = AlarmSettings.BUILT_IN.takeLast(Kind.entries.size)
    for ((i, kind) in AlarmSettings.DEFAULT_EVENTS.keys.withIndex()) change(kind, "sound" to sounds[i], "volume" to 60 + i, "vibrate" to "strong", "on" to true)
    for ((i, kind) in AlarmSettings.DEFAULT_EVENTS.keys.withIndex()) {
      logic.test(0, kind)
      assertEquals(EventSettings(true, sounds[i], 60 + i, AlarmSettings.DEFAULT_EVENTS.getValue(kind).repeat, "strong"), play(0).settings)
      logic.endTest()
      logic.step(0)
    }
    assertEquals("the standard sounds differ", 7, AlarmSettings.DEFAULT_EVENTS.values.map { it.sound }.toSet().size)
  }

  // ── Volume ────────────────────────────────────────────────────────────────
  private var saved: VolumeKeeper.Saved? = null
  private fun keeper() = VolumeKeeper({ saved }, { saved = it })

  @Test fun theOldVolumeComesBackExactlyOnce() {
    val v = keeper()
    assertEquals(7, v.raise(2, 7))
    assertNull(v.raise(7, 7))
    assertEquals(7, v.raise(3, 7)) // turned down while it rang: up again, and 2 stays the old one
    assertEquals(5, v.raise(7, 5)) // another event
    assertEquals(2, v.release(5))
    assertNull(v.release(5))
  }

  @Test fun theOldVolumeComesBackAfterAKill() {
    keeper().raise(2, 7)
    assertNotNull(saved)
    assertEquals(2, keeper().recover(7))
    assertNull(keeper().recover(7))
    keeper().raise(2, 7)
    assertNull(keeper().recover(4)) // somebody has set it by hand since
    keeper().raise(2, 7)
    assertNull(keeper().recover(2)) // killed before the change
    assertNull(saved)
  }
}
