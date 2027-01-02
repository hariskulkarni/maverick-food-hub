/**
 * Profile tab — rider identity, editable display name, KYC document status,
 * and sign-out. KYC uploads happen on the KYC screen (app/kyc.tsx) or on the
 * rider web portal (/rider/kyc); this screen surfaces the status at a glance.
 */
import { docName } from '../../lib/doc-name';
import { useState, useCallback, useRef } from 'react';
import {
  View,
  Text,
  TextInput,
  Image,
  StyleSheet,
  ScrollView,
  Pressable,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { api, API_BASE, ApiError, type KycDoc, type KycGating, type RiderMe } from '../../lib/api';
import { growth, type TierName } from '../../lib/api-growth';
import { useAuth } from '../../lib/auth';
import { alarm } from '../../lib/order-watch';
import { LanguageSwitch } from '../../components/language-switch';
import { colors, spacing, radius, font, shadow } from '../../lib/theme';
import { DocumentViewer, type ViewableDoc } from '../../components/document-viewer';
import { TierBadge } from '../../components/tier-badge';

/** A tappable navigation row into one of the rider-tool screens. */
function ToolRow({
  icon,
  label,
  hint,
  route,
  tint,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  hint: string;
  route: string;
  tint?: string;
}) {
  return (
    <Pressable accessibilityRole="button"
      style={({ pressed }) => [styles.toolRow, pressed && styles.toolRowPressed]}
      onPress={() => router.push(route as never)}
    >
      <View style={[styles.toolIcon, { backgroundColor: (tint ?? colors.primary) + '1a' }]}>
        <Ionicons name={icon} size={20} color={tint ?? colors.primaryText} />
      </View>
      <View style={styles.toolText}>
        <Text style={styles.toolLabel}>{label}</Text>
        <Text style={styles.toolHint}>{hint}</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
    </Pressable>
  );
}

function statusColor(status: string): { bg: string; fg: string } {
  const s = status.toUpperCase();
  if (s === 'VERIFIED' || s === 'APPROVED') return { bg: colors.successSoft, fg: colors.successText };
  if (s === 'REJECTED' || s === 'EXPIRED') return { bg: colors.dangerSoft, fg: colors.dangerText };
  return { bg: colors.warningSoft, fg: colors.warningText }; // PENDING / unknown
}

/** Local-storage avatarUrls are relative ("/rider-avatars/..."); S3 ones are absolute. */
function absoluteUrl(fileUrl: string): string {
  if (/^https?:\/\//i.test(fileUrl)) return fileUrl;
  return `${API_BASE}${fileUrl.startsWith('/') ? '' : '/'}${fileUrl}`;
}

export default function ProfileScreen() {
  const { rider, signOut, updateRider } = useAuth();

  const [docs, setDocs] = useState<KycDoc[]>([]);
  const [gating, setGating] = useState<KycGating | null>(null);
  // Document fileUrls are short-lived signed links (~15 min); remember when we
  // fetched them so a stale one is refreshed before opening.
  const kycFetchedAt = useRef(0);
  const [kycLoading, setKycLoading] = useState(true);
  const [kycFailed, setKycFailed] = useState(false);
  const [editing, setEditing] = useState(false);
  const [nameInput, setNameInput] = useState(rider?.name ?? '');
  const [savingName, setSavingName] = useState(false);
  const [viewerDoc, setViewerDoc] = useState<ViewableDoc | null>(null);
  const [tier, setTier] = useState<TierName | null>(null);
  const [me, setMe] = useState<RiderMe | null>(null);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  const loadKyc = useCallback(async () => {
    try {
      const res = await api.kyc();
      setDocs(res.documents);
      setGating(res.gating ?? null);
      kycFetchedAt.current = Date.now();
      setKycFailed(false);
      return res.documents;
    } catch {
      // Keep what is on screen: without signal the documents are not gone.
      setKycFailed(true);
      return null;
    }
  }, []);

  /** Open a document, refetching first if its signed link may have expired. */
  async function openDoc(d: KycDoc) {
    let doc: KycDoc | undefined = d;
    if (Date.now() - kycFetchedAt.current > 10 * 60 * 1000) {
      const fresh = await loadKyc();
      if (!fresh) {
        Alert.alert('Could not load your documents', 'Check your connection and try again.');
        return;
      }
      doc = fresh.find((x) => x.id === d.id);
    }
    if (!doc?.fileUrl) return;
    setViewerDoc({
      type: doc.type,
      fileUrl: doc.fileUrl,
      fileMimeType: doc.fileMimeType,
      fileName: doc.fileName,
    });
  }

  const loadTier = useCallback(async () => {
    try {
      const res = await growth.tier();
      setTier(res.current.name);
    } catch {
      // Keep what is on screen.
    }
  }, []);

  const loadMe = useCallback(async () => {
    try {
      setMe(await api.me());
    } catch {
      // Keep what is on screen.
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      (async () => {
        await Promise.all([loadKyc(), loadTier(), loadMe()]);
        if (!cancelled) setKycLoading(false);
      })();
      return () => {
        cancelled = true;
      };
    }, [loadKyc, loadTier, loadMe])
  );

  async function saveName() {
    const trimmed = nameInput.trim();
    if (!trimmed || savingName) return;
    setSavingName(true);
    try {
      await api.updateProfile({ name: trimmed });
      await updateRider({ name: trimmed });
      setEditing(false);
    } catch (e) {
      Alert.alert('Could not save', e instanceof ApiError ? e.message : 'Please try again.');
    } finally {
      setSavingName(false);
    }
  }

  /** Run the picked image through the avatar upload + refresh local state. */
  async function uploadAvatar(uri: string) {
    setUploadingAvatar(true);
    try {
      const { avatarUrl } = await api.uploadAvatar(uri);
      // Update local state so the new photo shows instantly — it's already
      // persisted server-side on User.avatarUrl.
      setMe((prev) => (prev ? { ...prev, avatarUrl } : prev));
    } catch (e) {
      Alert.alert(
        'Could not update photo',
        e instanceof ApiError ? e.message : 'Please try again.'
      );
    } finally {
      setUploadingAvatar(false);
    }
  }

  /** Open camera or library, then upload the chosen image as the avatar. */
  async function pickAvatar(source: 'camera' | 'library') {
    try {
      if (source === 'camera') {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          Alert.alert(
            'Camera permission needed',
            'Enable camera access in Settings to take a profile photo.'
          );
          return;
        }
        const result = await ImagePicker.launchCameraAsync({
          mediaTypes: ['images'],
          quality: 0.6,
          allowsEditing: true,
          aspect: [1, 1],
        });
        if (!result.canceled && result.assets[0]) await uploadAvatar(result.assets[0].uri);
      } else {
        const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) {
          Alert.alert(
            'Photo permission needed',
            'Enable photo access in Settings to choose a profile photo.'
          );
          return;
        }
        const result = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          quality: 0.6,
          allowsEditing: true,
          aspect: [1, 1],
        });
        if (!result.canceled && result.assets[0]) await uploadAvatar(result.assets[0].uri);
      }
    } catch {
      Alert.alert('Could not open camera', 'Please try again.');
    }
  }

  function changeAvatar() {
    if (uploadingAvatar) return;
    Alert.alert('Profile photo', 'Choose a new profile photo', [
      { text: 'Take photo', onPress: () => pickAvatar('camera') },
      { text: 'Choose from library', onPress: () => pickAvatar('library') },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }

  function confirmDeletion() {
    Alert.alert(
      'Delete your account and documents?',
      'We delete your identity documents, name, phone, email, photo and emergency contacts. Delivery, payout and cash records stay without your contact details.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Ask for deletion',
          style: 'destructive',
          onPress: async () => {
            try {
              const r = await api.requestAccountDeletion();
              Alert.alert(
                'Request saved',
                r.settleFirst.length > 0
                  ? `Our team completes it after this is settled: ${r.settleFirst.join(', ')}.`
                  : 'Our team will complete it. You can follow it under Help & Support.'
              );
            } catch (e) {
              Alert.alert('Could not send the request', e instanceof ApiError ? e.message : 'Please try again.');
            }
          },
        },
      ]
    );
  }

  function confirmSignOut() {
    Alert.alert('Sign out', 'You will need your phone number and an OTP to sign back in.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => signOut() },
    ]);
  }

  const name = rider?.name ?? 'Rider';
  const initials = name
    .split(' ')
    .map((p) => p[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={styles.title}>Profile</Text>

        {/* Identity card */}
        <View style={styles.card}>
          <View style={styles.identityRow}>
            <Pressable
              onPress={changeAvatar}
              disabled={uploadingAvatar}
              hitSlop={6}
              style={styles.avatarWrap}
              accessibilityRole="button"
              accessibilityLabel="Change profile photo"
            >
              {me?.avatarUrl ? (
                <Image
                  source={{ uri: absoluteUrl(me.avatarUrl) }}
                  style={styles.avatarImage}
                />
              ) : (
                <View style={styles.avatar}>
                  <Text style={styles.avatarText}>{initials || 'R'}</Text>
                </View>
              )}
              <View style={styles.avatarBadge}>
                <Ionicons name="camera" size={12} color={colors.white} />
              </View>
              {uploadingAvatar ? (
                <View style={styles.avatarOverlay}>
                  <ActivityIndicator color={colors.white} size="small" />
                </View>
              ) : null}
            </Pressable>
            <View style={styles.identityText}>
              {editing ? (
                <TextInput
                  style={styles.nameInput}
                  value={nameInput}
                  onChangeText={setNameInput}
                  placeholder="Your name"
                  accessibilityLabel="Your name"
                  placeholderTextColor={colors.textMuted}
                  autoFocus
                  maxLength={80}
                />
              ) : (
                <Text translate="no" style={styles.name}>{name}</Text>
              )}
              <Text style={styles.phone}>{rider?.phone ?? 'No phone on file'}</Text>
              {me ? (
                <View style={styles.riderTypeRow}>
                  <Ionicons
                    name={me.riderType === 'DEDICATED' ? 'restaurant' : 'globe-outline'}
                    size={13}
                    color={colors.primaryText}
                  />
                  <Text style={styles.riderTypeText}>
                    {me.riderType === 'DEDICATED'
                      ? `Dedicated rider · ${me.dedicatedRestaurant?.name ?? 'Restaurant'}`
                      : 'Fleet rider'}
                  </Text>
                </View>
              ) : null}
              <View style={styles.identityBadges}>
                <View style={styles.riderPill}>
                  <Text style={styles.riderPillText}>RIDER</Text>
                </View>
                {tier ? <TierBadge tier={tier} size="sm" /> : null}
              </View>
            </View>
          </View>

          {editing ? (
            <View style={styles.editActions}>
              <Pressable accessibilityRole="button"
                style={[styles.editBtn, styles.editBtnGhost]}
                onPress={() => {
                  setEditing(false);
                  setNameInput(rider?.name ?? '');
                }}
                disabled={savingName}
              >
                <Text style={styles.editBtnGhostText}>Cancel</Text>
              </Pressable>
              <Pressable accessibilityRole="button"
                style={[styles.editBtn, styles.editBtnPrimary]}
                onPress={saveName}
                disabled={savingName}
              >
                {savingName ? (
                  <ActivityIndicator color={colors.white} />
                ) : (
                  <Text style={styles.editBtnPrimaryText}>Save</Text>
                )}
              </Pressable>
            </View>
          ) : (
            <Pressable accessibilityRole="button"
              style={styles.editLink}
              onPress={() => {
                setNameInput(rider?.name ?? '');
                setEditing(true);
              }}
            >
              <Ionicons name="pencil" size={14} color={colors.primaryText} />
              <Text style={styles.editLinkText}>Edit name</Text>
            </Pressable>
          )}
        </View>

        {/* KYC */}
        <Text style={styles.sectionLabel}>LANGUAGE</Text>
        <LanguageSwitch />

        <Text style={styles.sectionLabel}>MY DOCUMENTS</Text>
        {gating && !gating.canGoOnline && gating.message ? (
          <View style={styles.gateCard}>
            <Ionicons name="alert-circle" size={18} color={colors.dangerText} />
            <Text style={styles.gateText}>{gating.message}</Text>
          </View>
        ) : null}
        {kycLoading ? (
          <View style={styles.kycLoading}>
            <ActivityIndicator color={colors.primaryText} />
          </View>
        ) : docs.length === 0 && kycFailed ? (
          <Pressable style={styles.emptyCard} onPress={() => void loadKyc()} accessibilityRole="button">
            <Text style={styles.emptyText}>Could not load your documents. Check your connection and tap to try again.</Text>
          </Pressable>
        ) : docs.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyText}>
              No KYC documents on file yet. Upload your ID, licence, RC and
              insurance below to get verified.
            </Text>
          </View>
        ) : (
          <>
            <View style={styles.kycList}>
              {docs.map((d) => {
                const c = statusColor(d.status);
                const canView = !!d.fileUrl;
                return (
                  <Pressable accessibilityRole="button"
                    key={d.id}
                    style={({ pressed }) => [
                      styles.kycRow,
                      pressed && canView && styles.kycRowPressed,
                    ]}
                    onPress={() => {
                      if (canView) openDoc(d).catch(() => {});
                    }}
                    disabled={!canView}
                  >
                    <View style={styles.kycLeft}>
                      <Text style={styles.kycType}>{docName(d.type)}</Text>
                      {d.numberLast4 ? (
                        <Text style={styles.kycMeta}>•••• {d.numberLast4}</Text>
                      ) : d.numberMasked ? (
                        <Text style={styles.kycMeta}>{d.numberMasked}</Text>
                      ) : null}
                    </View>
                    <View style={[styles.kycBadge, { backgroundColor: c.bg }]}>
                      <Text style={[styles.kycBadgeText, { color: c.fg }]}>
                        {d.status === 'PENDING' ? 'Pending review' : d.status.charAt(0).toUpperCase() + d.status.slice(1).toLowerCase()}
                      </Text>
                    </View>
                    {canView ? (
                      <Ionicons
                        name="eye-outline"
                        size={20}
                        color={colors.primaryText}
                        style={styles.kycViewIcon}
                      />
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
            <Text style={styles.kycHint}>
              Tap a document to open it full-screen — show it to traffic police
              or building security without leaving the app.
            </Text>
          </>
        )}
        <Pressable accessibilityRole="button"
          style={({ pressed }) => [styles.kycUploadBtn, pressed && styles.kycRowPressed]}
          onPress={() => router.push('/kyc')}
        >
          <Ionicons name="cloud-upload-outline" size={18} color={colors.primaryText} />
          <Text style={styles.kycUploadText}>Upload or update documents</Text>
        </Pressable>

        {/* Rider tools — communication */}
        <Text style={styles.sectionLabel}>MESSAGES</Text>
        <View style={styles.toolList}>
          <ToolRow
            icon="chatbubbles-outline"
            label="Messages"
            hint="Chat with your restaurant and platform support"
            route="/messages"
          />
        </View>

        {/* Rider tools — safety & work */}
        <Text style={styles.sectionLabel}>SAFETY & WORK</Text>
        <View style={styles.toolList}>
          <ToolRow
            icon="shield-checkmark-outline"
            label="Safety Centre"
            hint="SOS, emergency contacts, report an incident"
            route="/safety"
            tint={colors.dangerText}
          />
          <ToolRow
            icon="calendar-outline"
            label="My Shifts"
            hint="Book delivery slots in advance"
            route="/shifts"
          />
          <ToolRow
            icon="options-outline"
            label="Delivery Preferences"
            hint="Auto-accept, batch size, break mode"
            route="/preferences"
          />
          <ToolRow
            icon="phone-portrait-outline"
            label="Phone check"
            hint="Is this phone ready for tracking and orders?"
            route="/phone-check"
          />
          {alarm ? (
            <ToolRow
              icon="musical-notes-outline"
              label="Sounds"
              hint="Sound, volume and vibration of orders and messages"
              route="/sounds"
            />
          ) : null}
          <ToolRow
            icon="eye-outline"
            label="What we share"
            hint="Your location and phone status: what, why, who sees it"
            route="/location-disclosure?view=1"
          />
          {me?.agreement ? (
            <ToolRow
              icon="document-text-outline"
              label="Rider agreement"
              hint={me.agreement.accepted ? 'Accepted' : 'Not accepted yet'}
              route="/agreement"
            />
          ) : null}
        </View>

        {/* Rider tools — growth & support */}
        <Text style={styles.sectionLabel}>GROWTH & SUPPORT</Text>
        <View style={styles.toolList}>
          <ToolRow
            icon="trophy-outline"
            label="My Tier"
            hint="Your standing, perks and progress"
            route="/tier"
            tint={colors.warningText}
          />
          <ToolRow
            icon="star-outline"
            label="Customer Feedback"
            hint="Delivery ratings and comments"
            route="/customer-feedback"
            tint={colors.warningText}
          />
          <ToolRow
            icon="gift-outline"
            label="Refer & Earn"
            hint="Invite riders, earn bonuses"
            route="/refer"
            tint={colors.successText}
          />
          <ToolRow
            icon="school-outline"
            label="Training & Certification"
            hint="Short modules to level up"
            route="/training"
          />
          <ToolRow
            icon="help-buoy-outline"
            label="Help & Support"
            hint="Raise a ticket, browse FAQs"
            route="/support"
          />
        </View>

        {/* Privacy */}
        <Pressable
          style={({ pressed }) => [styles.kycUploadBtn, pressed && styles.kycRowPressed]}
          onPress={confirmDeletion}
          accessibilityRole="button"
        >
          <Ionicons name="trash-outline" size={18} color={colors.dangerText} />
          <Text style={[styles.kycUploadText, { color: colors.dangerText }]}>Delete my account and documents</Text>
        </Pressable>

        {/* Sign out */}
        <Pressable accessibilityRole="button" style={styles.signOut} onPress={confirmSignOut}>
          <Ionicons name="log-out-outline" size={18} color={colors.dangerText} />
          <Text style={styles.signOutText}>Sign out</Text>
        </Pressable>

        <Text style={styles.version}>Flavrly Rider</Text>
      </ScrollView>

      <DocumentViewer doc={viewerDoc} onClose={() => setViewerDoc(null)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  scroll: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.xl,
  },
  title: {
    fontSize: font.size.xl,
    fontWeight: font.weight.bold,
    color: colors.text,
    marginBottom: spacing.md,
  },

  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadow.card,
  },
  identityRow: { flexDirection: 'row', alignItems: 'center' },
  avatarWrap: { marginRight: spacing.md },
  avatar: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarImage: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.primarySoft,
  },
  avatarBadge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.card,
  },
  avatarOverlay: {
    position: 'absolute',
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    color: colors.white,
    fontSize: font.size.lg,
    fontWeight: font.weight.bold,
  },
  identityText: { flex: 1 },
  name: {
    fontSize: font.size.lg,
    fontWeight: font.weight.bold,
    color: colors.text,
  },
  nameInput: {
    fontSize: font.size.lg,
    fontWeight: font.weight.bold,
    color: colors.text,
    borderBottomWidth: 1.5,
    borderBottomColor: colors.primary,
    paddingVertical: 2,
  },
  phone: { fontSize: font.size.sm, color: colors.textMuted, marginTop: 2 },
  riderTypeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 4,
  },
  riderTypeText: {
    flexShrink: 1,
    fontSize: font.size.xs,
    color: colors.primaryText,
    fontWeight: font.weight.semibold,
  },
  riderPill: {
    backgroundColor: colors.ink,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  riderPillText: {
    color: colors.white,
    fontSize: font.size.xs,
    fontWeight: font.weight.bold,
    letterSpacing: 1.5,
  },
  identityBadges: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: spacing.sm },

  toolList: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  toolRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    gap: spacing.md,
  },
  toolRowPressed: { backgroundColor: colors.primarySoft },
  toolIcon: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolText: { flex: 1 },
  toolLabel: {
    fontSize: font.size.md,
    fontWeight: font.weight.semibold,
    color: colors.text,
  },
  toolHint: {
    fontSize: font.size.xs,
    color: colors.textMuted,
    marginTop: 1,
  },

  editLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: spacing.md, minHeight: 48, alignSelf: 'flex-start',
  },
  editLinkText: {
    fontSize: font.size.sm,
    color: colors.primaryText,
    fontWeight: font.weight.semibold,
  },
  editActions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
  editBtn: {
    flex: 1,
    minHeight: 48, paddingVertical: spacing.xs,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  editBtnGhost: { borderWidth: 1, borderColor: colors.border },
  editBtnGhostText: {
    color: colors.textMuted,
    fontWeight: font.weight.semibold,
    fontSize: font.size.sm,
  },
  editBtnPrimary: { backgroundColor: colors.primary },
  editBtnPrimaryText: {
    color: colors.white,
    fontWeight: font.weight.bold,
    fontSize: font.size.sm,
  },

  sectionLabel: {
    marginTop: spacing.xl,
    marginBottom: spacing.sm,
    fontSize: font.size.xs,
    fontWeight: font.weight.bold,
    color: colors.textMuted,
    letterSpacing: 1.2,
  },
  kycLoading: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: spacing.xl,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
  },
  kycList: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  kycRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  kycRowPressed: { backgroundColor: colors.primarySoft },
  kycViewIcon: { marginLeft: spacing.sm },
  kycHint: {
    fontSize: font.size.xs,
    color: colors.textMuted,
    lineHeight: 17,
    marginTop: spacing.sm,
    paddingHorizontal: spacing.xs,
  },
  kycLeft: { flex: 1 },
  kycType: {
    fontSize: font.size.md,
    color: colors.text,
    fontWeight: font.weight.medium,
  },
  kycMeta: { fontSize: font.size.sm, color: colors.textMuted, marginTop: 1 },
  kycBadge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  kycBadgeText: { fontSize: font.size.xs, fontWeight: font.weight.bold, letterSpacing: 0.5 },

  emptyCard: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
    borderStyle: 'dashed',
  },
  gateCard: {
    flexDirection: 'row',
    gap: spacing.sm,
    alignItems: 'flex-start',
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.dangerSoft,
    marginBottom: spacing.sm,
  },
  gateText: { flex: 1, fontSize: font.size.sm, color: colors.dangerText, lineHeight: 20 },
  kycUploadBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    marginTop: spacing.sm,
    paddingVertical: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: colors.card,
  },
  kycUploadText: { fontSize: font.size.md, fontWeight: font.weight.semibold, color: colors.primaryText },
  emptyText: { fontSize: font.size.sm, color: colors.textMuted, lineHeight: 20 },

  signOut: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    marginTop: spacing.xl,
    minHeight: 52, paddingVertical: spacing.xs,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.danger,
  },
  signOutText: {
    fontSize: font.size.md,
    color: colors.dangerText,
    fontWeight: font.weight.semibold,
  },
  version: {
    marginTop: spacing.lg,
    textAlign: 'center',
    fontSize: font.size.xs,
    color: colors.textMuted,
  },
});
