import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';

import {
  dismissNotification,
  readNotifications,
  subscribeNotifications,
  type Notification,
} from '../../lib/notifications';
import {
  dismissServerNotification,
  listNotifications,
  markAllNotificationsRead,
  type ServerNotification,
} from '../../services/notifications-client';
import { Icon } from '../ui/icon';

function toLocal(item: ServerNotification): Notification {
  return {
    id: item.id,
    severity: 'info',
    message: item.body ? `${item.title}: ${item.body}` : item.title,
    createdAt: new Date(item.createdAt).getTime(),
    dismissed: item.readAt !== null || item.dismissedAt !== null,
  };
}

/** Bell + panel. Server-backed notifications are source of truth; local pushes are kept as a cache. */
export function NotificationsBell() {
  const { t } = useTranslation();
  const local = useSyncExternalStore(subscribeNotifications, readNotifications);
  const [server, setServer] = useState<Notification[]>([]);
  const [open, setOpen] = useState(false);

  const load = useCallback(async () => {
    const result = await listNotifications();
    if (result.ok) setServer(result.data.items.map(toLocal));
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const serverIds = new Set(server.map((item) => item.id));
  const items = [...server, ...local.filter((item) => !serverIds.has(item.id))];
  const unread = items.filter((item) => !item.dismissed);
  const isServerId = (id: string) => serverIds.has(id);

  return (
    <div className="top-bar__notifications">
      <button
        type="button"
        className="top-bar__notifications-button"
        aria-label={t('shell.topBar.notifications')}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <Icon name="notifications" />
        {unread.length > 0 && (
          <span
            className="top-bar__notifications-badge"
            aria-label={t('shell.notifications.unread', { count: unread.length })}
          >
            {unread.length > 9 ? '9+' : unread.length}
          </span>
        )}
      </button>
      {open && (
        <div
          className="top-bar__notifications-panel"
          role="dialog"
          aria-modal="true"
          aria-label={t('shell.notifications.title')}
        >
          <div className="top-bar__notifications-head">
            <h3>{t('shell.notifications.title')}</h3>
            {unread.length > 0 && (
              <button
                type="button"
                className="top-bar__notifications-clear"
                onClick={async () => {
                  for (const item of items)
                    if (!item.dismissed && !isServerId(item.id)) dismissNotification(item.id);
                  await markAllNotificationsRead();
                  await load();
                }}
              >
                {t('shell.notifications.markRead')}
              </button>
            )}
          </div>
          {items.length === 0 ? (
            <p className="top-bar__notifications-empty">{t('shell.notifications.empty')}</p>
          ) : (
            <ul className="top-bar__notifications-list">
              {items.map((item) => (
                <li
                  key={item.id}
                  className={`top-bar__notifications-item top-bar__notifications-item--${item.severity}${item.dismissed ? ' top-bar__notifications-item--dismissed' : ''}`}
                >
                  <span className="top-bar__notifications-message">{item.message}</span>
                  <button
                    type="button"
                    className="top-bar__notifications-dismiss"
                    aria-label={t('shell.notifications.dismiss')}
                    onClick={async () => {
                      if (isServerId(item.id)) {
                        await dismissServerNotification(item.id);
                        await load();
                      } else dismissNotification(item.id);
                    }}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
