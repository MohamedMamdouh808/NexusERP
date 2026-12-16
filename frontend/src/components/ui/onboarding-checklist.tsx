import { Link } from 'react-router-dom';

export interface OnboardingStep {
  readonly id: string;
  readonly title: string;
  readonly description?: string;
  readonly href?: string;
  readonly done?: boolean;
}

/** First-run checklist. Dismissible; no sample data; only shown when relevant. */
export function OnboardingChecklist({
  title = 'Get started',
  steps,
  onDismiss,
}: {
  readonly title?: string;
  readonly steps: readonly OnboardingStep[];
  readonly onDismiss?: () => void;
}) {
  const remaining = steps.filter((step) => !step.done);
  if (steps.length === 0) return null;
  return (
    <section className="onboarding-checklist" aria-label={title}>
      <div className="onboarding-checklist__header">
        <h2>{title}</h2>
        {onDismiss && (
          <button type="button" onClick={onDismiss} aria-label="Dismiss">
            ×
          </button>
        )}
      </div>
      <p>
        {remaining.length} of {steps.length} steps remaining.
      </p>
      <ol>
        {steps.map((step) => (
          <li key={step.id} data-done={step.done ? 'true' : 'false'}>
            {step.href && !step.done ? (
              <Link to={step.href}>{step.title}</Link>
            ) : (
              <span>{step.title}</span>
            )}
            {step.description && <small>{step.description}</small>}
          </li>
        ))}
      </ol>
    </section>
  );
}
