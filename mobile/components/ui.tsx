import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ScrollViewProps,
  type TextProps,
  type ViewProps,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useSettings, scaledSize } from '../src/settings';
import { apiConfigured } from '../src/api';

export function Page({ children, contentContainerStyle, ...props }: ScrollViewProps) {
  const { colors, offlineMode } = useSettings();
  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]} edges={['top']}>
      <ScrollView
        {...props}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.page, contentContainerStyle]}
      >
        {offlineMode ? (
          <View style={[styles.offlineBanner, { backgroundColor: colors.orangeSoft, borderColor: colors.orange }]}>
            <Text style={{ color: colors.orange, fontWeight: '800', textAlign: 'center' }}>Offline - showing last known data · reconnecting automatically</Text>
          </View>
        ) : null}
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}

export function ScreenTitle({ title, subtitle, right }: { title: string; subtitle?: string; right?: React.ReactNode }) {
  const { colors, textScale } = useSettings();
  return (
    <View style={styles.titleRow}>
      <View style={styles.titleCopy}>
        <Text style={[styles.screenTitle, { color: colors.text, fontSize: scaledSize(28, textScale) }]}>{title}</Text>
        {subtitle ? <Text style={[styles.subtitle, { color: colors.muted }]}>{subtitle}</Text> : null}
      </View>
      {right}
    </View>
  );
}

export function LastUpdated({ timestamp }: { timestamp: string | null }) {
  const { colors } = useSettings();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 10_000);
    return () => clearInterval(timer);
  }, []);
  if (!timestamp) return <Text style={{ color: colors.muted, fontSize: 11 }}>Waiting for transit data</Text>;
  const seconds = Math.max(0, Math.floor((now - Date.parse(timestamp)) / 1000));
  return <Text style={{ color: colors.muted, fontSize: 11 }}>Last updated {seconds}s ago</Text>;
}

export function Card({ children, style, ...props }: ViewProps) {
  const { colors } = useSettings();
  return (
    <View {...props} style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }, style]}>
      {children}
    </View>
  );
}

export function Label({ children, style, ...props }: TextProps) {
  const { colors, textScale } = useSettings();
  return (
    <Text {...props} style={[styles.label, { color: colors.text, fontSize: scaledSize(15, textScale) }, style]}>
      {children}
    </Text>
  );
}

export function Muted({ children, style, ...props }: TextProps) {
  const { colors, textScale } = useSettings();
  return (
    <Text {...props} style={[styles.muted, { color: colors.muted, fontSize: scaledSize(12, textScale) }, style]}>
      {children}
    </Text>
  );
}

export function SectionTitle({ title, action }: { title: string; action?: React.ReactNode }) {
  const { colors } = useSettings();
  return (
    <View style={styles.sectionRow}>
      <Text style={[styles.sectionTitle, { color: colors.text }]}>{title}</Text>
      {action}
    </View>
  );
}

export function PillButton({
  label,
  onPress,
  icon,
  tone = 'primary',
  disabled = false,
  loading = false,
  compact = false,
}: {
  label: string;
  onPress: () => void;
  icon?: React.ReactNode;
  tone?: 'primary' | 'light' | 'outline' | 'danger';
  disabled?: boolean;
  loading?: boolean;
  compact?: boolean;
}) {
  const { colors } = useSettings();
  const bg = tone === 'primary' ? colors.primary : tone === 'danger' ? colors.red : tone === 'light' ? colors.primarySoft : 'transparent';
  const fg = tone === 'light' ? colors.primary
    : tone === 'danger' ? colors.onDanger
      : tone === 'primary' ? colors.onPrimary
        : colors.text;
  const button = (
    <Pressable
      accessibilityRole="button"
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        compact && styles.buttonCompact,
        { backgroundColor: bg, borderColor: tone === 'outline' ? colors.border : bg, opacity: disabled ? 0.55 : pressed ? 0.83 : 1 },
      ]}
    >
      {loading ? <ActivityIndicator size="small" color={fg} /> : icon}
      <Text style={[styles.buttonText, { color: fg }, compact && styles.buttonTextCompact]}>{label}</Text>
    </Pressable>
  );
  if (tone !== 'primary') return button;
  return (
    <LinearGradient colors={['#16734B', '#0E5A38']} style={styles.gradientButton}>
      {button}
    </LinearGradient>
  );
}

