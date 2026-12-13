import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useColorScheme } from 'react-native';
import { palette } from '../constants/Colors';
import { api, apiBaseUrl, isNetworkError } from './api';
import { FEATURES } from './config';
import { unregisterRemotePushNotifications } from './notificationService';
import { stopDriverLocationTracking } from './locationService';
import { demoUsers } from './mockData';
import type { DemoSession, LoginCredentials, User } from './types';
import {
  ACTIVE_DRIVER_SHIFT_KEY,
  API_BASE_URL_KEY,
  SESSION_KEY,
} from './storageKeys';

export type ThemeChoice = 'system' | 'light' | 'dark';

type Palette = { [Key in keyof typeof palette.light]: string };

interface Preferences {
  theme: ThemeChoice;
  textScale: number;
  reduceMotion: boolean;
  dataSaver: boolean;
}

interface SettingsContextValue {
  colors: Palette;
  isDark: boolean;
  theme: ThemeChoice;
  textScale: number;
  reduceMotion: boolean;
  dataSaver: boolean;
  user: User;
  signedIn: boolean;
  hydrated: boolean;
  offlineMode: boolean;
  sessionExpiredNotice: string;
  clearSessionExpiredNotice: () => void;
  toastMessage: string | null;
  showToast: (message: string) => void;
  clearToast: (message: string) => void;
  setTheme: (theme: ThemeChoice) => void;
  setTextScale: (value: number) => void;
  setReduceMotion: (value: boolean) => void;
  setDataSaver: (value: boolean) => void;
  login: (credentials: LoginCredentials) => Promise<DemoSession>;
  loginGuest: (name?: string, email?: string) => Promise<DemoSession>;
  register: (details: { role: 'student' | 'staff'; identifier: string; name: string; email: string; pin: string; phone?: string }) => Promise<DemoSession>;
  signOut: () => Promise<void>;
  setOfflineMode: (offline: boolean) => void;
}

const PREFERENCES_KEY = 'pug-shuttle.preferences.v2';
const defaultPreferences: Preferences = { theme: 'system', textScale: 1, reduceMotion: false, dataSaver: false };
const SettingsContext = createContext<SettingsContextValue | null>(null);

function isTheme(value: unknown): value is ThemeChoice {
  return value === 'system' || value === 'light' || value === 'dark';
}

