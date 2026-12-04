import { forwardRef, useState } from 'react';
import type { InputHTMLAttributes } from 'react';

import { useTranslation } from 'react-i18next';
import { Icon } from './icon';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  readonly id: string;
  readonly label: string;
  readonly helpText?: string;
  readonly error?: string;
}

/**
 * Accepts a ref: form libraries such as react-hook-form register inputs by
 * attaching their ref through this component, so it must reach the native
 * input element (a plain function component drops it, which leaves the form
 * library unable to read, write or validate the field).
 */
export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { id, label, helpText, error, required, className, ...props },
  ref,
) {
  const helpId = helpText ? `${id}-help` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [helpId, errorId].filter(Boolean).join(' ') || undefined;

  return (
    <div className="form-control">
      <label htmlFor={id} className="form-label">
        {label}
        {required && <> <span className="form-label__required" aria-hidden="true">*</span></>}
      </label>
      <input
        id={id}
        className={['input', className].filter(Boolean).join(' ')}
        required={required}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={describedBy}
        {...props}
        ref={ref}
      />
      {helpText && (
        <span id={helpId} className="form-help-text">
          {helpText}
        </span>
      )}
      {error && (
        <span id={errorId} className="form-error" role="alert">
          {error}
        </span>
      )}
    </div>
  );
});

/**
 * A password field with a show/hide toggle. The toggle is an accessible button
 * (aria-pressed) that never steals focus from the field that uses it.
 */
export function PasswordInput({ id, label, helpText, error, required, className, ...props }: InputProps) {
  const { t } = useTranslation();
  const [visible, setVisible] = useState(false);
  const helpId = helpText ? `${id}-help` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [helpId, errorId].filter(Boolean).join(' ') || undefined;
  return (
    <div className="form-control password-input">
      <label htmlFor={id} className="form-label">
        {label}
        {required && <> <span className="form-label__required" aria-hidden="true">*</span></>}
      </label>
      {/* The toggle is positioned against this field wrapper, so it stays
          vertically centred inside the input rather than the label + input. */}
      <div className="password-input__field">
        <input
          id={id}
          className={['input', className].filter(Boolean).join(' ')}
          required={required}
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={describedBy}
          {...props}
          type={visible ? 'text' : 'password'}
        />
        <button
          type="button"
          className="password-input__toggle"
          aria-pressed={visible}
          aria-label={visible ? t('ui.password.hide') : t('ui.password.show')}
          title={visible ? t('ui.password.hide') : t('ui.password.show')}
          data-testid="password-visibility-toggle"
          onClick={() => setVisible((value) => !value)}
        >
          <Icon name={visible ? 'hidePassword' : 'showPassword'} />
        </button>
      </div>
      {helpText && <span id={helpId} className="form-help-text">{helpText}</span>}
      {error && <span id={errorId} className="form-error" role="alert">{error}</span>}
    </div>
  );
}
