import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Check, ExternalLink, Send, Sparkles, X } from 'lucide-react';
import type {
  AiConversationDetailDto,
  AiMessageDto,
  AiProposedActionDto,
  AiRouteContext,
  AiStatusDto,
} from '@nexuserp/shared';

import {
  cancelAiAction,
  confirmAiAction,
  createAiConversation,
  getAiConversation,
  getAiStatus,
  sendAiMessageStream,
} from '../../services/ai-client';
import { Badge, Button } from '../../components/ui';

export interface AiChatPanelProps {
  readonly conversationId: string | null;
  readonly onConversationCreated?: (id: string, title: string) => void;
  readonly onConversationUpdated?: (id: string, title: string) => void;
  readonly onNavigate?: () => void;
  readonly compact?: boolean;
}

function starterCategoryForPath(pathname: string): string {
  if (pathname === '/' || pathname === '') return 'overview';
  if (pathname.startsWith('/invoicing')) return 'invoicing';
  if (pathname.startsWith('/inventory')) return 'inventory';
  if (pathname.startsWith('/sales')) return 'sales';
  if (pathname.startsWith('/purchasing')) return 'purchasing';
  if (pathname.startsWith('/products')) return 'products';
  return 'default';
}

function buildRouteContext(pathname: string, language: string): AiRouteContext {
  const parts = pathname.split('/').filter(Boolean);
  const entityType = parts[0] && parts[0] !== 'assistant' ? parts[0] : undefined;
  const entityId =
    parts[1] && parts[1] !== 'new' && parts[1] !== 'payments' && parts[1] !== 'shipments'
      ? parts[1]
      : undefined;
  return {
    pathname,
    ...(entityType ? { entityType } : {}),
    ...(entityId ? { entityId } : {}),
    locale: language.startsWith('ar') ? 'ar' : 'en',
  };
}

function formatPayloadEntries(payload: Record<string, unknown>): Array<[string, string]> {
  const hiddenKeys = new Set(['categoryId', 'unitId', 'customerId', 'supplierId', 'warehouseId', 'productId']);
  return Object.entries(payload)
    .filter(([key, val]) => !hiddenKeys.has(key) && val !== undefined && val !== null && val !== '')
    .map(([key, val]) => {
      const label = key.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());
      if (Array.isArray(val)) {
        return [label, `${val.length} item${val.length === 1 ? '' : 's'}`];
      }
      if (typeof val === 'boolean') {
        return [label, val ? 'Yes' : 'No'];
      }
      return [label, String(val)];
    });
}

function actionTone(status: AiProposedActionDto['status']): 'info' | 'success' | 'neutral' | 'destructive' {
  switch (status) {
    case 'CONFIRMED':
      return 'success';
    case 'CANCELLED':
      return 'neutral';
    case 'FAILED':
      return 'destructive';
    default:
      return 'info';
  }
}

function renderInlineMarkdown(text: string): ReactNode[] {
  const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g);
  return tokens.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={idx}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code key={idx} className="mono">
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return <em key={idx}>{part.slice(1, -1)}</em>;
    }
    return part;
  });
}

