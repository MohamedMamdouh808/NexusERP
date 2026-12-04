import { useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';

import {
  dismissNotification,
  readNotifications,
  subscribeNotifications,
} from '../../lib/notifications';
import { Icon } from '../ui/icon';

/**
 * The bell in the top bar: a badge with the unread count and a panel that
 * lists the centre's notifications newest first, with dismiss per item.
 */
export function NotificationsBell() {
  const { t } = useTranslation();
  const items = useSyncExternalStore(subscribeNotifications, readNotifications);
  const unread = items.filter((item) => !item.dismissed);
  const [open, setOpen] = useState(false);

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
          <span className="top-bar__notifications-badge" aria-label={t('shell.notifications.unread', { count: unread.length })}>
            {unread.length > 9 ? '9+' : unread.length}
          </span>
        )}
      </button>
      {open && (
        <div className="top-bar__notifications-panel" role="dialog" aria-modal="true" aria-label={t('shell.notifications.title')}>
          <div className="top-bar__notifications-head">
            <h3>{t('shell.notifications.title')}</h3>
            {items.length > 0 && unread.length > 0 && (
              <button
                type="button"
                className="top-bar__notifications-clear"
                onClick={() => {
                  for (const item of items) if (!item.dismissed) dismissNotification(item.id);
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
                    onClick={() => dismissNotification(item.id)}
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
