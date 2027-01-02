/**
 * Active delivery — the multi-step hand-off state machine.
 *
 * The backend's `reach-restaurant` / `reach-customer` calls only stamp markers
 * in the assignment's `notes` field (status stays ACCEPTED / PICKED_UP), so we
 * derive the current sub-step from status + notes together:
 *
 *   PENDING                                  → accept
 *   ACCEPTED, no  [reached-restaurant]        → to_restaurant
 *   ACCEPTED, has [reached-restaurant]        → at_restaurant
 *   PICKED_UP, no  [reached-customer]         → to_customer
 *   PICKED_UP, has [reached-customer]         → at_customer
 *   PICKED_UP, order CUSTOMER_UNREACHABLE     → unreachable (support alerted;
 *                                               hand-over with code still allowed)
 *   PICKED_UP, order DELIVERY_OTP_FAILED      → locked (too many wrong codes)
 *   PICKED_UP, order closed by support        → closed
 *   DELIVERED                                 → delivered
 *
 * Full-screen (pushed over the tab bar) so the rider stays focused on the job.
 */
import { useState, useEffect, useCallback, useRef, type ComponentRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  TextInput,
  ActivityIndicator,
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter, Redirect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import { useNoBugPicture } from '../../lib/bug-log';
import { api, ApiError, type Assignment, type FailReason } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useRiderLocation } from '../../lib/use-rider-location';
import { DeliveryMap } from '../../components/delivery-map';
import { PlaceSearch } from '../../components/place-search';
import { GuidanceView } from '../../components/guidance-view';
import { RouteCard } from '../../components/route-card';
import { DropTools } from '../../components/drop-tools';
import { dispatch } from '../../lib/api-dispatch';
import { SuccessCelebration } from '../../components/success-celebration';
import { SosButton } from '../../components/sos-button';
import { CollectOnlineCard } from '../../components/collect-online-card';
import { orderHold } from '../../lib/order-hold';
import { useFoundPlace } from '../../lib/use-found-place';
import { silenceOrder } from '../../lib/order-watch';
import { clearSavedRoute, useRiderRoute } from '../../lib/use-rider-route';
import { useDeliveryTracking } from '../../lib/delivery-tracking';
import { BackgroundLocationBanner } from '../../components/background-location-banner';
import { useMaskedCall } from '../../lib/use-masked-call';
import { rupees } from '../../lib/money';
import { colors, spacing, radius, font, shadow } from '../../lib/theme';

type Step =
  | 'accept'
  | 'to_restaurant'
  | 'at_restaurant'
  | 'to_customer'
  | 'at_customer'
  | 'unreachable'
  | 'locked'
  | 'closed'
  | 'delivered';

/** How often an open delivery asks the server if it is still this rider's. */
const CHECK_MS = 20_000;

const MILESTONES = ['Reach restaurant', 'Pick up order', 'Reach customer', 'Hand over'];

function deriveStep(a: Assignment): Step {
  if (a.status === 'DELIVERED') return 'delivered';
  if (a.status === 'PENDING') return 'accept';
  const hold = orderHold(a);
  if (hold) return hold;
  const notes = a.notes ?? '';
  if (a.status === 'PICKED_UP') {
    return notes.includes('[reached-customer') ? 'at_customer' : 'to_customer';
  }
  // ACCEPTED
  return notes.includes('[reached-restaurant') ? 'at_restaurant' : 'to_restaurant';
}

function milestoneIndex(step: Step): number {
  switch (step) {
    case 'accept':
    case 'to_restaurant':
      return 0;
    case 'at_restaurant':
      return 1;
    case 'to_customer':
      return 2;
    case 'at_customer':
    case 'unreachable':
    case 'locked':
    case 'closed':
      return 3;
    case 'delivered':
      return 4;
  }
}

type Waypoint = {
  coords: { lat: number; lng: number } | null;
  label: string;
  /** Address text — a navigation label, or the search query when coords are missing. */
  address: string | null;
};

/**
 * The next place the rider is heading for, given the current step:
 * the restaurant for the accept/to_restaurant/at_restaurant steps (shown on a
 * fresh offer too, so the rider can preview the pickup), the customer for the
 * to_customer/at_customer steps.
 */
function nextWaypoint(a: Assignment, step: Step): Waypoint | null {
  const o = a.order;
  if (step === 'accept' || step === 'to_restaurant' || step === 'at_restaurant') {
    const b = o.branch;
    return {
      label: 'pickup',
      coords:
        b && b.latitude != null && b.longitude != null
          ? { lat: b.latitude, lng: b.longitude }
          : null,
      address: b
        ? [b.restaurantName ?? b.name, b.line1, b.city].filter(Boolean).join(', ')
        : null,
    };
  }
  if (step === 'to_customer' || step === 'at_customer' || step === 'unreachable' || step === 'locked') {
    const ad = o.address;
    return {
      label: 'customer',
      coords:
        ad && ad.latitude != null && ad.longitude != null
          ? { lat: ad.latitude, lng: ad.longitude }
          : null,
      address: ad ? [ad.line1, ad.line2, ad.city].filter(Boolean).join(', ') : null,
    };
  }
  return null;
}

// ─── Sub-components ──────────────────────────────────────────────────────────