export function IconButton({
  children,
  onPress,
  accessibilityLabel,
  badge,
}: {
  children: React.ReactNode;
  onPress: () => void;
  accessibilityLabel: string;
  badge?: boolean;
}) {
  const { colors } = useSettings();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={({ pressed }) => [styles.iconButton, { backgroundColor: colors.surface, borderColor: colors.border, opacity: pressed ? 0.72 : 1 }]}
    >
      {children}
      {badge ? <View style={[styles.badge, { borderColor: colors.surface }]} /> : null}
    </Pressable>
  );
}

export function StatusPill({ label, tone = 'green' }: { label: string; tone?: 'green' | 'orange' | 'violet' | 'muted' }) {
  const { colors } = useSettings();
  const background = tone === 'green' ? colors.greenSoft : tone === 'orange' ? colors.orangeSoft : tone === 'violet' ? colors.primarySoft : colors.surfaceAlt;
  const foreground = tone === 'green' ? colors.green : tone === 'orange' ? colors.orange : tone === 'violet' ? colors.primary : colors.muted;
  return (
    <View style={[styles.status, { backgroundColor: background }]}>
      {tone === 'green' ? <View style={[styles.dot, { backgroundColor: foreground }]} /> : null}
      <Text style={[styles.statusText, { color: foreground }]}>{label}</Text>
    </View>
  );
}

export function DemoNotice() {
  const { colors, offlineMode } = useSettings();
  if (!offlineMode && apiConfigured) return null;
  return (
    <View style={[styles.demoNotice, { backgroundColor: colors.orangeSoft }]}>
      <View style={[styles.demoDot, { backgroundColor: colors.orange }]} />
      <Text style={[styles.demoNoticeText, { color: colors.orange }]}>Demo data · not connected to the campus shuttle service</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  offlineBanner: { minHeight: 44, borderWidth: 1, borderRadius: 14, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  page: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 120, gap: 20 },
  titleRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 1 },
  titleCopy: { flex: 1, flexShrink: 1, gap: 4 },
  screenTitle: { fontWeight: '800', letterSpacing: -0.75 },
  subtitle: { fontSize: 13, lineHeight: 18 },
  card: { borderWidth: 1, borderRadius: 22, padding: 18, gap: 14 },
  label: { fontWeight: '700', flexShrink: 1 },
  muted: { lineHeight: 18, flexShrink: 1 },
  sectionRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 24 },
  sectionTitle: { fontSize: 17, fontWeight: '800', letterSpacing: -0.3 },
  button: {
    minHeight: 48,
    paddingHorizontal: 18,
    borderRadius: 15,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
  },
  buttonCompact: { minHeight: 44, borderRadius: 13, paddingHorizontal: 13 },
  buttonText: { fontSize: 14, fontWeight: '800' },
  buttonTextCompact: { fontSize: 12 },
  gradientButton: { borderRadius: 15 },
  iconButton: {
    width: 46,
    height: 46,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    position: 'absolute',
    top: 8,
    right: 9,
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: '#FF7A66',
    borderWidth: 2,
  },
  status: { alignSelf: 'flex-start', borderRadius: 20, paddingHorizontal: 10, paddingVertical: 6, flexDirection: 'row', alignItems: 'center', gap: 6 },
  statusText: { fontSize: 11, fontWeight: '800' },
  dot: { width: 6, height: 6, borderRadius: 3 },
  demoNotice: { minHeight: 34, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 7 },
  demoDot: { width: 6, height: 6, borderRadius: 3 },
  demoNoticeText: { flex: 1, fontSize: 10, fontWeight: '700' },
});
