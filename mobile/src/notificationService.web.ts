import type { LocalNotification, RemotePushStatus } from './notificationService.native';

const timers = new Map<string, ReturnType<typeof setTimeout>>();

export async function registerRemotePushNotifications(_enabled = true): Promise<RemotePushStatus> {
  return 'web';
}

export async function unregisterRemotePushNotifications(): Promise<void> {}

export async function getRemotePushStatus(): Promise<RemotePushStatus> {
  return 'web';
}

function browserNotificationConstructor(): typeof Notification | null {
  return typeof window !== 'undefined' && 'Notification' in window ? window.Notification : null;
}

export async function getNotificationPermission(): Promise<boolean> {
  return browserNotificationConstructor()?.permission === 'granted';
}

export async function requestNotificationPermission(): Promise<boolean> {
  const BrowserNotification = browserNotificationConstructor();
  if (!BrowserNotification) return false;
  return (await BrowserNotification.requestPermission()) === 'granted';
}

export async function scheduleLocalNotification(notification: LocalNotification): Promise<string> {
  const BrowserNotification = browserNotificationConstructor();
  if (!BrowserNotification || BrowserNotification.permission !== 'granted') {
    throw new Error('Enable browser notifications to receive stop alerts.');
  }
  const identifier = `web-notification-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const show = () => {
    timers.delete(identifier);
    new BrowserNotification(notification.title, { body: notification.body, data: notification.data });
  };
  if (notification.delaySeconds && notification.delaySeconds > 0) {
    timers.set(identifier, setTimeout(show, notification.delaySeconds * 1000));
  } else {
    show();
  }
  return identifier;
}

export async function cancelLocalNotification(identifier: string): Promise<void> {
  const timer = timers.get(identifier);
  if (timer) clearTimeout(timer);
  timers.delete(identifier);
}

export function setNotificationHandler(): void {}

export function addNotificationResponseListener(
  _onResponse: (data: Record<string, unknown>) => void,
): { remove: () => void } {
  return { remove: () => undefined };
}
