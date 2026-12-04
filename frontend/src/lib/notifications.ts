/**
 * The notifications centre store.
 *
 * Pages push to this store (`pushNotification`) instead of holding toasts in
 * every component; the bell in the top bar opens the centre, where unread and
 * dismissed items are listed. It is deliberately separate from the toast
 * stack: a toast says something right now, a notification is something a
 * member may look at a little later - and the two need different lifecycles.
 */

export type NotificationSeverity = 'success' | 'warning' | 'error' | 'info';

export interface Notification {
  readonly id: string;
  readonly severity: NotificationSeverity;
  readonly message: string;
  readonly createdAt: number;
  readonly dismissed?: boolean;
}

type Listener = () => void;

const listeners = new Set<Listener>();
let items: Notification[] = [];

function emit(): void {
  for (const listener of listeners) listener();
}

export function pushNotification(message: string, severity: NotificationSeverity = 'info'): void {
  items = [
    {
      id: `notif-${items.length}-${Date.now()}`,
      severity,
      message,
      createdAt: Date.now(),
    },
    ...items.slice(0, 9), // keep the newest ten
  ];
  emit();
}

export function dismissNotification(id: string): void {
  items = items.map((item) => (item.id === id ? { ...item, dismissed: true } : item));
  emit();
}

export function clearNotifications(): void {
  items = [];
  emit();
}

export function subscribeNotifications(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function readNotifications(): readonly Notification[] {
  return items;
}

export function countUnreadNotifications(): number {
  return items.filter((item) => !item.dismissed).length;
}