function Stepper({ activeIndex }: { activeIndex: number }) {
  return (
    <View style={styles.stepper}>
      {MILESTONES.map((label, i) => {
        const done = i < activeIndex;
        const current = i === activeIndex;
        return (
          <View key={label} style={styles.stepRow} accessible accessibilityState={{ selected: current, checked: done }}>
            <View style={styles.stepRail}>
              <View
                style={[
                  styles.stepDot,
                  done && styles.stepDotDone,
                  current && styles.stepDotCurrent,
                ]}
              >
                {done ? (
                  <Ionicons name="checkmark" size={12} color={colors.white} />
                ) : (
                  <Text style={[styles.stepNum, current && styles.stepNumCurrent]}>
                    {i + 1}
                  </Text>
                )}
              </View>
              {i < MILESTONES.length - 1 ? (
                <View style={[styles.stepLine, done && styles.stepLineDone]} />
              ) : null}
            </View>
            <Text
              style={[
                styles.stepLabel,
                done && styles.stepLabelDone,
                current && styles.stepLabelCurrent,
              ]}
            >
              {label}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

function RouteBlock({
  a,
  calling,
  onCall,
}: {
  a: Assignment;
  calling: boolean;
  onCall: () => void;
}) {
  const o = a.order;
  const drop = o.address
    ? [o.address.line1, o.address.line2, o.address.city].filter(Boolean).join(', ')
    : 'Customer address';
  // Masked calling: the app only ever gets "+91 ******12"; the call itself is
  // bridged by the server so neither side sees the other's number.
  const canCall = a.status === 'ACCEPTED' || a.status === 'PICKED_UP';

  return (
    <View style={styles.card}>
      <View style={styles.routeNode}>
        <View style={[styles.routeDot, { backgroundColor: colors.primary }]} />
        <View style={styles.routeBody}>
          <Text style={styles.routeLabel}>PICKUP</Text>
          <Text style={styles.routeValue}>
            {o.branch?.restaurantName ?? o.branch?.name ?? 'Restaurant'}
          </Text>
          {o.branch?.restaurantName && o.branch?.name ? (
            <Text translate="no" style={styles.routeSub}>{o.branch.name}</Text>
          ) : null}
        </View>
      </View>
      <View style={styles.routeConnector} />
      <View style={styles.routeNode}>
        <View style={[styles.routeDot, { backgroundColor: colors.success }]} />
        <View style={styles.routeBody}>
          <Text style={styles.routeLabel}>DROP</Text>
          <Text style={styles.routeValue} selectable>{drop}</Text>
          {o.address?.floor ? (
            <Text style={styles.routeSub}>Floor / flat: {o.address.floor}</Text>
          ) : null}
          {o.address?.landmark ? (
            <Text style={styles.routeSub}>Landmark: {o.address.landmark}</Text>
          ) : null}
          {o.address?.instructions ? (
            <Text style={[styles.routeSub, { fontWeight: font.weight.medium, color: colors.text }]}>
              Note: {o.address.instructions}
            </Text>
          ) : null}
          {o.customer?.name || o.customer?.maskedPhone ? (
            <Text style={styles.routeSub}>
              {[o.customer?.name, o.customer?.maskedPhone].filter(Boolean).join(' · ')}
            </Text>
          ) : null}
        </View>
      </View>
      {o.address ? <DropTools address={drop} pin={{ lat: o.address.latitude, lng: o.address.longitude }} /> : null}
      {canCall ? (
        <Pressable
          style={[styles.callCustomerBtn, calling && styles.callCustomerBtnBusy]}
          onPress={onCall}
          disabled={calling}
          accessibilityRole="button"
          accessibilityLabel="Call customer. Flavrly rings your phone first and keeps both numbers private."
          accessibilityState={{ busy: calling, disabled: calling }}
        >
          {calling ? (
            <ActivityIndicator size="small" color={colors.primaryText} />
          ) : (
            <Ionicons name="call" size={18} color={colors.primaryText} />
          )}
          <View style={{ flex: 1 }}>
            <Text style={styles.callCustomerText}>{calling ? 'Connecting…' : 'Call customer'}</Text>
            <Text style={styles.callCustomerHint}>
              We ring your phone, then connect you. Numbers stay private.
            </Text>
          </View>
        </Pressable>
      ) : null}
    </View>
  );
}

// ─── Screen ──────────────────────────────────────────────────────────────────

export default function DeliveryScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { token, loading: authLoading } = useAuth();
  const router = useRouter();

  const [assignment, setAssignment] = useState<Assignment | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [acting, setActing] = useState(false);
  const [delivered, setDelivered] = useState(false);
  const [otp, setOtp] = useState('');
  useNoBugPicture(otp.length > 0);
  const [otpError, setOtpError] = useState<string | null>(null);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const otpInput = useRef<ComponentRef<typeof TextInput>>(null);
  /** The code box inside its card, and the card inside the page. */
  const otpY = useRef(0);
  const otpCardY = useRef(0);
  // The server refused the code for good, also when the order itself could not take the locked state.
  const [codeLocked, setCodeLocked] = useState(false);
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  // "Customer unreachable" note sheet.
  const [unreachOpen, setUnreachOpen] = useState(false);
  const [unreachNote, setUnreachNote] = useState('');
  // `toPlace`: the rider asked for the way to the searched place instead of the next stop.
  const { found: foundPlace, routing: toPlace, setRouting: setToPlace, pick: pickPlace, mark: markPlace } = useFoundPlace();
  const [unreachError, setUnreachError] = useState<string | null>(null);
  // "Can't complete this delivery" sheet.
  const [failOpen, setFailOpen] = useState(false);
  const [failReason, setFailReason] = useState<FailReason | null>(null);
  const [failNote, setFailNote] = useState('');
  const [failError, setFailError] = useState<string | null>(null);
  const openUnreachSheet = useCallback(() => {
    setUnreachError(null);
    setUnreachOpen(true);
  }, []);
  // Masked "Call customer". If calling isn't possible, offer the existing
  // "Customer unreachable" flow — but only at the door, where it is allowed.
  const maskedCall = useMaskedCall(
    assignment?.id ?? null,
    assignment && deriveStep(assignment) === 'at_customer' ? openUnreachSheet : undefined
  );

  /** The code of a confirm that got no answer: the delivery may be finished. */
  const unsureCode = useRef<string | null>(null);
  const onScreen = useRef(false);

  /** The delivery as the server has it, null when it is no longer this rider's, undefined without an answer. */
  const load = useCallback(async (): Promise<Assignment | null | undefined> => {
    try {
      const list = await api.assignments();
      const found = list.find((a) => a.id === id);
      if (!found && unsureCode.current) {
        // Gone after a confirm without an answer: delivered or cancelled? Asking again never pays twice.
        try {
          await api.deliver(id, unsureCode.current);
          void clearSavedRoute(id);
          setDelivered(true);
          return null;
        } catch (e) {
          if (e instanceof ApiError && e.status === 0) throw e;
        }
      }
      setLoadError(false);
      if (found) {
        onScreen.current = true;
        setAssignment(found);
        setNotFound(false);
        return found;
      }
      if (onScreen.current) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      onScreen.current = false;
      setNotFound(true);
      return null;
    } catch {
      // A lost signal must not take a running delivery off the screen.
      setLoadError(true);
      return undefined;
    }
  }, [id]);

  useEffect(() => {
    (async () => {
      await load();
      setLoading(false);
    })();
  }, [load]);
  useEffect(() => silenceOrder(id), [id]); // the rider is looking at it

  // Stream GPS while this delivery is live — feeds the in-app map and the
  // customer / admin trackers. Stops automatically once delivered.
  const { position: riderPos, permissionDenied } = useRiderLocation({
    orderId: assignment?.orderId ?? null,
    enabled:
      !!assignment &&
      !delivered &&
      !notFound &&
      assignment.status !== 'DELIVERED' &&
      orderHold(assignment) !== 'closed',
  });

  // The road route to the next stop, or to the searched place.
  const place = toPlace ? foundPlace : null;
  const stop = assignment && !delivered ? nextWaypoint(assignment, deriveStep(assignment)) : null;
  const goal = place ? { label: place.label, coords: { lat: place.lat, lng: place.lng }, address: place.label } : stop;
  const route = useRiderRoute({
    routeKey: place ? `place:${place.lat},${place.lng}` : assignment && stop ? `${assignment.id}:${stop.label}` : null,
    position: riderPos,
    to: goal?.coords ?? null,
    fetchRoute: (from) => (place ? dispatch.routeTo(from, place) : dispatch.riderRoute(assignment!.id, from)),
  });

  // Background tracking (keeps streaming while the rider is in Google Maps or
  // the phone is locked) from acceptance until delivered / closed. Shows the
  // prominent disclosure before asking for background permission.
  const tracking = useDeliveryTracking({
    orderId: assignment?.orderId ?? null,
    active:
      !!assignment &&
      !delivered &&
      !notFound &&
      (assignment.status === 'ACCEPTED' || assignment.status === 'PICKED_UP') &&
      orderHold(assignment) !== 'closed',
  });

  // Support or the restaurant can cancel the order or give it to another rider
  // at any time; the rider must see that without touching the screen.
  const running = !!assignment && !delivered && !notFound && !acting;
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => {
      void load();
    }, CHECK_MS);
    return () => clearInterval(t);
  }, [running, load]);

  // Auth guard (this screen lives outside the (app) group's guard).
  if (authLoading) return null;
  if (!token) return <Redirect href="/login" />;

  // ── Action runners ────────────────────────────────────────────────────────
  async function runStep(fn: () => Promise<unknown>) {
    if (acting || !assignment) return;
    const before = deriveStep(assignment);
    setActing(true);
    try {
      await fn();
      await load();
    } catch (e) {
      // The screen may be behind, or the step was saved and only the answer got lost.
      const now = await load();
      const noAnswer = e instanceof ApiError && e.status === 0;
      if (noAnswer && now !== undefined && (!now || deriveStep(now) !== before)) return;
      Alert.alert('Could not update', e instanceof ApiError ? e.message : 'Please try again.');
    } finally {
      setActing(false);
    }
  }

  async function confirmDelivery() {
    if (acting || !assignment) return;
    // Defence in depth — the input already filters non-digits on change, but
    // do it again here so paste, autofill, or screen-reader hand-off can't
    // sneak in a hidden char (NBSP, BOM, autofill bullet) the keyboard
    // missed. Whatever the rider thought they typed, this is what we send.
    const clean = otp.replace(/\D+/g, '');
    if (clean.length < 4) {
      setOtpError('Enter the 4-digit code the customer gives you.');
      // The code box is far below the map: without this the button seems to do nothing.
      const show = () => scroll.current?.scrollTo({ y: Math.max(0, otpCardY.current + otpY.current - 160) });
      show();
      // Once more with the keyboard open: only then is there room to scroll that far.
      const once = Keyboard.addListener('keyboardDidShow', () => {
        once.remove();
        setTimeout(show, 100);
      });
      otpInput.current?.focus();
      return;
    }
    setActing(true);
    setOtpError(null);
    try {
      // The server makes a repeat confirm idempotent (it answers
      // alreadyDelivered and never pays twice), so a lost response on a weak
      // network is safe to retry. Retry network-level failures twice with a
      // short backoff before asking the rider to tap again.
      let lastErr: unknown = null;
      const started = Date.now();
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          await api.deliver(assignment.id, clean);
          lastErr = null;
          break;
        } catch (err) {
          lastErr = err;
          if (!(err instanceof ApiError && err.status === 0) || attempt === 2 || Date.now() - started > 15_000) break;
          await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
        }
      }
      if (lastErr) throw lastErr;
      void clearSavedRoute(assignment.id);
      setDelivered(true);
    } catch (e) {
      unsureCode.current = e instanceof ApiError && e.status === 0 ? clean : null;
      if (e instanceof ApiError && e.status === 0) {
        setOtpError(
          "Couldn't reach Flavrly. Check your connection and tap Confirm again — you won't be paid twice."
        );
      } else if (e instanceof ApiError && (e.status === 409 || e.status === 429)) {
        // 409: order no longer deliverable (cancelled / closed). 429: too many
        // wrong codes — both carry rider-facing copy from the server.
        const body = e.body as { message?: string; reason?: string } | null;
        if (body?.reason === 'too-many-attempts') setCodeLocked(true);
        setOtpError(body && typeof body.message === 'string' && body.message ? body.message : e.message);
        if (e.status === 409) await load();
      } else if (e instanceof ApiError && e.status === 400) {
        // Backend now returns { reason, message } — show its message verbatim
        // when present so wrong-length / mismatch / missing-expected each
        // surface their own copy.
        const body = e.body as { message?: string; reason?: string } | null;
        const msg =
          body && typeof body.message === 'string' && body.message.length > 0
            ? body.message
            : 'That code is incorrect. Ask the customer to read it again.';
        setOtpError(msg);
      } else {
        Alert.alert('Could not confirm', e instanceof ApiError ? e.message : 'Please try again.');
      }
    } finally {
      setActing(false);
    }
  }

  /**
   * Step 1 of "Customer unreachable": make sure the rider has tried calling.
   * Calling doesn't advance the flow — the rider comes back and taps again.
   */
  function startUnreachable() {
    if (acting || !assignment) return;
    Alert.alert(
      'Call the customer first',
      'Try calling the customer (and knock / ring the bell) before reporting them unreachable.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Call customer', onPress: maskedCall.confirmAndCall },
        { text: "I've already called", onPress: openUnreachSheet },
      ]
    );
  }

  /** Step 2 → 3: confirm, then report. Keeps the sheet + note open on failure. */
  function confirmUnreachable() {
    Alert.alert(
      'Report customer unreachable?',
      'Flavrly support will be alerted and this order will be put on hold until they contact you.',
      [
        { text: 'Back', style: 'cancel' },
        { text: 'Alert support', style: 'destructive', onPress: submitUnreachable },
      ]
    );
  }

  async function submitUnreachable() {
    if (acting || !assignment) return;
    setActing(true);
    setUnreachError(null);
    try {
      await api.customerUnreachable(assignment.id, unreachNote.trim() || undefined);
      setUnreachOpen(false);
      setUnreachNote('');
      await load();
    } catch (e) {
      // Already reported (only the answer got lost), or the order moved on.
      const now = await load();
      if (now && deriveStep(now) !== 'at_customer') {
        setUnreachOpen(false);
        setUnreachNote('');
      } else if (e instanceof ApiError && e.status === 0) {
        setUnreachError('No answer from Flavrly. Support may not know yet. Check your connection and try again.');
      } else {
        setUnreachError(e instanceof ApiError ? e.message : 'Could not alert support. Please try again.');
      }
    } finally {
      setActing(false);
    }
  }

  async function submitFail() {
    if (acting || !assignment || !failReason) return;
    const note = failNote.trim();
    if (failReason === 'OTHER' && note.length < 5) {
      setFailError('Tell support what happened (at least 5 characters).');
      return;
    }
    setActing(true);
    setFailError(null);
    try {
      await api.failAssignment(assignment.id, failReason, note || undefined);
      setFailOpen(false);
      void clearSavedRoute(assignment.id);
      router.replace('/');
    } catch (e) {
      // Saved after all (only the answer got lost), or the order moved on.
      const now = await load();
      if (now && deriveStep(now) === 'closed') setFailOpen(false);
      else if (e instanceof ApiError && e.status === 0) {
        setFailError('No answer from Flavrly. It may not be saved yet. Check your connection and try again.');
      } else {
        setFailError(e instanceof ApiError ? e.message : 'Could not report this. Please try again.');
      }
    } finally {
      setActing(false);
    }
  }

  function confirmFail() {
    if (!failReason) {
      setFailError('Pick a reason first.');
      return;
    }
    const afterPickup = assignment?.status === 'PICKED_UP';
    Alert.alert(
      afterPickup ? 'Mark delivery as failed?' : 'Give up this pickup?',
      afterPickup
        ? 'This ends the delivery and alerts Flavrly support. Only do this if you really cannot deliver.'
        : 'The order goes back to other riders and you are freed for new orders.',
      [
        { text: 'Back', style: 'cancel' },
        { text: afterPickup ? 'Mark failed' : 'Give up pickup', style: 'destructive', onPress: submitFail },
      ]
    );
  }

  async function capturePhoto() {
    if (uploadingPhoto || !assignment) return;
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert(
        'Camera permission needed',
        'Enable camera access in Settings to attach a proof-of-delivery photo.'
      );
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      quality: 0.6,
      allowsEditing: false,
    });
    if (result.canceled || !result.assets[0]) return;
    const uri = result.assets[0].uri;
    setUploadingPhoto(true);
    try {
      await api.uploadDeliveryPhoto(assignment.id, uri);
      setPhotoUri(uri);
    } catch (e) {
      Alert.alert('Upload failed', e instanceof ApiError ? e.message : 'Please try again.');
    } finally {
      setUploadingPhoto(false);
    }
  }

  // ── Render states ─────────────────────────────────────────────────────────
  if (loading) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.center}>
          <ActivityIndicator size="large" accessibilityLabel="Loading" color={colors.primaryText} />
        </View>
      </SafeAreaView>
    );
  }

  if (delivered) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.center}>
          <View style={{ width: 200, height: 160, marginBottom: spacing.lg }}>
            <SuccessCelebration visible />
          </View>
          <Text style={styles.successTitle}>Delivered!</Text>
          <Text style={styles.successBody}>
            Nice work. Your earnings have been added.
          </Text>
          <Pressable accessibilityRole="button"
            style={styles.primaryBtn}
            onPress={() => router.replace('/')}
          >
            <Text style={styles.primaryBtnText}>Back to home</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  if (notFound || !assignment) {
    const noSignal = !notFound && loadError;
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.center}>
          <Ionicons name="cube-outline" size={40} color={colors.textMuted} />
          <Text style={styles.successTitle}>{noSignal ? 'Could not load this delivery' : 'Not an active delivery'}</Text>
          <Text style={styles.successBody}>
            {noSignal ? 'Check your connection and try again.' : 'It was finished, cancelled or given to another rider. Stop and check Home before you ride on.'}
          </Text>
          {noSignal ? (
            <Pressable accessibilityRole="button" style={styles.primaryBtn} onPress={() => void load()}>
              <Text style={styles.primaryBtnText}>Try again</Text>
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="button"
            style={noSignal ? [styles.holdRefresh, { alignSelf: 'center' }] : styles.primaryBtn}
            onPress={() => router.replace('/')}
          >
            <Text style={noSignal ? styles.holdRefreshText : styles.primaryBtnText}>Back to home</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  const derived = deriveStep(assignment);
  const step = codeLocked && (derived === 'at_customer' || derived === 'unreachable') ? 'locked' : derived;
  const idx = milestoneIndex(step);
  const o = assignment.order;
  const itemCount = o.items.reduce((s, it) => s + (it.quantity ?? 1), 0);

  const target = { lat: goal?.coords?.lat, lng: goal?.coords?.lng, label: goal?.address };
  if (goal && route.guiding) return <GuidanceView route={route} label={goal.label} target={target} />;

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior="padding"
      >
        {/* Header */}
        <View style={styles.header}>
          <Pressable accessibilityRole="button" accessibilityLabel="Go back" onPress={() => router.back()} style={styles.backBtn}>
            <Ionicons name="chevron-back" size={26} color={colors.text} />
          </Pressable>
          <View style={styles.headerCenter}>
            <Text style={styles.headerCode}>{o.code}</Text>
            <Text maxFontSizeMultiplier={1.2} style={styles.headerSub}>
              {itemCount} item{itemCount === 1 ? '' : 's'} · {rupees(o.total)} · {o.paidOnline ? 'Paid online' : 'Cash: collect at the door'}
            </Text>
          </View>
          <View style={styles.earnPill}>
            <Text style={styles.earnText}>{rupees(assignment.earningsAmt)}</Text>
          </View>
        </View>

        <ScrollView ref={scroll} contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <PlaceSearch
            place={foundPlace}
            onPlace={pickPlace}
            rider={riderPos}
            onRoute={riderPos && !toPlace ? () => setToPlace(true) : undefined}
          />
          <DeliveryMap
            pickup={
              o.branch?.latitude != null && o.branch?.longitude != null
                ? { lat: o.branch.latitude, lng: o.branch.longitude }
                : null
            }
            drop={
              o.address?.latitude != null && o.address?.longitude != null
                ? { lat: o.address.latitude, lng: o.address.longitude }
                : null
            }
            rider={riderPos}
            found={foundPlace}
            line={route.track?.line}
            onward={route.onward?.line}
            onLongPress={markPlace}
          />
          {goal ? <RouteCard route={route} label={goal.label} target={target} /> : null}
          {place && stop ? (
            <Pressable style={styles.backToStop} onPress={() => setToPlace(false)} accessibilityRole="button">
              <Text style={styles.backToStopText}>Back to the route to the {stop.label}</Text>
            </Pressable>
          ) : null}
          {permissionDenied ? (
            <Text style={styles.permWarning}>
              Location permission is off — your live position won&apos;t show on the
              customer&apos;s tracker. Enable it in your phone&apos;s settings.
            </Text>
          ) : null}
          {step !== 'accept' ? (
            <BackgroundLocationBanner
              status={tracking.status}
              onEnable={tracking.openDisclosure}
              onOpenSettings={tracking.openSettings}
            />
          ) : null}
          <Stepper activeIndex={idx} />
          {/* JIT dispatch: the rider may be sent before the kitchen finishes.
              Show a friendly label instead of the raw order status. */}
          {(step === 'to_restaurant' || step === 'at_restaurant' || step === 'accept') &&
          (o.status === 'PREPARING' || o.status === 'ACCEPTED' || o.status === 'RECEIVED') ? (
            <View style={styles.notReady}>
              <Ionicons name="time-outline" size={16} color={colors.warningText} />
              <Text style={styles.notReadyText}>
                Being prepared — food not ready yet, head to the restaurant
              </Text>
            </View>
          ) : null}
          <RouteBlock a={assignment} calling={maskedCall.calling} onCall={maskedCall.confirmAndCall} />

          {o.customerNotes ? (
            <View style={styles.notesCard}>
              <Text style={styles.notesLabel}>CUSTOMER NOTE</Text>
              <Text translate="no" style={styles.notesText}>{o.customerNotes}</Text>
            </View>
          ) : null}

          {step === 'unreachable' ? (
            <View style={styles.holdCard}>
              <View style={styles.holdHead}>
                <Ionicons name="alert-circle" size={20} color={colors.warningText} />
                <Text style={styles.holdTitle}>Customer unreachable</Text>
              </View>
              <Text style={styles.holdBody}>
                This is now on the support team&apos;s list. Stay at the drop location with the
                order and check this screen for updates.
              </Text>
              <Text style={styles.holdBody}>
                If the customer turns up, hand over the order with their delivery code below.
              </Text>
              <Pressable accessibilityRole="button" style={styles.holdRefresh} onPress={() => runStep(async () => {})} disabled={acting}>
                <Ionicons name="refresh" size={16} color={colors.primaryText} />
                <Text style={styles.holdRefreshText}>Check for updates</Text>
              </Pressable>
            </View>
          ) : null}

          {step === 'locked' ? (
            <View style={styles.holdCard}>
              <View style={styles.holdHead}>
                <Ionicons name="lock-closed" size={20} color={colors.dangerText} />
                <Text style={styles.holdTitle}>Too many wrong codes</Text>
              </View>
              <Text style={styles.holdBody}>
                The code box is locked for this delivery. Keep the order with you and contact Flavrly support:
                they can finish it for you.
              </Text>
            </View>
          ) : null}

          {step === 'closed' ? (
            <View style={styles.holdCard}>
              <View style={styles.holdHead}>
                <Ionicons name="close-circle" size={20} color={colors.dangerText} />
                <Text style={styles.holdTitle}>Closed by Flavrly support</Text>
              </View>
              <Text style={styles.holdBody}>
                Support has closed this order without a hand-over. Follow the instructions
                support gave you for the food, or contact support from Help &amp; Support in your Profile.
              </Text>
            </View>
          ) : null}

          {/* At the door on a cash order: offer digital collection before the
              hand-over, so the rider isn't left holding cash the customer would
              rather pay by UPI. */}
          {step === 'at_customer' && !o.paidOnline ? (
            <CollectOnlineCard
              assignmentId={assignment.id}
              amount={Number(o.total)}
              onCollected={load}
            />
          ) : null}

          {/* Final step: OTP entry (also while on hold — the customer may turn up) */}
          {step === 'at_customer' || step === 'unreachable' ? (
            <View style={styles.otpBlock} onLayout={(e) => { otpCardY.current = e.nativeEvent.layout.y; }}>
              {/* Proof-of-delivery photo (optional) */}
              <Pressable accessibilityRole="button"
                style={styles.photoButton}
                  onPress={capturePhoto}
                  disabled={uploadingPhoto}
                  accessibilityState={{ busy: uploadingPhoto }}
              >
                {uploadingPhoto ? (
                  <ActivityIndicator color={colors.primaryText} />
                ) : photoUri ? (
                  <>
                    <Ionicons name="checkmark-circle" size={18} color={colors.successText} />
                    <Text style={styles.photoButtonText}>Proof photo attached — retake</Text>
                  </>
                ) : (
                  <>
                    <Ionicons name="camera-outline" size={18} color={colors.primaryText} />
                    <Text style={styles.photoButtonText}>Add proof-of-delivery photo</Text>
                  </>
                )}
              </Pressable>

              <Text style={styles.otpTitle}>Confirm hand-over</Text>
              {o.paidOnline ? null : (
                <Text style={styles.cashFirst}>Take {rupees(o.total)} in cash before you enter the code.</Text>
              )}
              <Text style={styles.otpHint}>
                Ask the customer for their delivery code and enter it below.
              </Text>
              {o.deliveryOtp ? (
                <View style={styles.demoHint}>
                  <Text style={styles.demoHintLabel}>DEMO MODE</Text>
                  <Text style={styles.demoHintText}>
                    The customer&apos;s code is{' '}
                    <Text style={styles.demoHintCode}>{o.deliveryOtp}</Text>
                  </Text>
                </View>
              ) : null}
              <TextInput
                ref={otpInput}
                onLayout={(e) => { otpY.current = e.nativeEvent.layout.y; }}
                style={[styles.otpInput, otpError ? styles.otpInputError : null]}
                value={otp}
                onChangeText={(t) => {
                  setOtp(t.replace(/[^0-9]/g, '').slice(0, 6));
                  if (otpError) setOtpError(null);
                }}
                placeholder="••••"
                  accessibilityLabel="Delivery code"
                placeholderTextColor={colors.textMuted}
                keyboardType="number-pad"
                maxLength={6}
              />
              {otpError ? <Text style={styles.otpErrorText} accessibilityRole="alert">{otpError}</Text> : null}

              {step === 'at_customer' ? (
                <Pressable accessibilityRole="button"
                  style={styles.unreachBtn}
                  onPress={startUnreachable}
                  disabled={acting}
                >
                  <Ionicons name="call-outline" size={18} color={colors.dangerText} />
                  <Text style={styles.unreachBtnText}>Customer unreachable</Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}

          {/* Escape hatch for a delivery that can't be completed — before or
              after pickup (vehicle breakdown, restaurant closed, wrong address…). */}
          {step === 'accept' ||
          step === 'to_restaurant' ||
          step === 'at_restaurant' ||
          step === 'to_customer' ||
          step === 'at_customer' ||
          step === 'unreachable' ||
          step === 'locked' ? (
            <Pressable accessibilityRole="button"
              style={styles.unreachBtn}
              onPress={() => {
                setFailError(null);
                setFailReason(null);
                setFailOpen(true);
              }}
              disabled={acting}
            >
              <Ionicons name="close-circle-outline" size={18} color={colors.dangerText} />
              <Text style={styles.unreachBtnText}>
                {step === 'accept'
                  ? 'Can\u2019t take this order'
                  : assignment.status === 'PICKED_UP' ? 'Can\u2019t deliver' : 'Can\u2019t do this pickup'}
              </Text>
            </Pressable>
          ) : null}
          {/* Apart from the buttons above: nobody should hit SOS by mistake. */}
          <View style={{ height: spacing.lg }} />
          <SosButton assignmentId={assignment.id} />
        </ScrollView>

        {/* Sticky action button */}
        <View style={styles.actionBar}>
          {loadError ? (
            <Text style={styles.staleNote} accessibilityLiveRegion="polite">
              No answer from Flavrly. What you see here may be old. We keep trying.
            </Text>
          ) : null}
          {step === 'accept' ? (
            <ActionButton
              label="Accept this delivery"
              acting={acting}
              onPress={() => runStep(() => api.acceptAssignment(assignment.id))}
            />
          ) : step === 'to_restaurant' ? (
            <ActionButton
              label="I've reached the restaurant"
              acting={acting}
              onPress={() => runStep(() => api.reachRestaurant(assignment.id))}
            />
          ) : step === 'at_restaurant' ? (
            <ActionButton
              label="I've picked up the order"
              acting={acting}
              onPress={() => runStep(() => api.pickup(assignment.id))}
            />
          ) : step === 'to_customer' ? (
            <ActionButton
              label="I've reached the customer"
              acting={acting}
              onPress={() => runStep(() => api.reachCustomer(assignment.id))}
            />
          ) : step === 'at_customer' || step === 'unreachable' ? (
            <ActionButton
              label="Confirm delivery"
              acting={acting}
              onPress={confirmDelivery}
            />
          ) : step === 'locked' ? (
            <ActionButton label="Contact support" acting={false} onPress={() => router.push('/support')} />
          ) : step === 'closed' ? (
            <ActionButton label="Back to home" acting={false} onPress={() => router.replace('/')} />
          ) : null}
        </View>

        {/* "Customer unreachable" — optional note, then confirm. */}
        <Modal
          visible={unreachOpen}
          transparent
          animationType="slide"
          onRequestClose={() => { if (!acting) setUnreachOpen(false); }}
        >
          <KeyboardAvoidingView
            style={styles.sheetBackdrop}
            behavior="padding"
          >
            <ScrollView style={styles.sheetScroll} contentContainerStyle={styles.sheet} keyboardShouldPersistTaps="handled">
              <Text style={styles.sheetTitle}>Customer unreachable</Text>
              <Text style={styles.sheetHint}>
                Add a note for support (optional) — e.g. how many times you called, gate
                locked, wrong address.
              </Text>
              <TextInput
                style={styles.sheetInput}
                value={unreachNote}
                onChangeText={(t) => setUnreachNote(t.slice(0, 500))}
                placeholder="Called 3 times, no answer. Gate is locked."
                placeholderTextColor={colors.textMuted}
                multiline
                maxLength={500}
                editable={!acting}
              />
              {unreachError ? <Text style={styles.otpErrorText} accessibilityRole="alert">{unreachError}</Text> : null}
              <View style={styles.sheetActions}>
                <Pressable accessibilityRole="button"
                  style={[styles.sheetBtn, styles.sheetBtnGhost]}
                  onPress={() => setUnreachOpen(false)}
                  disabled={acting}
                >
                  <Text style={styles.sheetBtnGhostText}>Cancel</Text>
                </Pressable>
                <Pressable accessibilityRole="button"
                  style={[styles.sheetBtn, styles.sheetBtnDanger, acting && styles.primaryBtnDisabled]}
                  onPress={confirmUnreachable}
                  disabled={acting}
                >
                  {acting ? (
                    <ActivityIndicator color={colors.white} />
                  ) : (
                    <Text style={styles.primaryBtnText}>Alert support</Text>
                  )}
                </Pressable>
              </View>
            </ScrollView>
          </KeyboardAvoidingView>
        </Modal>
        {/* "Can't complete this delivery" — reason + optional note, then confirm. */}
        <Modal
          visible={failOpen}
          transparent
          animationType="slide"
          onRequestClose={() => { if (!acting) setFailOpen(false); }}
        >
          <KeyboardAvoidingView
            style={styles.sheetBackdrop}
            behavior="padding"
          >
            <ScrollView style={styles.sheetScroll} contentContainerStyle={styles.sheet} keyboardShouldPersistTaps="handled">
              <Text style={styles.sheetTitle}>
                {assignment.status === 'PICKED_UP' ? 'Can\u2019t deliver' : 'Can\u2019t do this pickup'}
              </Text>
              <Text style={styles.sheetHint}>
                {assignment.status === 'PICKED_UP'
                  ? 'Support will be alerted. What went wrong?'
                  : 'The order goes back to other riders. What went wrong?'}
              </Text>
              <View style={styles.reasonWrap}>
                {(assignment.status === 'PICKED_UP' ? FAIL_REASONS_AFTER_PICKUP : FAIL_REASONS_BEFORE_PICKUP).map((r) => (
                  <Pressable
                      accessibilityRole="radio"
                      accessibilityState={{ selected: failReason === r.value }}
                      key={r.value}
                    onPress={() => {
                      setFailReason(r.value);
                      if (failError) setFailError(null);
                    }}
                    disabled={acting}
                    style={[styles.reasonChip, failReason === r.value && styles.reasonChipActive]}
                  >
                    <Text
                      style={[styles.reasonChipText, failReason === r.value && styles.reasonChipTextActive]}
                    >
                      {r.label}
                    </Text>
                  </Pressable>
                ))}
              </View>
              <TextInput
                style={styles.sheetInput}
                value={failNote}
                onChangeText={(t) => setFailNote(t.slice(0, 500))}
                placeholder={failReason === 'OTHER' ? 'Describe what happened (required)' : 'Add a note for support (optional)'}
                placeholderTextColor={colors.textMuted}
                multiline
                maxLength={500}
                editable={!acting}
              />
              {failError ? <Text style={styles.otpErrorText} accessibilityRole="alert">{failError}</Text> : null}
              <View style={styles.sheetActions}>
                <Pressable accessibilityRole="button"
                  style={[styles.sheetBtn, styles.sheetBtnGhost]}
                  onPress={() => setFailOpen(false)}
                  disabled={acting}
                >
                  <Text style={styles.sheetBtnGhostText}>Cancel</Text>
                </Pressable>
                <Pressable accessibilityRole="button"
                  style={[styles.sheetBtn, styles.sheetBtnDanger, (acting || !failReason) && styles.primaryBtnDisabled]}
                  onPress={confirmFail}
                  disabled={acting || !failReason}
                >
                  {acting ? (
                    <ActivityIndicator color={colors.white} />
                  ) : (
                    <Text style={styles.primaryBtnText}>
                      {assignment.status === 'PICKED_UP' ? 'Mark failed' : 'Give up pickup'}
                    </Text>
                  )}
                </Pressable>
              </View>
            </ScrollView>
          </KeyboardAvoidingView>
        </Modal>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/**
 * Rider-facing reasons (subset of the server's CancellationReason). Before
 * pickup the server hands the order back to the pool for another rider; after
 * pickup it marks the order DELIVERY_FAILED and alerts support.
 */
const FAIL_REASONS_BEFORE_PICKUP: { value: FailReason; label: string }[] = [
  { value: 'RIDER_VEHICLE_ISSUE', label: 'Vehicle problem' },
  { value: 'RIDER_PERSONAL_EMERGENCY', label: 'Personal emergency' },
  { value: 'RESTAURANT_TOO_BUSY', label: 'Restaurant too busy' },
  { value: 'RESTAURANT_OUT_OF_STOCK', label: 'Items out of stock' },
  { value: 'RESTAURANT_KITCHEN_CLOSED', label: 'Restaurant closed' },
  { value: 'OTHER', label: 'Other' },
];
const FAIL_REASONS_AFTER_PICKUP: { value: FailReason; label: string }[] = [
  { value: 'CUSTOMER_UNREACHABLE', label: 'Customer unreachable' },
  { value: 'CUSTOMER_WRONG_ADDRESS', label: 'Wrong address' },
  { value: 'RIDER_VEHICLE_ISSUE', label: 'Vehicle problem' },
  { value: 'RIDER_PERSONAL_EMERGENCY', label: 'Personal emergency' },
  { value: 'OTHER', label: 'Other' },
];

function ActionButton({
  label,
  acting,
  onPress,
}: {
  label: string;
  acting: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ busy: acting, disabled: acting }}
      onPress={onPress}
      disabled={acting}
      style={({ pressed }) => [
        styles.primaryBtn,
        styles.actionBtn,
        pressed && !acting && styles.primaryBtnPressed,
        acting && styles.primaryBtnDisabled,
      ]}
    >
      {acting ? (
        <ActivityIndicator color={colors.white} />
      ) : (
        <Text style={styles.primaryBtnText}>{label}</Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  notReady: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.warningSoft,
  },
  notReadyText: { flex: 1, fontSize: font.size.sm, fontWeight: font.weight.semibold, color: colors.warningText },
  reasonWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.md },
  reasonChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card, minHeight: 48, justifyContent: 'center',
  },
  reasonChipActive: { borderColor: colors.danger, backgroundColor: colors.dangerSoft },
  reasonChipText: { fontSize: font.size.sm, color: colors.text },
  reasonChipTextActive: { color: colors.dangerText, fontWeight: font.weight.semibold },
  safe: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
  },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.md,
    gap: spacing.md,
  },
  headerCenter: { flex: 1 },
  headerCode: {
    fontSize: font.size.lg,
    fontWeight: font.weight.bold,
    color: colors.text,
  },
  headerSub: { fontSize: font.size.sm, color: colors.textMuted },
  earnPill: {
    backgroundColor: colors.successSoft,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
  },
  earnText: {
    fontSize: font.size.md,
    fontWeight: font.weight.bold,
    color: colors.successText,
  },

  scroll: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xl },

  // Stepper
  stepper: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadow.card,
  },
  stepRow: { flexDirection: 'row', alignItems: 'flex-start' },
  stepRail: { alignItems: 'center', width: 28 },
  stepDot: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.bg,
    borderWidth: 1.5,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepDotDone: { backgroundColor: colors.success, borderColor: colors.success },
  stepDotCurrent: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  stepNum: { fontSize: font.size.xs, fontWeight: font.weight.bold, color: colors.textMuted },
  stepNumCurrent: { color: colors.primaryText },
  stepLine: { width: 2, height: 28, backgroundColor: colors.border },
  stepLineDone: { backgroundColor: colors.success },
  stepLabel: {
    flex: 1,
    fontSize: font.size.md,
    color: colors.textMuted,
    marginLeft: spacing.md,
    paddingTop: 2,
  },
  stepLabelDone: { color: colors.text },
  stepLabelCurrent: { color: colors.text, fontWeight: font.weight.bold },

  // Cards
  card: {
    marginTop: spacing.md,
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadow.card,
  },
  routeNode: { flexDirection: 'row', alignItems: 'flex-start' },
  routeDot: { width: 10, height: 10, borderRadius: 5, marginTop: 4, marginRight: spacing.md },
  routeBody: { flex: 1 },
  routeLabel: {
    fontSize: font.size.xs,
    fontWeight: font.weight.bold,
    color: colors.textMuted,
    letterSpacing: 1,
  },
  routeValue: {
    fontSize: font.size.md,
    color: colors.text,
    fontWeight: font.weight.medium,
    marginTop: 1,
  },
  routeSub: { fontSize: font.size.sm, color: colors.textMuted, marginTop: 1 },
  routeConnector: {
    width: 2,
    height: 18,
    backgroundColor: colors.border,
    marginLeft: 4,
    marginVertical: 2,
  },
  callCustomerBtn: {
    marginTop: spacing.md,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.primarySoft,
  },
  callCustomerBtnBusy: { opacity: 0.7 },
  callCustomerText: { fontSize: font.size.md, fontWeight: font.weight.bold, color: colors.primaryText },
  callCustomerHint: { fontSize: font.size.xs, color: colors.textMuted, marginTop: 1 },

  notesCard: {
    marginTop: spacing.md,
    backgroundColor: colors.warningSoft,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  notesLabel: {
    fontSize: font.size.xs,
    fontWeight: font.weight.bold,
    color: colors.warningText,
    letterSpacing: 1,
    marginBottom: 2,
  },
  notesText: { fontSize: font.size.sm, color: colors.text, lineHeight: 20 },

  // OTP
  otpBlock: { marginTop: spacing.lg },
  photoButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    minHeight: 48, paddingVertical: spacing.xs,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.primary,
    borderStyle: 'dashed',
    marginBottom: spacing.lg,
  },
  photoButtonText: {
    fontSize: font.size.sm,
    fontWeight: font.weight.semibold,
    color: colors.primaryText,
  },
  otpTitle: {
    fontSize: font.size.lg,
    fontWeight: font.weight.bold,
    color: colors.text,
  },
  otpHint: {
    marginTop: spacing.xs,
    fontSize: font.size.sm,
    color: colors.textMuted,
    lineHeight: 20,
  },
  demoHint: {
    marginTop: spacing.md,
    backgroundColor: colors.primarySoft,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.primary,
  },
  demoHintLabel: {
    fontSize: font.size.xs,
    fontWeight: font.weight.bold,
    color: colors.primaryText,
    letterSpacing: 1.5,
    marginBottom: 2,
  },
  demoHintText: { fontSize: font.size.sm, color: colors.text },
  cashFirst: { marginTop: spacing.xs, fontSize: font.size.md, fontWeight: font.weight.bold, color: colors.warningText },
  demoHintCode: { fontWeight: font.weight.bold, color: colors.onPrimarySoft },
  otpInput: {
    marginTop: spacing.md,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    minHeight: 60, paddingVertical: spacing.xs,
    fontSize: 26,
    letterSpacing: 10,
    textAlign: 'center',
    color: colors.text,
    fontWeight: font.weight.semibold,
  },
  otpInputError: { borderColor: colors.danger },
  otpErrorText: {
    marginTop: spacing.sm,
    color: colors.dangerText,
    fontSize: font.size.sm,
  },

  // Action bar
  actionBar: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.lg,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.bg,
  },
  primaryBtn: {
    minHeight: 56, paddingVertical: spacing.xs,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
    ...shadow.card,
  },
  actionBtn: { marginTop: 0 },
  primaryBtnPressed: { backgroundColor: colors.primaryDark },
  primaryBtnDisabled: { opacity: 0.7 },
  primaryBtnText: {
    color: colors.white,
    fontSize: font.size.md,
    fontWeight: font.weight.bold,
  },

  // Success / not-found
  successIcon: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: colors.success,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.lg,
  },
  successTitle: {
    fontSize: font.size.xl,
    fontWeight: font.weight.bold,
    color: colors.text,
    marginTop: spacing.md,
    textAlign: 'center',
  },
  successBody: {
    marginTop: spacing.sm,
    fontSize: font.size.md,
    color: colors.textMuted,
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: spacing.xl,
  },
  backToStop: { minHeight: 48, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.md },
  backToStopText: { fontSize: font.size.md, fontWeight: font.weight.semibold, color: colors.onPrimarySoft },

  // Customer unreachable
  unreachBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    minHeight: 48, paddingVertical: spacing.xs,
    marginTop: spacing.lg,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.danger,
  },
  unreachBtnText: {
    fontSize: font.size.md,
    fontWeight: font.weight.semibold,
    color: colors.dangerText,
  },
  holdCard: {
    marginTop: spacing.md,
    backgroundColor: colors.warningSoft,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.sm,
  },
  holdHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  holdTitle: { fontSize: font.size.md, fontWeight: font.weight.bold, color: colors.text },
  holdBody: { fontSize: font.size.sm, color: colors.text, lineHeight: 20 },
  holdRefresh: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, alignSelf: 'flex-start', minHeight: 48 },
  holdRefreshText: { fontSize: font.size.sm, fontWeight: font.weight.semibold, color: colors.primaryText },
  sheetBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.4)' },
  backBtn: { width: 48, height: 48, marginLeft: -spacing.sm, alignItems: 'center', justifyContent: 'center' },
  staleNote: { marginBottom: spacing.sm, fontSize: font.size.sm, color: colors.warningText, textAlign: 'center' },
  sheetScroll: { flexGrow: 0, maxHeight: '92%' },
  sheet: {
    backgroundColor: colors.bg,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: spacing.lg,
    paddingBottom: spacing.xl,
  },
  sheetTitle: { fontSize: font.size.lg, fontWeight: font.weight.bold, color: colors.text },
  sheetHint: { marginTop: spacing.xs, fontSize: font.size.sm, color: colors.textMuted, lineHeight: 20 },
  sheetInput: {
    marginTop: spacing.md,
    minHeight: 96,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
    fontSize: font.size.md,
    color: colors.text,
    textAlignVertical: 'top',
  },
  sheetActions: { flexDirection: 'row', gap: spacing.md, marginTop: spacing.lg },
  sheetBtn: { flex: 1, minHeight: 52, paddingVertical: spacing.xs, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  sheetBtnGhost: { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  sheetBtnGhostText: { fontSize: font.size.md, fontWeight: font.weight.semibold, color: colors.text },
  sheetBtnDanger: { backgroundColor: colors.danger },

  permWarning: {
    backgroundColor: colors.warningSoft,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
    fontSize: font.size.sm,
    color: colors.text,
    lineHeight: 18,
    marginBottom: spacing.md,
    overflow: 'hidden',
  },
});