function renderFormattedMessage(text: string): ReactNode {
  const lines = text.split('\n');
  return lines.map((rawLine, idx) => {
    const line = rawLine.trim();
    if (!line) return <br key={idx} />;
    if (/^-{3,}$/.test(line)) return <hr key={idx} className="ai-message__hr" />;
    const headingMatch = line.match(/^#{1,4}\s+(.*)$/);
    if (headingMatch) {
      return (
        <div key={idx} className="ai-message__heading">
          {renderInlineMarkdown(headingMatch[1])}
        </div>
      );
    }
    const bulletMatch = line.match(/^[-*•]\s+(.*)$/);
    if (bulletMatch) {
      return (
        <div key={idx} className="ai-message__bullet">
          <span>•</span>
          <span>{renderInlineMarkdown(bulletMatch[1])}</span>
        </div>
      );
    }
    return (
      <div key={idx} className="ai-message__line">
        {renderInlineMarkdown(line)}
      </div>
    );
  });
}

export function AiChatPanel({
  conversationId,
  onConversationCreated,
  onConversationUpdated,
  onNavigate,
  compact = false,
}: AiChatPanelProps) {
  const { t, i18n } = useTranslation();
  const location = useLocation();
  const [status, setStatus] = useState<AiStatusDto | null>(null);
  const [messages, setMessages] = useState<AiMessageDto[]>([]);
  const [loadingConversation, setLoadingConversation] = useState(false);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [activeTool, setActiveTool] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    void getAiStatus().then((res) => {
      if (active && res.ok) setStatus(res.data);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!conversationId) {
      setMessages([]);
      return;
    }
    let active = true;
    setLoadingConversation(true);
    setError(null);
    void getAiConversation(conversationId).then((res) => {
      if (!active) return;
      setLoadingConversation(false);
      if (res.ok) {
        const detail: AiConversationDetailDto = res.data;
        setMessages([...detail.messages]);
      } else {
        setError(res.failure.message);
      }
    });
    return () => {
      active = false;
    };
  }, [conversationId]);

  useEffect(() => {
    if (messages.length === 0 && !streamingText && !activeTool) return;
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages.length, streamingText, activeTool]);

  const starterKey = starterCategoryForPath(location.pathname);
  const starters = t(`ai.starters.${starterKey}`, { returnObjects: true }) as string[];
  const safeStarters = Array.isArray(starters) ? starters : [];

  async function submitPrompt(rawText: string) {
    const trimmed = rawText.trim();
    if (!trimmed || sending) return;

    setError(null);
    setSending(true);
    setStreamingText('');
    setActiveTool(null);

    let activeConvId = conversationId;
    if (!activeConvId) {
      const created = await createAiConversation();
      if (!created.ok) {
        setSending(false);
        setError(created.failure.message);
        return;
      }
      activeConvId = created.data.id;
      onConversationCreated?.(created.data.id, created.data.title);
    }

    const optimisticUser: AiMessageDto = {
      id: `temp-${Date.now()}`,
      conversationId: activeConvId,
      role: 'user',
      content: trimmed,
      links: [],
      proposedActions: [],
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticUser]);
    setInput('');

    const outcome = await sendAiMessageStream({
      conversationId: activeConvId,
      content: trimmed,
      routeContext: buildRouteContext(location.pathname, i18n.language),
      onToken: (delta) => setStreamingText((prev) => prev + delta),
      onToolStatus: (toolName) => setActiveTool(toolName),
    });

    setSending(false);
    setStreamingText('');
    setActiveTool(null);

    if (!outcome.ok) {
      setError(outcome.message);
      return;
    }

    setMessages((prev) => [
      ...prev.filter((m) => m.id !== optimisticUser.id),
      outcome.data.userMessage,
      outcome.data.assistantMessage,
    ]);
    onConversationUpdated?.(activeConvId, outcome.data.conversationTitle);

    void getAiStatus().then((res) => {
      if (res.ok) setStatus(res.data);
    });
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    void submitPrompt(input);
  }

  async function handleActionDecision(actionId: string, decision: 'confirm' | 'cancel') {
    setBusyActionId(actionId);
    setError(null);
    const res =
      decision === 'confirm' ? await confirmAiAction(actionId) : await cancelAiAction(actionId);
    setBusyActionId(null);

    if (!res.ok) {
      setError(res.failure.message);
      return;
    }

    setMessages((prev) =>
      prev.map((msg) => ({
        ...msg,
        proposedActions: msg.proposedActions.map((act) => (act.id === actionId ? res.data : act)),
      })),
    );
  }

  return (
    <div className={['ai-chat', compact ? 'ai-chat--compact' : ''].filter(Boolean).join(' ')}>
      {status && !status.configured && (
        <div className="ai-chat__notice" role="status">
          <strong>{t('ai.notConfiguredTitle')}</strong>
          <p>{t('ai.notConfiguredBody')}</p>
        </div>
      )}

      <div className="ai-chat__meta-bar">
        {location.pathname !== '/assistant' && (
          <span className="ai-chat__context-chip">
            {t('ai.contextBadge', { path: location.pathname })}
          </span>
        )}
        {status && status.configured && (
          <span className="ai-chat__quota">
            {t('ai.quotaRemaining', {
              remaining: status.remainingThisHour,
              limit: status.rateLimitPerHour,
            })}
          </span>
        )}
      </div>

      <div className="ai-chat__messages" role="log" aria-live="polite">
        {loadingConversation ? (
          <p className="ai-chat__loading">{t('common.states.loading')}</p>
        ) : messages.length === 0 && !sending ? (
          <div className="ai-chat__empty">
            <span className="ai-chat__empty-icon" aria-hidden="true">
              <Sparkles size={22} />
            </span>
            <h3 className="ai-chat__empty-title">{t('ai.emptyTitle')}</h3>
            <p className="ai-chat__empty-subtitle">{t('ai.emptySubtitle')}</p>
            <div className="ai-chat__starters">
              {safeStarters.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  className="ai-chat__starter"
                  disabled={status !== null && !status.configured}
                  onClick={() => void submitPrompt(prompt)}
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            {messages.map((msg) => (
              <article
                key={msg.id}
                className={['ai-message', `ai-message--${msg.role}`].join(' ')}
              >
                <div className="ai-message__bubble">
                  {msg.role === 'assistant' ? renderFormattedMessage(msg.content) : msg.content}
                </div>

                {msg.links.length > 0 && (
                  <div className="ai-message__links">
                    {msg.links.map((link) => (
                      <Link
                        key={link.path}
                        to={link.path}
                        className="ai-entity-link"
                        onClick={onNavigate}
                      >
                        <span>{link.label}</span>
                        <ExternalLink size={12} aria-hidden="true" />
                      </Link>
                    ))}
                  </div>
                )}

                {msg.proposedActions.map((action) => (
                  <div key={action.id} className="ai-action-card">
                    <div className="ai-action-card__header">
                      <span className="ai-action-card__type">
                        {t(`ai.actionTypes.${action.actionType}`, {
                          defaultValue: t('ai.proposedActionTitle'),
                        })}
                      </span>
                      <Badge tone={actionTone(action.status)}>
                        {t(
                          action.status === 'CONFIRMED'
                            ? 'ai.statusConfirmed'
                            : action.status === 'CANCELLED'
                              ? 'ai.statusCancelled'
                              : action.status === 'FAILED'
                                ? 'ai.statusFailed'
                                : 'ai.statusPending',
                        )}
                      </Badge>
                    </div>
                    <p className="ai-action-card__summary">{action.summary}</p>
                    <dl className="ai-action-card__fields">
                      {formatPayloadEntries(action.payload).map(([k, v]) => (
                        <div key={k} className="ai-action-card__field">
                          <dt>{k}</dt>
                          <dd>{v}</dd>
                        </div>
                      ))}
                    </dl>
                    {action.errorMessage && (
                      <p className="ai-action-card__error" role="alert">
                        {action.errorMessage}
                      </p>
                    )}
                    <div className="ai-action-card__footer">
                      {action.status === 'PENDING' && (
                        <>
                          <Button
                            variant="primary"
                            disabled={busyActionId === action.id}
                            onClick={() => void handleActionDecision(action.id, 'confirm')}
                          >
                            <Check size={14} aria-hidden="true" />
                            <span>
                              {busyActionId === action.id ? t('ai.confirming') : t('ai.confirm')}
                            </span>
                          </Button>
                          <Button
                            variant="secondary"
                            disabled={busyActionId === action.id}
                            onClick={() => void handleActionDecision(action.id, 'cancel')}
                          >
                            <X size={14} aria-hidden="true" />
                            <span>{t('ai.cancel')}</span>
                          </Button>
                        </>
                      )}
                      {action.status === 'CONFIRMED' && action.resultPath && (
                        <Link
                          to={action.resultPath}
                          className="ai-entity-link"
                          onClick={onNavigate}
                        >
                          <span>{t('ai.openRecord')}</span>
                          <ExternalLink size={12} aria-hidden="true" />
                        </Link>
                      )}
                    </div>
                  </div>
                ))}
              </article>
            ))}

            {sending && (
              <article className="ai-message ai-message--assistant">
                <div className="ai-message__bubble">
                  {streamingText ? (
                    renderFormattedMessage(streamingText)
                  ) : (
                    <span className="ai-chat__thinking">
                      {activeTool ? t('ai.usingTool', { tool: activeTool }) : t('ai.sending')}
                    </span>
                  )}
                </div>
              </article>
            )}
          </>
        )}
        <div ref={endRef} />
      </div>

      {error && (
        <div className="ai-chat__error" role="alert">
          {error}
        </div>
      )}

      <form className="ai-chat__composer" onSubmit={handleSubmit}>
        <input
          type="text"
          className="input ai-chat__input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={t('ai.inputPlaceholder')}
          aria-label={t('ai.inputPlaceholder')}
          disabled={sending || (status !== null && !status.configured)}
          maxLength={4000}
        />
        <button
          type="submit"
          className="button button--primary ai-chat__send"
          aria-label={t('ai.send')}
          title={t('ai.send')}
          disabled={sending || !input.trim() || (status !== null && !status.configured)}
        >
          <Send size={16} aria-hidden="true" />
        </button>
      </form>
    </div>
  );
}
