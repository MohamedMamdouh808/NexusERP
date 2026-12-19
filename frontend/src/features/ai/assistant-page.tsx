import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { MessageSquare, Plus, Trash2 } from 'lucide-react';
import type { AiConversationSummaryDto } from '@nexuserp/shared';

import { PageHeader } from '../../components/shell/page-header';
import { Button } from '../../components/ui';
import { deleteAiConversation, listAiConversations } from '../../services/ai-client';
import { AiChatPanel } from './ai-chat-panel';
import { AiV2Panel } from './ai-v2-panel';

export function AssistantPage() {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [conversations, setConversations] = useState<AiConversationSummaryDto[]>([]);
  const [activeId, setActiveId] = useState<string | null>(searchParams.get('conversation'));
  const [loadingList, setLoadingList] = useState(true);

  useEffect(() => {
    let active = true;
    void listAiConversations().then((res) => {
      if (!active) return;
      setLoadingList(false);
      if (res.ok) {
        setConversations([...res.data.items]);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  function selectConversation(id: string | null) {
    setActiveId(id);
    if (id) {
      setSearchParams({ conversation: id }, { replace: true });
    } else {
      setSearchParams({}, { replace: true });
    }
  }

  function handleCreated(id: string, title: string) {
    const now = new Date().toISOString();
    setConversations((prev) => [{ id, title, createdAt: now, updatedAt: now }, ...prev]);
    selectConversation(id);
  }

  function handleUpdated(id: string, title: string) {
    const now = new Date().toISOString();
    setConversations((prev) => {
      const rest = prev.filter((c) => c.id !== id);
      const existing = prev.find((c) => c.id === id);
      return [
        { id, title, createdAt: existing?.createdAt ?? now, updatedAt: now },
        ...rest,
      ];
    });
  }

  async function handleDelete(id: string) {
    const res = await deleteAiConversation(id);
    if (!res.ok) return;
    setConversations((prev) => prev.filter((c) => c.id !== id));
    if (activeId === id) {
      selectConversation(null);
    }
  }

  return (
    <div className="assistant-page">
      <PageHeader
        title={t('ai.title')}
        description={t('ai.subtitle')}
        primaryAction={
          <Button variant="primary" onClick={() => selectConversation(null)}>
            <Plus size={16} aria-hidden="true" />
            <span>{t('ai.newChat')}</span>
          </Button>
        }
      />

      <AiV2Panel />

      <div className="assistant-layout">
        <aside className="assistant-sidebar" aria-label={t('ai.conversations')}>
          <div className="assistant-sidebar__header">
            <h2 className="assistant-sidebar__title">{t('ai.conversations')}</h2>
          </div>
          {loadingList ? (
            <p className="assistant-sidebar__empty">{t('common.states.loading')}</p>
          ) : conversations.length === 0 ? (
            <p className="assistant-sidebar__empty">{t('ai.noConversations')}</p>
          ) : (
            <ul className="assistant-sidebar__list">
              {conversations.map((conv) => (
                <li
                  key={conv.id}
                  className={[
                    'assistant-sidebar__item',
                    activeId === conv.id ? 'assistant-sidebar__item--active' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                >
                  <button
                    type="button"
                    className="assistant-sidebar__select"
                    onClick={() => selectConversation(conv.id)}
                  >
                    <MessageSquare size={14} aria-hidden="true" />
                    <span>{conv.title}</span>
                  </button>
                  <button
                    type="button"
                    className="assistant-sidebar__delete"
                    aria-label={t('ai.deleteConversation')}
                    title={t('ai.deleteConversation')}
                    onClick={() => void handleDelete(conv.id)}
                  >
                    <Trash2 size={14} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>

        <section className="assistant-main">
          <AiChatPanel
            conversationId={activeId}
            onConversationCreated={handleCreated}
            onConversationUpdated={handleUpdated}
          />
        </section>
      </div>
    </div>
  );
}
