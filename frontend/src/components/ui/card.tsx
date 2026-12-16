import type { ReactNode } from 'react';

export interface CardProps {
  readonly title?: string;
  readonly description?: string;
  readonly actions?: ReactNode;
  readonly children: ReactNode;
  readonly className?: string;
}

export function Card({ title, description, actions, children, className }: CardProps) {
  const cardId = title ? `card-${title.toLowerCase().replace(/[^a-z0-9]/g, '-')}` : undefined;
  const descId = description && cardId ? `${cardId}-desc` : undefined;

  return (
    <section
      className={['card', className].filter(Boolean).join(' ')}
      aria-labelledby={cardId}
      aria-describedby={descId}
    >
      {(title || actions) && (
        <div className="card__header">
          <div className="card__header-main">
            {title && (
              <h2 id={cardId} className="card__title">
                {title}
              </h2>
            )}
            {description && (
              <p id={descId} className="card__description">
                {description}
              </p>
            )}
          </div>
          {actions && <div className="card__actions">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}
