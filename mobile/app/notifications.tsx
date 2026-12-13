import { Bell, Check, CheckCheck, Clock3, ShieldCheck, X } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { api, openTelemetrySocket } from '../src/api';
import { getNotificationPermission, requestNotificationPermission, scheduleLocalNotification } from '../src/notificationService';
import { explainNotificationEnablement } from '../src/notificationConsent';
import { shouldScheduleLocalNotice } from '../src/notificationSchedule';
import { demoNotifications } from '../src/mockData';
import { useSettings } from '../src/settings';
import type { NotificationItem } from '../src/types';
import { Card, IconButton, Label, Muted, Page, ScreenTitle } from '../components/ui';
import { formatAccraDate, formatAccraTime } from '../src/serviceTime';

export default function NotificationsScreen() {
  const router = useRouter();
  const { colors, user, setOfflineMode } = useSettings();
  const [feed, setFeed] = useState<{ userId: string; items: NotificationItem[] } | null>(null);
  const [permissionGranted, setPermissionGranted] = useState(false);
  const [alertPreferences, setAlertPreferences] = useState({ busArrivalAlerts: false, delayNotifications: false });
  const [busy, setBusy] = useState(false);
  const items = feed?.userId === user.id ? feed.items : demoNotifications.filter((item) => item.userId === user.id);
  const updateItems = (update: (current: NotificationItem[]) => NotificationItem[]) => {
    setFeed({ userId: user.id, items: update(items) });
  };
  const unreadCount = items.filter((item) => !item.read).length;

  useEffect(() => {
    void api.notifications(user.id).then((rows) => {
      setFeed({ userId: user.id, items: rows });
      setOfflineMode(false);
    }).catch(() => setOfflineMode(true));
    void getNotificationPermission().then(setPermissionGranted).catch(() => undefined);
    void api.profile(user.id).then((profile) => {
      setAlertPreferences({
        busArrivalAlerts: profile.preferences.busArrivalAlerts,
        delayNotifications: profile.preferences.delayNotifications,
      });
    }).catch((error: unknown) => {
      console.error('Unable to load notification preferences:', error);
    });
    return openTelemetrySocket(
      () => undefined,
      () => undefined,
      (notice) => {
        if (notice.userId !== user.id) return;
        setFeed((current) => {
          const currentItems = current?.userId === user.id ? current.items : [];
          if (currentItems.some((item) => item.id === notice.id)) return current;
          return { userId: user.id, items: [notice, ...currentItems] };
        });
        const alertsEnabled = shouldScheduleLocalNotice(notice.category, alertPreferences);
        if (alertsEnabled) {
          void getNotificationPermission().then(async (granted) => {
            if (granted) {
              await scheduleLocalNotification({
                title: notice.title,
                body: notice.message,
                data: { category: notice.category, notificationId: notice.id },
              });
            }
          }).catch((error: unknown) => {
            console.error('Unable to schedule a local shuttle alert:', error);
          });
        }
      },
      user.id,
    );
  }, [alertPreferences, user.id, setOfflineMode]);

  const enableNotifications = async () => {
    const shouldEnable = await explainNotificationEnablement(
      'Enable shuttle notifications?',
      'PUG Shuttle will show local alerts on this device for arrivals or route delays you enable. Live updates also remain in the in-app feed.',
    );
    if (!shouldEnable) return;
    const granted = await requestNotificationPermission();
    setPermissionGranted(granted);
    if (!granted) {
      Alert.alert('Notifications are off', 'You can enable notifications in your device settings.');
    } else {
      Alert.alert('Notifications enabled', 'Local notification permission is ready. This demo does not connect to a real push service.');
    }
  };

  const markRead = async (item: NotificationItem) => {
    updateItems((current) => current.map((notice) => notice.id === item.id ? { ...notice, read: true } : notice));
    try {
      await api.markNotificationRead(item.id);
    } catch (error) {
      setOfflineMode(true);
      Alert.alert('Unable to mark as read', error instanceof Error ? error.message : 'Please try again.');
    }
  };

  const markAllRead = async () => {
    setBusy(true);
    updateItems((current) => current.map((notice) => ({ ...notice, read: true })));
    try {
      await api.markAllRead(user.id);
    } catch (error) {
      setOfflineMode(true);
      Alert.alert('Unable to mark all as read', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const dismiss = async (item: NotificationItem) => {
    try {
      await api.deleteNotification(item.id);
      updateItems((current) => current.filter((notice) => notice.id !== item.id));
    } catch (error) {
      setOfflineMode(true);
      Alert.alert('Unable to dismiss notification', error instanceof Error ? error.message : 'Please try again.');
    }
  };

  return (
    <Page>
      <ScreenTitle
        title="Notifications"
        subtitle="Stay updated on bus status"
        right={<IconButton accessibilityLabel="Go back" onPress={() => router.back()}><Text style={{ color: colors.text, fontSize: 19 }}>‹</Text></IconButton>}
      />
      <Card style={styles.permissionCard}>
        <View style={[styles.permissionIcon, { backgroundColor: permissionGranted ? colors.greenSoft : colors.primarySoft }]}>{permissionGranted ? <ShieldCheck size={18} color={colors.green} /> : <Bell size={18} color={colors.primary} />}</View>
        <View style={styles.permissionCopy}><Label style={styles.permissionTitle}>{permissionGranted ? 'Notifications are enabled' : 'Never miss an update'}</Label><Muted>Device permission is optional; live alerts also arrive in-app.</Muted></View>
        {!permissionGranted ? <Pressable onPress={() => void enableNotifications()} accessibilityRole="button" style={styles.actionButton}><Text style={[styles.enable, { color: colors.primary }]}>Enable</Text></Pressable> : null}
      </Card>
      <View style={styles.feedHeader}>
        <View><Label>Recent activity</Label><Muted>{unreadCount ? `${unreadCount} unread` : 'You’re all caught up'}</Muted></View>
        {unreadCount > 0 ? <Pressable disabled={busy} onPress={() => void markAllRead()} accessibilityRole="button" style={styles.actionButton}><Text style={[styles.readAll, { color: colors.primary }]}>{busy ? 'Saving…' : 'Mark all read'}</Text></Pressable> : null}
      </View>
      {items.length === 0 ? (
        <Card style={styles.empty}><View style={[styles.emptyIcon, { backgroundColor: colors.surfaceAlt }]}><Bell size={20} color={colors.muted} /></View><Label>No notifications yet</Label><Muted>Shuttle updates will appear here.</Muted></Card>
      ) : items.map((item) => {
        const time = new Date(item.createdAt);
        const timeLabel = `${formatAccraDate(time)} · ${formatAccraTime(time)}`;
        return (
          <View key={item.id}>
            <Card style={[styles.notice, !item.read && { borderColor: colors.primary, borderWidth: 1.5 }]}>
              <Pressable style={styles.noticeContent} onPress={() => !item.read && void markRead(item)} accessibilityRole="button" accessibilityLabel={`${item.title}. ${item.read ? 'Read' : 'Unread'}`}>
                <View style={[styles.noticeIcon, { backgroundColor: item.read ? colors.surfaceAlt : colors.primarySoft }]}><Bell size={17} color={item.read ? colors.muted : colors.primary} /></View>
                <View style={styles.noticeCopy}>
                  <View style={styles.noticeTitle}><Label style={styles.noticeHeading}>{item.title}</Label>{!item.read ? <View style={[styles.unreadDot, { backgroundColor: colors.primary }]} /> : null}</View>
                  <Muted>{item.message}</Muted>
                  <View style={styles.timeRow}><Clock3 size={12} color={colors.muted} /><Muted style={styles.timeText}>{timeLabel}</Muted></View>
                </View>
                {item.read ? <Check size={15} color={colors.green} /> : null}
              </Pressable>
              <Pressable onPress={() => void dismiss(item)} accessibilityRole="button" accessibilityLabel={`Dismiss ${item.title}`} style={styles.dismiss}>
                <X size={14} color={colors.muted} /><Text style={[styles.dismissText, { color: colors.muted }]}>× Dismiss</Text>
              </Pressable>
            </Card>
          </View>
        );
      })}
      <Card style={styles.footerCard}>
        <CheckCheck size={17} color={colors.green} />
        <Muted style={styles.footerText}>Campus updates are delivered live in-app. Device notifications require permission on this device.</Muted>
      </Card>
    </Page>
  );
}

const styles = StyleSheet.create({
  permissionCard: { flexDirection: 'row', alignItems: 'center', gap: 11, padding: 14 },
  permissionIcon: { width: 39, height: 39, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  permissionCopy: { flex: 1, gap: 3 },
  permissionTitle: { fontSize: 13 },
  enable: { fontSize: 12, fontWeight: '900' },
  feedHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  readAll: { fontSize: 11, fontWeight: '800' },
  empty: { alignItems: 'center', paddingVertical: 28 },
  emptyIcon: { width: 44, height: 44, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  notice: { gap: 8, padding: 12 },
  noticeContent: { flexDirection: 'row', alignItems: 'flex-start', gap: 11 },
  noticeIcon: { width: 38, height: 38, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  noticeCopy: { flex: 1, gap: 6 },
  noticeTitle: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  noticeHeading: { fontSize: 13 },
  unreadDot: { width: 7, height: 7, borderRadius: 4 },
  timeRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 2 },
  timeText: { fontSize: 10 },
  actionButton: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
  dismiss: { alignSelf: 'flex-end', flexDirection: 'row', alignItems: 'center', gap: 3, minHeight: 44, paddingHorizontal: 8 },
  dismissText: { fontSize: 12, fontWeight: '700' },
  footerCard: { flexDirection: 'row', alignItems: 'center', gap: 9, padding: 13 },
  footerText: { flex: 1, fontSize: 10 },
});
