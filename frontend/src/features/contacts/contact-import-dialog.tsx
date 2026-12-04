import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';

import { Button, Dialog } from '../../components/ui';
import { csvLines, downloadCsv, parseCsv } from '../../lib/csv';
import type { CreateContactInput } from '../../services/contacts-client';
import { useImportContacts } from './use-contacts';

interface ContactImportDialogProps {
  readonly onClose: () => void;
  readonly onImported: (count: number) => void;
}

interface ParsedImport {
  readonly rows: readonly CreateContactInput[];
  readonly errors: readonly string[];
}

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_ROWS = 100;

function headerKey(value: string): string {
  return value.trim().toLowerCase().replace(/[\s_-]/g, '');
}

function parseBoolean(value: string): boolean | undefined {
  const normalized = value.trim().toLowerCase();
  if (['true', '1', 'yes', 'y'].includes(normalized)) return true;
  if (['false', '0', 'no', 'n'].includes(normalized)) return false;
  return undefined;
}

function parseContactRows(content: string, t: TFunction): ParsedImport {
  const matrix = parseCsv(content);
  if (matrix.length < 2) return { rows: [], errors: [t('contacts.import.noRows')] };
  const columns = new Map(matrix[0]!.map((header, index) => [headerKey(header), index]));
  const required = ['name', 'iscustomer', 'issupplier'];
  const missing = required.filter((column) => !columns.has(column));
  if (missing.length > 0) return { rows: [], errors: [t('contacts.import.missingColumns', { columns: missing.join(', ') })] };

  const dataRows = matrix.slice(1);
  if (dataRows.length > MAX_ROWS) return { rows: [], errors: [t('contacts.import.rowLimit', { limit: MAX_ROWS })] };
  const seenEmails = new Set<string>();
  const rows: CreateContactInput[] = [];
  const errors: string[] = [];

  dataRows.forEach((cells, index) => {
    const line = index + 2;
    const value = (key: string) => {
      const column = columns.get(key);
      return column === undefined ? '' : (cells[column] ?? '').trim();
    };
    const name = value('name');
    const email = value('email');
    const isCustomer = parseBoolean(value('iscustomer'));
    const isSupplier = parseBoolean(value('issupplier'));
    const rowErrors: string[] = [];

    if (!name) rowErrors.push(t('contacts.import.nameRequired'));
    if (isCustomer === undefined || isSupplier === undefined) rowErrors.push(t('contacts.import.invalidRoles'));
    else if (!isCustomer && !isSupplier) rowErrors.push(t('contacts.import.roleRequired'));
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) rowErrors.push(t('contacts.import.invalidEmail'));
    const emailKey = email.toLowerCase();
    if (email && seenEmails.has(emailKey)) rowErrors.push(t('contacts.import.duplicateEmail'));
    if (email) seenEmails.add(emailKey);

    if (rowErrors.length > 0) {
      errors.push(t('contacts.import.rowError', { row: line, errors: rowErrors.join(' ') }));
      return;
    }

    const optional = (key: string) => value(key) || undefined;
    rows.push({
      name,
      ...(email ? { email } : {}),
      phone: optional('phone'),
      isCustomer: isCustomer!,
      isSupplier: isSupplier!,
      addressLine1: optional('addressline1'),
      addressLine2: optional('addressline2'),
      city: optional('city'),
      region: optional('region'),
      postalCode: optional('postalcode'),
      country: optional('country'),
    });
  });

  return { rows, errors };
}

export function ContactImportDialog({ onClose, onImported }: ContactImportDialogProps) {
  const { t } = useTranslation();
  const mutation = useImportContacts();
  const idempotencyKey = useRef<string | null>(null);
  const [parsed, setParsed] = useState<ParsedImport | null>(null);
  const [fileError, setFileError] = useState('');
  const hasErrors = fileError !== '' || (parsed?.errors.length ?? 0) > 0;

  async function readFile(file: File | undefined): Promise<void> {
    idempotencyKey.current = null;
    mutation.reset();
    setParsed(null);
    setFileError('');
    if (!file) return;
    if (file.size > MAX_BYTES) {
      setFileError(t('contacts.import.fileTooLarge'));
      return;
    }
    try {
      setParsed(parseContactRows(await file.text(), t));
    } catch (error) {
      setFileError(error instanceof Error ? error.message : t('contacts.import.invalidCsv'));
    }
  }

  function downloadTemplate(): void {
    const headers = ['name', 'email', 'phone', 'isCustomer', 'isSupplier', 'addressLine1', 'addressLine2', 'city', 'region', 'postalCode', 'country'];
    const example = ['Sample customer', '', '', 'true', 'false', '', '', '', '', '', ''];
    downloadCsv('nexuserp-contacts-template.csv', csvLines(headers, [example]));
  }

  function importRows(): void {
    if (!parsed || hasErrors || parsed.rows.length === 0) return;
    idempotencyKey.current ??= crypto.randomUUID();
    mutation.mutate(
      { rows: parsed.rows, idempotencyKey: idempotencyKey.current },
      { onSuccess: (contacts) => onImported(contacts.length) },
    );
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={t('contacts.import.title')}
      actions={(
        <>
          <Button variant="default" onClick={onClose} disabled={mutation.isPending}>{t('common.actions.cancel')}</Button>
          <Button variant="primary" loading={mutation.isPending} disabled={!parsed || hasErrors || parsed.rows.length === 0} onClick={importRows}>
            {t('contacts.import.importRows', { count: parsed?.rows.length ?? 0 })}
          </Button>
        </>
      )}
    >
      <p>{t('contacts.import.description', { limit: MAX_ROWS })}</p>
      <Button variant="secondary" onClick={downloadTemplate}>{t('contacts.import.downloadTemplate')}</Button>
      <label className="field-label" htmlFor="contact-import-file">{t('contacts.import.chooseFile')}</label>
      <input
        id="contact-import-file"
        type="file"
        accept=".csv,text/csv"
        disabled={mutation.isPending}
        onChange={(event) => void readFile(event.currentTarget.files?.[0])}
      />
      {fileError && <p role="alert">{fileError}</p>}
      {parsed && !hasErrors && (
        <>
          <p role="status">{t('contacts.import.previewCount', { count: parsed.rows.length })}</p>
          <ul>{parsed.rows.slice(0, 5).map((row) => <li key={`${row.name}:${row.email ?? ''}`}>{row.name} · {row.email || t('contacts.import.noEmail')}</li>)}</ul>
        </>
      )}
      {parsed && parsed.errors.length > 0 && (
        <div role="alert">
          <p>{t('contacts.import.correctErrors')}</p>
          <ul>{parsed.errors.slice(0, 10).map((error) => <li key={error}>{error}</li>)}</ul>
          {parsed.errors.length > 10 && <p>{t('contacts.import.moreErrors', { count: parsed.errors.length - 10 })}</p>}
        </div>
      )}
      {mutation.isError && <p role="alert">{mutation.error.message}</p>}
    </Dialog>
  );
}
