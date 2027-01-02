/**
 * Full-screen KYC document viewer.
 *
 * Riders open their Aadhaar, driving licence, vehicle insurance or RC right
 * inside the app — so they can show it to traffic police or building security
 * without digging through a gallery. Image documents render inline (contained,
 * pinch-free but full-screen); PDFs and anything non-image hand off to the
 * device's own viewer via Linking. An "Open full document" action is always
 * available for the highest-fidelity / shareable view.
 */
import { useState } from 'react';
import { docName } from '../lib/doc-name';
import { Alert, Modal, View, Text, Image, Pressable, StyleSheet, Linking } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { API_BASE } from '../lib/api';
import { colors, spacing, radius, font } from '../lib/theme';

/** This screen is dark in both themes. */
const LIGHT_MUTED = '#bda6b0';

export interface ViewableDoc {
  type: string;
  fileUrl: string;
  fileMimeType?: string | null;
  fileName?: string | null;
}

/** Local-storage fileUrls are relative ("/rider-kyc/..."); S3 ones are absolute. */
function absoluteUrl(fileUrl: string): string {
  if (/^https?:\/\//i.test(fileUrl)) return fileUrl;
  return `${API_BASE}${fileUrl.startsWith('/') ? '' : '/'}${fileUrl}`;
}

export function DocumentViewer({
  doc,
  onClose,
}: {
  doc: ViewableDoc | null;
  onClose: () => void;
}) {
  const [broken, setBroken] = useState<string | null>(null);
  if (!doc) return null;

  const url = absoluteUrl(doc.fileUrl);
  const isImage =
    (doc.fileMimeType ?? '').startsWith('image/') ||
    /\.(jpg|jpeg|png|webp)$/i.test(doc.fileUrl);

  return (
    <Modal visible animationType="fade" onRequestClose={onClose}>
      <View style={styles.root}>
        <View style={styles.header}>
          <Text style={styles.title} numberOfLines={2}>
            {docName(doc.type)}
          </Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={styles.closeBtn}>
            <Ionicons name="close" size={26} color={colors.white} />
          </Pressable>
        </View>

        {isImage && broken !== url ? (
          <View style={styles.imageWrap}>
            <Image source={{ uri: url }} style={styles.image} resizeMode="contain" accessibilityLabel={docName(doc.type)} onError={() => setBroken(url)} />
          </View>
        ) : (
          <View style={styles.fallback}>
            <Ionicons name="document-text-outline" size={56} color={LIGHT_MUTED} />
            {isImage ? (
              <Text style={styles.fallbackText}>Could not show this document. Tap below to open it.</Text>
            ) : (
              <Text style={styles.fallbackText}>
                This document is a {doc.fileMimeType ?? 'file'}. Tap below to open
              it with your device&apos;s viewer.
              </Text>
            )}
          </View>
        )}

        <Pressable accessibilityRole="button"
          style={({ pressed }) => [styles.openBtn, pressed && styles.openBtnPressed]}
          onPress={() => Linking.openURL(url).catch(() => Alert.alert('Could not open the document', 'Please try again.'))}
        >
          <Ionicons name="open-outline" size={18} color={colors.white} />
          <Text style={styles.openBtnText}>Open full document</Text>
        </Pressable>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0c0a08' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xl,
    paddingBottom: spacing.md,
  },
  title: {
    flex: 1,
    fontSize: font.size.lg,
    fontWeight: font.weight.bold,
    color: colors.white,
    marginRight: spacing.md,
  },
  closeBtn: {
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.12)', width: 48, height: 48,
  },
  imageWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
  },
  image: { width: '100%', height: '100%' },
  fallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
    gap: spacing.md,
  },
  fallbackText: {
    fontSize: font.size.md,
    textAlign: 'center',
    lineHeight: 22, color: LIGHT_MUTED,
  },
  openBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    margin: spacing.lg,
    minHeight: 52, paddingVertical: spacing.xs,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
  },
  openBtnPressed: { backgroundColor: colors.primaryDark },
  openBtnText: {
    color: colors.white,
    fontSize: font.size.md,
    fontWeight: font.weight.bold,
  },
});
