import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Maximize2, Plus, Sparkles, X } from 'lucide-react';
import { AiChatPanel } from './ai-chat-panel';

export interface AiDrawerProps {
  readonly open: boolean;
  readonly onClose: () => void;
}

export function AiDrawer({ open, onClose }: AiDrawerProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [conversationId, setConversationId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  function handleExpand() {
    onClose();
    navigate(conversationId ? `/assistant?conversation=${conversationId}` : '/assistant');
  }

  return (
    <div className="ai-drawer" role="dialog" aria-modal="true" aria-label={t('ai.drawerLabel')}>
      <button
        type="button"
        className="ai-drawer__backdrop"
        aria-label={t('ai.closeDrawer')}
        onClick={onClose}
      />
      <aside className="ai-drawer__panel">
        <header className="ai-drawer__header">
          <div className="ai-drawer__title-group">
            <Sparkles size={18} aria-hidden="true" className="ai-drawer__icon" />
            <h2 className="ai-drawer__title">{t('ai.title')}</h2>
          </div>
          <div className="ai-drawer__header-actions">
            <button
              type="button"
              className="ai-drawer__icon-btn"
              title={t('ai.newChat')}
              aria-label={t('ai.newChat')}
              onClick={() => setConversationId(null)}
            >
              <Plus size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="ai-drawer__icon-btn"
              title={t('ai.openFullPage')}
              aria-label={t('ai.openFullPage')}
              onClick={handleExpand}
            >
              <Maximize2 size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="ai-drawer__icon-btn"
              title={t('ai.closeDrawer')}
              aria-label={t('ai.closeDrawer')}
              onClick={onClose}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        </header>
        <div className="ai-drawer__body">
          <AiChatPanel
            compact
            conversationId={conversationId}
            onConversationCreated={(id) => setConversationId(id)}
            onNavigate={onClose}
          />
        </div>
      </aside>
    </div>
  );
}
