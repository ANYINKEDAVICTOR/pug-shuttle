import { LinearGradient } from 'expo-linear-gradient';
import { ArrowRight, BusFront, Eye, EyeOff, LockKeyhole, UserRoundSearch } from 'lucide-react-native';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Card, Label, Muted, Page } from '../components/ui';
import { ApiError, api, demoLoginRole } from '../src/api';
import { demoInstitution } from '../src/mockData';
import { useSettings } from '../src/settings';
import type { UserRole } from '../src/types';

type AuthMode = 'signin' | 'register' | 'forgot';

const roles: { value: UserRole; label: string }[] = [
  { value: 'student', label: 'Student' },
  { value: 'staff', label: 'Staff' },
  { value: 'driver', label: 'Driver' },
  { value: 'admin', label: 'Admin' },
];
const studentIndexPattern = /^[A-Z]{2,6}[/-]?\d{2,6}(?:[/-]\d{2,4})?$/i;
const staffIdPattern = /^(PUG|STF)[/-]?\d{3,5}$/i;

export default function LoginScreen() {
  const router = useRouter();
  const {
    colors, login, loginGuest, register, sessionExpiredNotice, clearSessionExpiredNotice,
  } = useSettings();
  const [role, setRole] = useState<UserRole>('student');
  const [identifier, setIdentifier] = useState('OK3902/23');
  const [pin, setPin] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [duplicateId, setDuplicateId] = useState('');
  const [authMode, setAuthMode] = useState<AuthMode>('signin');
  const [showPin, setShowPin] = useState(false);
  const [demoExpanded, setDemoExpanded] = useState(false);

  const switchMode = (next: AuthMode) => {
    setAuthMode(next);
    setError('');
    setNotice('');
    clearSessionExpiredNotice();
    setDuplicateId('');
    setShowPin(false);
  };

  const selectRole = (next: UserRole) => {
    setRole(next);
    switchMode('signin');
    setError('');
    if (next === 'student') setIdentifier('OK3902/23');
    if (next === 'staff') setIdentifier('PUG-1042');
    if (next === 'driver') setIdentifier('DRV-01');
    if (next === 'admin') setIdentifier('ADMIN-01');
  };

  const authenticate = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    clearSessionExpiredNotice();
    setDuplicateId('');
    try {
      if (authMode === 'register') {
        if (role !== 'student' && role !== 'staff') throw new Error('Only Student and Staff registration is available.');
        const normalizedIdentifier = identifier.trim().toUpperCase();
        if (role === 'student' && !studentIndexPattern.test(normalizedIdentifier)) {
          throw new Error('Enter a valid student index, for example OK3902/23.');
        }
        if (role === 'staff' && !staffIdPattern.test(normalizedIdentifier)) {
          throw new Error('Enter a valid Staff ID, for example PUG-1042.');
        }
        await register({
          role,
          identifier: normalizedIdentifier,
          name: name.trim(),
          email: email.trim(),
          pin,
        });
      } else {
        await login({ role, identifier: identifier.trim().toUpperCase(), pin });
      }
      router.replace('/(tabs)');
    } catch (loginError) {
      setError(loginError instanceof Error ? loginError.message : 'Sign-in failed. Please try again.');
      if (authMode === 'register' && loginError instanceof ApiError && loginError.code === 'ACCOUNT_ID_EXISTS') {
        setDuplicateId(identifier.trim().toUpperCase());
      }
    } finally {
      setBusy(false);
    }
  };

  const signInGuest = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    clearSessionExpiredNotice();
    setDuplicateId('');
    try {
      await loginGuest(name.trim() || undefined, email.trim() || undefined);
      router.replace('/(tabs)');
    } catch (loginError) {
      setError(loginError instanceof Error ? loginError.message : 'Visitor access failed. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const quickSignIn = async (quickRole: Exclude<UserRole, 'visitor'>) => {
    setRole(quickRole);
    switchMode('signin');
    setBusy(true);
    setError('');
    try {
      await login(demoLoginRole(quickRole));
      router.replace('/(tabs)');
    } catch (loginError) {
      setError(loginError instanceof Error ? loginError.message : 'Quick sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  const requestPinReset = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await api.forgotPin(identifier.trim());
      setNotice(result.message);
    } catch (resetError) {
      setError(resetError instanceof Error ? resetError.message : 'Could not submit a reset request.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page contentContainerStyle={styles.page}>
      <LinearGradient colors={['#16734B', '#0E5A38']} style={styles.hero}>
        <View style={styles.brandIcon}><BusFront size={25} color="#FFFFFF" /></View>
        <Text style={styles.eyebrow}>PRESBYTERIAN UNIVERSITY, GHANA</Text>
        <Text style={styles.title}>Okwahu{'\n'}Campus Shuttle</Text>
        <Text style={styles.campus}>{demoInstitution.campus} · {demoInstitution.motto}</Text>
      </LinearGradient>

      <View style={styles.welcome}>
        <Label style={styles.heading}>Welcome aboard</Label>
        <Muted>Sign in to follow your campus shuttle and service updates.</Muted>
      </View>

      <View style={[styles.rolePicker, { backgroundColor: colors.surfaceAlt }]}>
        {roles.filter((item) => authMode !== 'register' || item.value === 'student' || item.value === 'staff').map((item) => {
          const selected = role === item.value;
          return (
            <Pressable
              key={item.value}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => selectRole(item.value)}
              style={[styles.roleItem, selected && { backgroundColor: colors.surface }]}
            >
              <Text style={[styles.roleText, { color: selected ? colors.primary : colors.muted }]}>{item.label}</Text>
            </Pressable>
          );
        })}
      </View>

      <Card style={styles.form}>
        <View style={styles.field}>
          <Text style={[styles.fieldLabel, { color: colors.text }]}>
            {role === 'student' ? 'Student index' : role === 'staff' ? 'Staff ID' : role === 'driver' ? 'Driver ID' : 'Administrator ID'}
          </Text>
          <TextInput
            accessibilityLabel={`${role} account ID`}
            autoCapitalize="characters"
            autoCorrect={false}
            onChangeText={(value) => {
              setIdentifier(value);
              setDuplicateId('');
            }}
            placeholder={role === 'student' ? 'OK3902/23' : role === 'staff' ? 'PUG-1042' : role === 'driver' ? 'DRV-01' : 'ADMIN-01'}
            placeholderTextColor={colors.muted}
            style={[styles.input, { backgroundColor: colors.surfaceAlt, borderColor: colors.border, color: colors.text }]}
            value={identifier}
          />
        </View>
        {authMode === 'register' ? (
          <>
            <View style={styles.field}>
              <Text style={[styles.fieldLabel, { color: colors.text }]}>Full name</Text>
              <TextInput accessibilityLabel="Full name" autoComplete="name" onChangeText={setName} placeholder="Your name" placeholderTextColor={colors.muted} style={[styles.input, { backgroundColor: colors.surfaceAlt, borderColor: colors.border, color: colors.text }]} value={name} />
            </View>
            <View style={styles.field}>
              <Text style={[styles.fieldLabel, { color: colors.text }]}>Email</Text>
              <TextInput accessibilityLabel="Email" autoCapitalize="none" autoComplete="email" keyboardType="email-address" onChangeText={setEmail} placeholder="you@example.com" placeholderTextColor={colors.muted} style={[styles.input, { backgroundColor: colors.surfaceAlt, borderColor: colors.border, color: colors.text }]} value={email} />
            </View>
          </>
        ) : null}
        {authMode !== 'forgot' ? (
          <View style={styles.field}>
            <Text style={[styles.fieldLabel, { color: colors.text }]}>
              {authMode === 'register' ? 'Create PIN (6+ characters)' : 'PIN / Password'}
            </Text>
            <View style={[styles.pinField, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}>
              <LockKeyhole size={17} color={colors.muted} />
              <TextInput
                accessibilityLabel="PIN or password"
                autoCapitalize="none"
                onChangeText={setPin}
                secureTextEntry={!showPin}
                style={[styles.pinInput, { color: colors.text }]}
                value={pin}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={showPin ? 'Hide PIN' : 'Show PIN'}
                onPress={() => setShowPin((visible) => !visible)}
                style={styles.pinVisibility}
              >
                {showPin ? <EyeOff size={18} color={colors.muted} /> : <Eye size={18} color={colors.muted} />}
              </Pressable>
            </View>
            <Muted>{pin.length}/6 characters</Muted>
          </View>
        ) : (
          <Muted>Enter the Student index or Staff ID for the account needing a PIN reset.</Muted>
        )}

        {error ? <Text accessibilityRole="alert" style={[styles.error, { color: colors.red }]}>{error}</Text> : null}
        {sessionExpiredNotice || notice ? (
          <Text accessibilityRole="alert" style={[styles.notice, { color: colors.primary }]}>
            {sessionExpiredNotice || notice}
          </Text>
        ) : null}
        {duplicateId ? (
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => {
              switchMode('signin');
              setIdentifier(duplicateId);
              setPin('');
            }}
            style={[styles.duplicateButton, { borderColor: colors.primary }]}
          >
            <Text style={[styles.duplicateText, { color: colors.primary }]}>Sign in with {duplicateId}</Text>
          </Pressable>
        ) : null}
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={() => void (authMode === 'forgot' ? requestPinReset() : authenticate())}
          style={({ pressed }) => [styles.submitOuter, { opacity: busy ? 0.7 : pressed ? 0.85 : 1 }]}
        >
          <LinearGradient colors={['#16734B', '#0E5A38']} style={styles.submit}>
            {busy
              ? <ActivityIndicator color="#FFFFFF" />
              : <><Text style={styles.submitText}>{authMode === 'register' ? 'Create account' : authMode === 'forgot' ? 'Send reset request' : 'Sign in'}</Text><ArrowRight size={18} color="#FFFFFF" /></>}
          </LinearGradient>
        </Pressable>
        {authMode === 'signin' && (role === 'student' || role === 'staff') ? (
          <>
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              onPress={() => switchMode('register')}
              style={[styles.ssoButton, { borderColor: colors.border }]}
            >
              <Text style={[styles.ssoText, { color: colors.text }]}>Create a Student / Staff account</Text>
            </Pressable>
            <Pressable accessibilityRole="button" disabled={busy} onPress={() => switchMode('forgot')} style={styles.textLink}>
              <Text style={[styles.ssoText, { color: colors.primary, textAlign: 'center' }]}>Forgot PIN? Contact the Transport Office</Text>
            </Pressable>
          </>
        ) : null}
        {authMode !== 'signin' ? (
          <Pressable accessibilityRole="button" disabled={busy} onPress={() => switchMode('signin')} style={[styles.ssoButton, { borderColor: colors.border }]}>
            <Text style={[styles.ssoText, { color: colors.text }]}>Back to Sign In</Text>
          </Pressable>
        ) : null}
        {authMode === 'signin' ? (
          <View style={styles.visitorAccess}>
            <Muted>No account yet? Explore campus as a visitor.</Muted>
            <Pressable accessibilityRole="button" disabled={busy} onPress={() => void signInGuest()} style={[styles.guestButton, { borderColor: colors.border }]}>
              <UserRoundSearch size={16} color={colors.primary} />
              <Text style={[styles.ssoText, { color: colors.text }]}>Explore Campus as Visitor</Text>
            </Pressable>
          </View>
        ) : null}
      </Card>

      {process.env.EXPO_PUBLIC_APP_ENV !== 'production'
        && process.env.NODE_ENV !== 'production'
        && authMode === 'signin' ? (
        <View style={styles.footer}>
          <Pressable accessibilityRole="button" onPress={() => setDemoExpanded((value) => !value)}>
            <Muted>{demoExpanded ? 'Hide' : 'Quick demo sign-in'} · development only</Muted>
          </Pressable>
          {demoExpanded ? (
            <View style={styles.demoChoices}>
              {roles.map((item) => (
                <Pressable
                  key={item.value}
                  accessibilityRole="button"
                  accessibilityLabel={`Quick sign-in as ${item.label}`}
                  disabled={busy}
                  onPress={() => void quickSignIn(item.value as Exclude<UserRole, 'visitor'>)}
                  style={[styles.demoChoice, { backgroundColor: colors.surfaceAlt }]}
                >
                  <Text style={[styles.ssoText, { color: colors.primary }]}>{item.label}</Text>
                </Pressable>
              ))}
              <Muted>Seeded accounts use the configured INITIAL_ACCOUNT_PIN.</Muted>
            </View>
          ) : null}
        </View>
      ) : null}
    </Page>
  );
}

const styles = StyleSheet.create({
  page: { justifyContent: 'center', paddingTop: 24 },
  hero: { borderRadius: 28, padding: 24, minHeight: 224, justifyContent: 'flex-end', gap: 8 },
  brandIcon: { width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.18)', marginBottom: 8 },
  eyebrow: { color: '#D5EDE0', fontSize: 10, fontWeight: '800', letterSpacing: 1.1 },
  title: { color: '#FFFFFF', fontSize: 31, lineHeight: 35, fontWeight: '900', letterSpacing: -0.8 },
  campus: { color: '#E2F0E7', fontSize: 11 },
  welcome: { gap: 5, marginTop: 2 },
  heading: { fontSize: 21, fontWeight: '800' },
  rolePicker: { borderRadius: 15, padding: 4, flexDirection: 'row' },
  roleItem: { flex: 1, minHeight: 44, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  roleText: { fontSize: 12, fontWeight: '800' },
  form: { gap: 14, padding: 16 },
  field: { gap: 7 },
  fieldLabel: { fontSize: 12, fontWeight: '800' },
  input: { height: 48, borderRadius: 13, borderWidth: 1, paddingHorizontal: 13, fontSize: 14 },
  pinField: { minHeight: 48, borderRadius: 13, borderWidth: 1, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 13, gap: 10 },
  pinInput: { flex: 1, fontSize: 16, letterSpacing: 5 },
  pinVisibility: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  duplicateButton: { minHeight: 44, borderWidth: 1, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  duplicateText: { fontSize: 12, fontWeight: '800' },
  visitorAccess: { gap: 8, alignItems: 'center' },
  demoAccount: { minHeight: 58, borderRadius: 14, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 10 },
  accountCopy: { gap: 3 },
  error: { fontSize: 12, lineHeight: 17 },
  notice: { fontSize: 12, lineHeight: 17 },
  submitOuter: { borderRadius: 14, overflow: 'hidden', marginTop: 2 },
  submit: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9 },
  submitText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  ssoButton: { minHeight: 44, borderWidth: 1, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  ssoText: { fontSize: 12, fontWeight: '800' },
  textLink: { minHeight: 44, justifyContent: 'center' },
  guestButton: { minHeight: 44, borderWidth: 1, borderRadius: 13, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8 },
  footer: { alignItems: 'center', gap: 8, marginTop: -4 },
  demoChoices: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 7 },
  demoChoice: { minHeight: 44, borderRadius: 11, paddingHorizontal: 11, paddingVertical: 8, justifyContent: 'center' },
});
