import { Accessibility, BusFront, LogOut, MessageSquareWarning, Moon, Sun, UserRound } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Alert, Image, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { api, apiBaseUrl } from '../../src/api';
import { getRemotePushStatus, registerRemotePushNotifications } from '../../src/notificationService';
import { defaultProfilePreferences, demoRoutes } from '../../src/mockData';
import { useSettings } from '../../src/settings';
import type { Profile, ProfilePreferences } from '../../src/types';
import { Card, Label, Muted, Page, ScreenTitle, StatusPill } from '../../components/ui';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DRIVER_GPS_STATUS_KEY } from '../../src/storageKeys';
import SupportTicketForm from '../../components/SupportTicketForm';
import TransportOfficeActions from '../../components/TransportOfficeActions';
import { formatNameTitleCase } from '../../src/transitSelectors';
import SafetyButton from '../../components/SafetyButton';
import { FEATURES } from '../../src/config';
import { getSlowConnectionHint } from '../../src/network';
import { explainNotificationEnablement } from '../../src/notificationConsent';
import { mockPayment, type MockPaymentResult, type PaymentProvider } from '../../src/payment';

const preferenceKey = (userId: string) => `pug-shuttle.profile-preferences.v2.${userId}`;
const textSizes: { value: ProfilePreferences['textSize']; label: string; scale: number }[] = [
  { value: 'normal', label: 'Normal', scale: 1 },
  { value: 'large', label: 'Large', scale: 1.15 },
  { value: 'extraLarge', label: 'Extra Large', scale: 1.3 },
];
export default function ProfileScreen() {
  const router = useRouter();
  const {
    colors, user, offlineMode, theme, setTheme, textScale, setTextScale,
    reduceMotion, setReduceMotion, dataSaver, setDataSaver, signOut, setOfflineMode,
  } = useSettings();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [preferences, setPreferences] = useState<ProfilePreferences>({
    ...defaultProfilePreferences,
    busArrivalAlerts: false,
    delayNotifications: false,
    tripReminders: false,
  });
  const [pushStatus, setPushStatus] = useState('unregistered');
  const [gpsStatus, setGpsStatus] = useState('idle');
  const [sendingTest, setSendingTest] = useState(false);
  const [supportFormVisible, setSupportFormVisible] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState<'avatar' | 'id_document' | null>(null);
  const [paymentBusy, setPaymentBusy] = useState(false);
  const [paymentResult, setPaymentResult] = useState<MockPaymentResult | null>(null);

  useEffect(() => {
    let active = true;
    void api.profile(user.id).then((result) => {
      if (!active) return;
      setProfile(result);
      setPreferences((current) => ({ ...current, ...result.preferences }));
      setOfflineMode(false);
    }).catch(() => {
      if (active) setOfflineMode(true);
    });
    void AsyncStorage.getItem(preferenceKey(user.id)).then((value) => {
      if (!active || !value) return;
      const saved = JSON.parse(value) as Partial<ProfilePreferences>;
      setPreferences((current) => ({ ...current, ...saved }));
    }).catch(() => undefined);
    return () => { active = false; };
  }, [setOfflineMode, user.id]);

  useEffect(() => {
    let active = true;
    const refreshDeviceStatus = () => {
      void Promise.all([getRemotePushStatus(), AsyncStorage.getItem(DRIVER_GPS_STATUS_KEY)]).then(([push, gps]) => {
        if (!active) return;
        setPushStatus(push);
        setGpsStatus(gps ?? 'idle');
      }).catch((error: unknown) => console.error('Unable to load device telemetry status:', error));
    };
    refreshDeviceStatus();
    const timer = setInterval(refreshDeviceStatus, 5000);
    return () => { active = false; clearInterval(timer); };
  }, []);

  const assignedShuttle = profile?.assignedShuttleId ?? user.assignedShuttleId;
  const routeId = profile?.assignedRouteId ?? user.assignedRouteId;
  const routeName = demoRoutes.find((route) => route.id === routeId)?.name ?? routeId;
  const slowConnectionHint = getSlowConnectionHint();

  useEffect(() => {
    const size = textSizes.find((item) => item.value === preferences.textSize);
    if (size && size.scale !== textScale) setTextScale(size.scale);
    if (theme !== 'system' && preferences.darkMode !== (theme === 'dark')) setTheme(preferences.darkMode ? 'dark' : 'light');
    if (preferences.reduceMotion !== reduceMotion) setReduceMotion(preferences.reduceMotion);
  }, [preferences, reduceMotion, setReduceMotion, setTextScale, setTheme, textScale, theme]);

  const savePreferences = async (updates: Partial<ProfilePreferences>) => {
    const next = { ...preferences, ...updates };
    setPreferences(next);
    if ('textSize' in updates) {
      const size = textSizes.find((item) => item.value === next.textSize);
      if (size) setTextScale(size.scale);
    }
    if ('reduceMotion' in updates) setReduceMotion(next.reduceMotion);
    try {
      await AsyncStorage.setItem(preferenceKey(user.id), JSON.stringify(next));
    } catch (error) {
      Alert.alert('Could not save settings', error instanceof Error ? error.message : 'Local settings could not be saved.');
      return;
    }
    try {
      const updatedProfile = await api.updateProfilePreferences(user.id, next);
      setProfile(updatedProfile);
      setOfflineMode(false);
    } catch (error) {
      setOfflineMode(true);
      Alert.alert('Settings saved on this device', error instanceof Error ? error.message : 'The server could not be reached.');
    }
  };

  const chooseTheme = (choice: 'system' | 'light' | 'dark') => {
    setTheme(choice);
    void savePreferences({ darkMode: choice === 'dark' });
  };

  const simulatePayment = async (provider: PaymentProvider) => {
    setPaymentBusy(true);
    try {
      setPaymentResult(await mockPayment(provider));
    } catch (error) {
      Alert.alert('Unable to start payment', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setPaymentBusy(false);
    }
  };

  const setAlert = async (key: 'busArrivalAlerts' | 'delayNotifications' | 'tripReminders', value: boolean) => {
    if (value && !(await explainNotificationEnablement(
      'Enable shuttle alerts?',
      'PUG Shuttle will use device notifications for the alert types you enable. You can change these settings at any time.',
    ))) return;
    await savePreferences({ [key]: value });
    const next = { ...preferences, [key]: value };
    const enabled = next.busArrivalAlerts || next.delayNotifications || next.tripReminders;
    if (!value && enabled) return;
    const updateRegistration = registerRemotePushNotifications(value);
    void updateRegistration.then(setPushStatus).catch((error: unknown) => {
      console.error('Unable to update remote push registration:', error);
      Alert.alert('Push settings unavailable', 'The device notification registration could not be updated.');
    });
  };

  const sendPushTest = async () => {
    if (sendingTest) return;
    setSendingTest(true);
    try {
      const result = await api.pushTest();
      Alert.alert('Push test complete', `${result.sent} sent · ${result.failed} failed · ${result.disabledTokens} invalid tokens removed`);
    } catch (error) {
      Alert.alert('Push test failed', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setSendingTest(false);
    }
  };

  const handleSignOut = async () => {
    try {
      await signOut();
      router.replace('/login');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Please try again.';
      if (message.startsWith('You are signed out')) router.replace('/login');
      Alert.alert(message.startsWith('You are signed out') ? 'Signed out' : 'Unable to sign out', message);
    }
  };

  const pickAndUpload = async (kind: 'avatar' | 'id_document') => {
    if (uploadingMedia) return;
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) throw new Error('Allow photo library access to upload this image.');
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: kind === 'avatar',
        ...(kind === 'avatar' ? { aspect: [1, 1] as [number, number] } : {}),
        quality: 0.82,
        base64: true,
      });
      if (result.canceled || !result.assets[0]?.base64) return;
      const asset = result.assets[0];
      const mime = asset.mimeType ?? 'image/jpeg';
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(mime)) {
        throw new Error('Choose a PNG, JPEG, or WebP image.');
      }
      setUploadingMedia(kind);
      const uploaded = await api.uploadProfileMedia(kind, `data:${mime};base64,${asset.base64}`);
      setProfile((current) => current ? {
        ...current,
        ...(kind === 'avatar' ? { avatarUrl: uploaded.url } : { idDocumentUrl: uploaded.url, idVerificationStatus: 'pending' }),
      } : current);
      setOfflineMode(false);
      Alert.alert(kind === 'avatar' ? 'Profile photo updated' : 'ID submitted', kind === 'avatar' ? 'Your profile photo is now visible.' : 'Your campus ID is pending review.');
    } catch (error) {
      Alert.alert('Unable to upload image', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setUploadingMedia(null);
    }
  };

  return (
    <Page>
      <ScreenTitle title="Profile" subtitle="Your campus shuttle account" />
      <Card style={[styles.profileCard, { borderColor: colors.primary }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Change profile photo" onPress={() => void pickAndUpload('avatar')} style={[styles.avatar, { backgroundColor: colors.primarySoft }]}>
          {profile?.avatarUrl
            ? <Image source={{ uri: `${apiBaseUrl}${profile.avatarUrl}` }} style={styles.avatarImage} />
            : <UserRound size={25} color={colors.primary} />}
        </Pressable>
        <View style={styles.identity}>
          <Label style={styles.name}>{formatNameTitleCase(profile?.displayName ?? user.name)}</Label>
          <Muted>{user.role === 'student' ? 'Student index' : user.role === 'staff' ? 'Staff ID' : 'Account ID'}: {profile?.idNumber ?? user.idNumber}</Muted>
          <StatusPill label={offlineMode ? 'OFFLINE SNAPSHOT' : user.role.toUpperCase()} tone="violet" />
        </View>
      </Card>

      <Label>Assigned Shuttle</Label>
      <Card style={styles.busCard}>
        <View style={[styles.rowIcon, { backgroundColor: colors.primarySoft }]}><BusFront size={18} color={colors.primary} /></View>
        <View style={styles.copy}>
          <Label>{assignedShuttle ?? 'Fleet Operations'}</Label>
          <Muted>{routeName}</Muted>
        </View>
      </Card>

      {user.role === 'visitor' ? (
        <>
          <Label>Campus Account</Label>
          <Card style={styles.identityCard}>
            <View style={[styles.rowIcon, { backgroundColor: colors.primarySoft }]}>
              <UserRound size={18} color={colors.primary} />
            </View>
            <View style={styles.copy}>
              <Label>Sign in or register with a campus ID</Label>
              <Muted>Use your Student index or Staff ID to access your campus account.</Muted>
            </View>
            <Pressable
              accessibilityRole="button"
              onPress={() => void handleSignOut()}
              style={[styles.uploadButton, {
                backgroundColor: colors.primary,
                borderColor: colors.text,
                borderWidth: 1,
              }]}
            >
              <Text style={[styles.uploadButtonText, { color: colors.onPrimary }]}>
                Sign In or Register with Student/Staff ID
              </Text>
            </Pressable>
          </Card>
        </>
      ) : (
        <>
          <Label>Identity Verification</Label>
          <Card style={styles.identityCard}>
            {profile?.idDocumentUrl ? (
              <Image source={{ uri: `${apiBaseUrl}${profile.idDocumentUrl}` }} style={styles.idPreview} />
            ) : null}
            <View style={styles.copy}>
              <Label>Campus ID / Staff ID / Driver License</Label>
              <Muted>{profile?.idVerificationStatus === 'verified' ? 'Verified identity document' : profile?.idVerificationStatus === 'pending' ? 'Pending administrator review' : 'Upload a clear image for verification'}</Muted>
            </View>
            <StatusPill
              label={profile?.idVerificationStatus === 'verified' ? 'Verified ✓' : profile?.idVerificationStatus === 'pending' ? 'Pending Review' : 'Not submitted'}
              tone={profile?.idVerificationStatus === 'verified' ? 'green' : profile?.idVerificationStatus === 'pending' ? 'orange' : 'muted'}
            />
            <Pressable accessibilityRole="button" accessibilityLabel={uploadingMedia === 'id_document' ? 'Uploading ID document' : profile?.idDocumentUrl ? 'Replace ID document' : 'Upload ID document'} disabled={uploadingMedia !== null} onPress={() => void pickAndUpload('id_document')} style={[styles.uploadButton, { backgroundColor: colors.primary, borderColor: colors.text, borderWidth: 1, opacity: uploadingMedia !== null ? 0.6 : 1 }]}>
              <Text style={[styles.uploadButtonText, { color: colors.onPrimary }]}>{uploadingMedia === 'id_document' ? 'Uploading…' : profile?.idDocumentUrl ? 'Replace ID' : 'Upload ID'}</Text>
            </Pressable>
          </Card>
        </>
      )}

      <TransportOfficeActions />
      <SafetyButton />
      {(user.role === 'student' || user.role === 'staff') ? (
        <Pressable accessibilityRole="button" onPress={() => setSupportFormVisible(true)} style={[styles.reportButton, { backgroundColor: colors.primarySoft }]}>
          <MessageSquareWarning size={17} color={colors.primary} />
          <Text style={[styles.reportText, { color: colors.primary }]}>Report Lost Item / Issue</Text>
        </Pressable>
      ) : null}

      {FEATURES.PAYMENTS ? (
        <>
          <Label>Transport payments · demo</Label>
          <Card style={styles.paymentCard}>
            <Muted>This scaffold uses mock approvals only. No payment is charged.</Muted>
            <View style={styles.paymentRow}>
              {([
                { provider: 'MTN_MOMO', label: 'MTN MoMo' },
                { provider: 'TELECEL_CASH', label: 'Telecel Cash' },
              ] as const).map(({ provider, label }) => (
                <Pressable
                  key={provider}
                  accessibilityRole="button"
                  accessibilityLabel={`Simulate ${label} payment`}
                  disabled={paymentBusy}
                  onPress={() => void simulatePayment(provider)}
                  style={[styles.paymentAction, { backgroundColor: colors.primarySoft, opacity: paymentBusy ? 0.6 : 1 }]}
                >
                  <Text style={{ color: colors.primary, fontWeight: '800' }}>{label}</Text>
                </Pressable>
              ))}
            </View>
            {paymentResult ? (
              <Muted accessibilityLiveRegion="polite">
                Mock approved · {paymentResult.provider} · {paymentResult.reference}
              </Muted>
            ) : null}
          </Card>
        </>
      ) : null}

      <Label>Notifications</Label>
      <Card style={styles.preferencesCard}>
        <PreferenceSwitch label="Shuttle Arrival Alerts" detail="Get notified when your shuttle is close" value={preferences.busArrivalAlerts} onChange={(value) => void setAlert('busArrivalAlerts', value)} />
        <PreferenceSwitch label="Route Delay Alerts" detail="Updates when roads or routes change" value={preferences.delayNotifications} onChange={(value) => void setAlert('delayNotifications', value)} />
        <PreferenceSwitch label="Trip Reminders" detail="Daily campus shuttle schedule reminders" value={preferences.tripReminders} onChange={(value) => void setAlert('tripReminders', value)} />
        <View style={styles.leadTime}>
          <View style={styles.copy}><Label>Arrival notice lead time</Label><Muted>Notify me before the estimated stop arrival</Muted></View>
          <View style={styles.leadTimeOptions}>
            {([3, 5, 10] as const).map((minutes) => {
              const selected = preferences.notifyMinutes === minutes;
              return (
                <Pressable key={minutes} accessibilityRole="button" accessibilityState={{ selected }} onPress={() => void savePreferences({ notifyMinutes: minutes })} style={[styles.leadTimeButton, { backgroundColor: selected ? colors.primary : colors.surface, borderColor: selected ? colors.primary : colors.border }]}>
                  <Text style={{ color: selected ? colors.onPrimary : colors.text, fontSize: 12, fontWeight: '800' }}>{minutes} min</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      </Card>

      <Label>Device Telemetry & Push Status</Label>
      <Card style={styles.deviceCard}>
        <View style={styles.deviceRow}>
          <View style={styles.copy}><Label>Background GPS</Label><Muted>Driver shift location service</Muted></View>
          <StatusPill label={gpsStatus === 'background' ? 'BACKGROUND ACTIVE' : gpsStatus === 'foreground' ? 'FOREGROUND ONLY' : 'IDLE'} tone={gpsStatus === 'background' ? 'green' : gpsStatus === 'foreground' ? 'orange' : 'muted'} />
        </View>
        <View style={styles.deviceRow}>
          <View style={styles.copy}><Label>Remote Push</Label><Muted>Alert delivery to this device</Muted></View>
          <StatusPill label={pushStatusLabel(pushStatus)} tone={pushStatus === 'registered' ? 'green' : 'muted'} />
        </View>
        {user.role === 'admin' ? (
          <Pressable accessibilityRole="button" disabled={sendingTest} onPress={() => void sendPushTest()} style={[styles.testButton, { backgroundColor: colors.primary, opacity: sendingTest ? 0.6 : 1 }]}>
            <Text style={[styles.testButtonText, { color: colors.onPrimary }]}>{sendingTest ? 'Sending test…' : 'Send Test Alert'}</Text>
          </Pressable>
        ) : null}
      </Card>

      <Label>Appearance</Label>
      {FEATURES.DATA_SAVER ? (
        <Card style={styles.busCard}>
          <View style={[styles.rowIcon, { backgroundColor: colors.primarySoft }]}><Accessibility size={18} color={colors.primary} /></View>
          <View style={styles.copy}>
            <Label>Data Saver</Label>
            <Muted>{slowConnectionHint ? 'Connection looks slow; Data Saver is recommended.' : 'Use less mobile data and fewer map updates.'}</Muted>
          </View>
          <Switch accessibilityLabel="Data Saver" value={dataSaver} onValueChange={setDataSaver} trackColor={{ false: colors.border, true: colors.primary }} />
        </Card>
      ) : null}
      <Card style={styles.busCard}>
        <View style={[styles.rowIcon, { backgroundColor: colors.primarySoft }]}>{theme === 'dark' ? <Moon size={18} color={colors.primary} /> : <Sun size={18} color={colors.primary} />}</View>
        <View style={styles.copy}><Label>App theme</Label><Muted>Follow device setting or choose a theme</Muted></View>
      </Card>
      <View style={styles.themeRow}>
        {([
          { value: 'system', label: 'System' },
          { value: 'light', label: 'Light' },
          { value: 'dark', label: 'Dark' },
        ] as const).map((choice) => {
          const selected = theme === choice.value;
          return (
            <Pressable key={choice.value} accessibilityRole="button" accessibilityState={{ selected }} onPress={() => chooseTheme(choice.value)} style={[styles.themeChoice, { backgroundColor: selected ? colors.primary : colors.surface, borderColor: selected ? colors.primary : colors.border }]}>
              <Text style={{ color: selected ? colors.onPrimary : colors.text, fontSize: 14, fontWeight: '800' }}>{selected ? '✓ ' : ''}{choice.label}</Text>
            </Pressable>
          );
        })}
      </View>

      <Card style={styles.accessibilityCard}>
        <View style={styles.heading}>
          <View style={[styles.rowIcon, { backgroundColor: colors.goldSoft }]}><Accessibility size={18} color={colors.navy} /></View>
          <View style={styles.copy}><Label>Text Size</Label><Muted>Choose a comfortable reading size</Muted></View>
        </View>
        <View style={styles.sizeRow}>
          {textSizes.map((item) => {
            const selected = preferences.textSize === item.value;
            return (
              <Pressable key={item.value} onPress={() => void savePreferences({ textSize: item.value })} accessibilityRole="button" accessibilityState={{ selected }} style={[styles.sizeButton, { backgroundColor: selected ? colors.primary : colors.surface, borderColor: selected ? colors.primary : colors.border }]}>
                <Text style={{ color: selected ? colors.onPrimary : colors.text, fontSize: item.scale * 11, fontWeight: '700' }}>{selected ? '✓ ' : ''}{item.label}</Text>
              </Pressable>
            );
          })}
        </View>
      </Card>
      <Card style={styles.busCard}>
        <View style={[styles.rowIcon, { backgroundColor: colors.greenSoft }]}><Accessibility size={18} color={colors.green} /></View>
        <View style={styles.copy}><Label>Reduce Motion</Label><Muted>Minimize non-essential animation</Muted></View>
        <Switch accessibilityLabel="Reduce Motion" value={preferences.reduceMotion || reduceMotion} onValueChange={(value) => void savePreferences({ reduceMotion: value })} trackColor={{ false: colors.border, true: colors.primary }} />
      </Card>

      <Pressable onPress={() => void handleSignOut()} accessibilityRole="button" style={[styles.signOut, { borderColor: colors.border }]}>
        <LogOut size={16} color={colors.red} /><Text style={[styles.signOutText, { color: colors.red }]}>Sign out</Text>
      </Pressable>
      <SupportTicketForm visible={supportFormVisible} onClose={() => setSupportFormVisible(false)} {...(assignedShuttle ? { busId: assignedShuttle } : {})} />
    </Page>
  );
}

function pushStatusLabel(status: string): string {
  switch (status) {
    case 'registered': return 'REGISTERED';
    case 'expo-go-local-only': return 'LOCAL ALERTS · EXPO GO';
    case 'simulator': return 'SIMULATOR';
    case 'denied': return 'PERMISSION OFF';
    case 'requires-dev-build': return 'REQUIRES DEV BUILD';
    case 'web': return 'WEB · LOCAL ONLY';
    case 'error': return 'REGISTRATION ERROR';
    default: return 'NOT REGISTERED';
  }
}

function PreferenceSwitch({ label, detail, value, onChange }: { label: string; detail: string; value: boolean; onChange: (value: boolean) => void }) {
  const { colors } = useSettings();
  return (
    <View style={[styles.preferenceRow, { borderBottomColor: colors.border }]}>
      <View style={styles.copy}><Label>{label}</Label><Muted>{detail}</Muted></View>
      <Switch accessibilityLabel={label} value={value} onValueChange={onChange} trackColor={{ false: colors.border, true: colors.primary }} />
    </View>
  );
}

const styles = StyleSheet.create({
  themeRow: { flexDirection: 'row', gap: 8 },
  themeChoice: { flex: 1, minHeight: 44, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  profileCard: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 18, borderWidth: 1 },
  avatar: { width: 58, height: 58, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  avatarImage: { width: 58, height: 58, borderRadius: 20 },
  identity: { flex: 1, gap: 5 },
  name: { fontSize: 18 },
  busCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  identityCard: { gap: 10, padding: 14 },
  idPreview: { width: '100%', height: 150, borderRadius: 12, resizeMode: 'cover' },
  uploadButton: { minHeight: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  uploadButtonText: { fontSize: 12, fontWeight: '800' },
  rowIcon: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  copy: { flex: 1, gap: 3 },
  preferencesCard: { paddingHorizontal: 14 },
  deviceCard: { gap: 14, padding: 14 },
  deviceRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 },
  testButton: { minHeight: 44, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  testButtonText: { fontSize: 12, fontWeight: '800' },
  preferenceRow: { minHeight: 66, flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  leadTime: { gap: 10, paddingVertical: 12 },
  leadTimeOptions: { flexDirection: 'row', gap: 8 },
  leadTimeButton: { flex: 1, minHeight: 44, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  accessibilityCard: { gap: 14 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  sizeRow: { flexDirection: 'row', gap: 8 },
  sizeButton: { flex: 1, minHeight: 44, borderRadius: 12, borderWidth: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 4 },
  roleCard: { gap: 13 },
  roleGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  roleButton: { width: '48%', minHeight: 44, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  ssoButton: { minHeight: 44, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  ssoText: { color: '#FFFFFF', fontWeight: '800' },
  signOut: { minHeight: 44, borderWidth: 1, borderRadius: 13, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  signOutText: { fontWeight: '800', fontSize: 12 },
  reportButton: { minHeight: 46, borderRadius: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  reportText: { fontSize: 12, fontWeight: '900' },
  paymentCard: { gap: 12 },
  paymentRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  paymentAction: { minWidth: '48%', minHeight: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  footer: { textAlign: 'center', fontSize: 10 },
});
