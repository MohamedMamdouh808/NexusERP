import { requestJson } from '../lib/api-client';

export interface ServerNotification {
  id: string;
  organizationId: string;
  userId: string;
  type: string;
  title: string;
  body: string | null;
  recordType: string | null;
  recordId: string | null;
  readAt: string | null;
  dismissedAt: string | null;
  createdAt: string;
}

export async function listNotifications(page = 1, pageSize = 25) {
  return requestJson<{
    items: ServerNotification[];
    unreadCount: number;
    total: number;
    page: number;
    pageSize: number;
  }>(`/api/v1/notifications?page=${page}&pageSize=${pageSize}`);
}

export async function unreadNotificationCount() {
  return requestJson<{ unreadCount: number }>('/api/v1/notifications/unread-count');
}

export async function markNotificationRead(id: string) {
  return requestJson(`/api/v1/notifications/${id}/read`, { method: 'POST' });
}

export async function markAllNotificationsRead() {
  return requestJson('/api/v1/notifications/read-all', { method: 'POST' });
}

export async function dismissServerNotification(id: string) {
  return requestJson(`/api/v1/notifications/${id}/dismiss`, { method: 'POST' });
}