export function SettingsProvider({ children }: React.PropsWithChildren) {
  const [theme, setThemeState] = useState<ThemeChoice>(defaultPreferences.theme);
  const [textScale, setTextScaleState] = useState(defaultPreferences.textScale);
  const [reduceMotion, setReduceMotionState] = useState(defaultPreferences.reduceMotion);
  const [dataSaver, setDataSaverState] = useState(defaultPreferences.dataSaver);
  const [user, setUser] = useState<User>(demoUsers[0]!);
  const [signedIn, setSignedIn] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [offlineMode, setOfflineMode] = useState(false);
  const [sessionExpiredNotice, setSessionExpiredNotice] = useState('');
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const authExpired = useRef(false);
  const setOfflineModeSafely = useCallback((offline: boolean) => {
    if (offline && authExpired.current) return;
    setOfflineMode(offline);
  }, []);
  const showToast = useCallback((message: string) => {
    setToastMessage((current) => current === message ? current : message);
  }, []);
  const clearToast = useCallback((message: string) => {
    setToastMessage((current) => current === message ? null : current);
  }, []);
  const clearSessionExpiredNotice = useCallback(() => setSessionExpiredNotice(''), []);
  const systemScheme = useColorScheme();
  const isDark = theme === 'dark' || (theme === 'system' && systemScheme === 'dark');
  const activeDataSaver = FEATURES.DATA_SAVER && dataSaver;

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const [preferencesValue, sessionValue] = await Promise.all([
          AsyncStorage.getItem(PREFERENCES_KEY),
          AsyncStorage.getItem(SESSION_KEY),
        ]);
        await AsyncStorage.setItem(API_BASE_URL_KEY, apiBaseUrl);
        if (!active) return;
        if (preferencesValue) {
          const stored = JSON.parse(preferencesValue) as Partial<Preferences>;
          if (isTheme(stored.theme)) setThemeState(stored.theme);
          if (typeof stored.textScale === 'number') setTextScaleState(Math.max(1, Math.min(1.3, stored.textScale)));
          if (typeof stored.reduceMotion === 'boolean') setReduceMotionState(stored.reduceMotion);
          if (typeof stored.dataSaver === 'boolean') setDataSaverState(stored.dataSaver);
        }
        if (sessionValue) {
          const saved = JSON.parse(sessionValue) as Partial<DemoSession>;
          const restored = saved.user;
          if (restored && typeof saved.token === 'string'
            && typeof restored.id === 'string' && typeof restored.role === 'string') {
            api.setSessionToken(saved.token, restored.role as User['role'], restored.name);
            setUser(restored as User);
            setSignedIn(true);
          }
        }
      } catch {
        if (active) setOfflineModeSafely(true);
      } finally {
        if (active) setHydrated(true);
      }
    })();
    return () => { active = false; };
  }, [setOfflineModeSafely]);

  const persist = useCallback((next: Partial<Preferences>) => {
    const stored: Preferences = {
      theme,
      textScale,
      reduceMotion,
      dataSaver: activeDataSaver,
      ...next,
    };
    void AsyncStorage.setItem(PREFERENCES_KEY, JSON.stringify(stored)).catch(() => {
      setOfflineModeSafely(true);
    });
  }, [theme, textScale, reduceMotion, activeDataSaver, setOfflineModeSafely]);

  const setTheme = useCallback((next: ThemeChoice) => {
    setThemeState(next);
    persist({ theme: next });
  }, [persist]);

  const setTextScale = useCallback((next: number) => {
    const bounded = Math.max(1, Math.min(1.3, next));
    setTextScaleState(bounded);
    persist({ textScale: bounded });
  }, [persist]);

  const setReduceMotion = useCallback((next: boolean) => {
    setReduceMotionState(next);
    persist({ reduceMotion: next });
  }, [persist]);

  const setDataSaver = useCallback((next: boolean) => {
    setDataSaverState(next);
    persist({ dataSaver: next });
  }, [persist]);

  const activateSession = useCallback(async (session: DemoSession) => {
    api.setSessionToken(session.token, session.user.role, session.user.name);
    authExpired.current = false;
    setSessionExpiredNotice('');
    setUser(session.user);
    setSignedIn(true);
    setOfflineModeSafely(false);
    try {
      await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(session));
    } catch (error) {
      console.error('Unable to persist the active session:', error);
      setOfflineModeSafely(true);
    }
    void AsyncStorage.setItem(API_BASE_URL_KEY, apiBaseUrl).catch((error: unknown) => {
      console.error('Unable to persist the API base URL:', error);
      setOfflineModeSafely(true);
    });
    return session;
  }, [setOfflineModeSafely]);

  const expireSession = useCallback(async () => {
    authExpired.current = true;
    setSessionExpiredNotice('Your session expired. Please sign in again.');
    setOfflineMode(false);
    setSignedIn(false);
    setUser(demoUsers[0]!);
    try {
      await AsyncStorage.removeItem(SESSION_KEY);
      await AsyncStorage.setItem(ACTIVE_DRIVER_SHIFT_KEY, 'false');
      await stopDriverLocationTracking();
    } catch (error) {
      console.error('Unable to finish expired-session cleanup:', error);
    }
  }, []);

  useEffect(() => {
    api.setAuthHandlers({
      onSessionUpdated: async (session) => { await activateSession(session); },
      onSessionExpired: expireSession,
    });
    return () => api.setAuthHandlers(null);
  }, [activateSession, expireSession]);

  const login = useCallback(async (credentials: LoginCredentials) => {
    try {
      const session = await api.login(credentials);
      return await activateSession(session);
    } catch (error) {
      if (isNetworkError(error)) setOfflineModeSafely(true);
      throw error;
    }
  }, [activateSession, setOfflineModeSafely]);

  const loginGuest = useCallback(async (name?: string, email?: string) => {
    try {
      const session = await api.guest(name, email);
      return await activateSession(session);
    } catch (error) {
      if (isNetworkError(error)) setOfflineModeSafely(true);
      throw error;
    }
  }, [activateSession, setOfflineModeSafely]);

  const register = useCallback(async (details: {
    role: 'student' | 'staff';
    identifier: string;
    name: string;
    email: string;
    pin: string;
    phone?: string;
  }) => {
    try {
      const session = await api.register(details);
      return await activateSession(session);
    } catch (error) {
      if (isNetworkError(error)) setOfflineModeSafely(true);
      throw error;
    }
  }, [activateSession, setOfflineModeSafely]);

  const signOut = useCallback(async () => {
    const cleanupErrors: string[] = [];
    try {
      await AsyncStorage.setItem(ACTIVE_DRIVER_SHIFT_KEY, 'false');
      await stopDriverLocationTracking();
    } catch (error) {
      cleanupErrors.push(error instanceof Error ? `GPS cleanup: ${error.message}` : 'GPS cleanup failed.');
    }
    try {
      await unregisterRemotePushNotifications();
    } catch (error) {
      cleanupErrors.push(error instanceof Error ? `Push cleanup: ${error.message}` : 'Push cleanup failed.');
    }
    await AsyncStorage.removeItem(SESSION_KEY);
    api.setSessionToken(null);
    authExpired.current = false;
    setSessionExpiredNotice('');
    setSignedIn(false);
    setUser(demoUsers[0]!);
    if (cleanupErrors.length > 0) {
      setOfflineModeSafely(true);
      throw new Error(`You are signed out, but device cleanup needs attention. ${cleanupErrors.join(' ')}`);
    }
  }, [setOfflineModeSafely]);

  const value = useMemo<SettingsContextValue>(() => ({
    colors: isDark ? palette.dark : palette.light,
    isDark,
    theme,
    textScale,
    reduceMotion,
    dataSaver: activeDataSaver,
    user,
    signedIn,
    hydrated,
    offlineMode,
    sessionExpiredNotice,
    clearSessionExpiredNotice,
    toastMessage,
    showToast,
    clearToast,
    setTheme,
    setTextScale,
    setReduceMotion,
    setDataSaver,
    login,
    loginGuest,
    register,
    signOut,
    setOfflineMode: setOfflineModeSafely,
  }), [
    isDark, theme, textScale, reduceMotion, activeDataSaver, user, signedIn, hydrated, offlineMode,
    sessionExpiredNotice, clearSessionExpiredNotice, toastMessage, showToast, clearToast,
    setTheme, setTextScale, setReduceMotion, setDataSaver, login, loginGuest, register, signOut,
    setOfflineModeSafely,
  ]);

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings(): SettingsContextValue {
  const context = useContext(SettingsContext);
  if (!context) throw new Error('useSettings must be used within SettingsProvider');
  return context;
}

export function scaledSize(value: number, scale: number): number {
  return Math.round(value * scale);
}
