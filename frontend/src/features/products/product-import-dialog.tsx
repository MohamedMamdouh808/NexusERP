import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';

import { Button, Dialog } from '../../components/ui';
import { csvLines, downloadCsv, parseCsv } from '../../lib/csv';
import type { ProductCategory, UnitOfMeasure } from '../../services/products-client';
import { useImportProducts } from './use-products';
import type { CreateProductInput } from '../../services/products-client';

interface ProductImportDialogProps {
  readonly categories: readonly ProductCategory[];
  readonly units: readonly UnitOfMeasure[];
  readonly onClose: () => void;
  readonly onImported: (count: number) => void;
}

interface ParsedImport {
  readonly rows: readonly CreateProductInput[];
  readonly errors: readonly string[];
}

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_ROWS = 100;

function headerKey(value: string): string {
  return value.trim().toLowerCase().replace(/[\s_-]/g, '');
}

function parseProductRows(
  content: string,
  categories: readonly ProductCategory[],
  units: readonly UnitOfMeasure[],
  t: TFunction,
): ParsedImport {
  const matrix = parseCsv(content);
  if (matrix.length < 2) return { rows: [], errors: [t('products.import.noRows')] };

  const columns = new Map(matrix[0]!.map((header, index) => [headerKey(header), index]));
  const required = ['sku', 'name', 'category', 'unit', 'purchaseprice', 'sellingprice'];
  const missing = required.filter((column) => !columns.has(column));
  if (missing.length > 0) return { rows: [], errors: [t('products.import.missingColumns', { columns: missing.join(', ') })] };

  const dataRows = matrix.slice(1);
  if (dataRows.length > MAX_ROWS) return { rows: [], errors: [t('products.import.rowLimit', { limit: MAX_ROWS })] };

  const categoryByName = new Map(categories.map((category) => [category.name.trim().toLowerCase(), category.id]));
  const unitByName = new Map(units.flatMap((unit) => [
    [unit.name.trim().toLowerCase(), unit.id] as const,
    [unit.abbreviation.trim().toLowerCase(), unit.id] as const,
  ]));
  const seenSkus = new Set<string>();
  const rows: CreateProductInput[] = [];
  const errors: string[] = [];

  dataRows.forEach((cells, index) => {
    const line = index + 2;
    const value = (key: string) => cells[columns.get(key)!]?.trim() ?? '';
    const sku = value('sku');
    const name = value('name');
    const categoryId = categoryByName.get(value('category').toLowerCase());
    const unitId = unitByName.get(value('unit').toLowerCase());
    const purchasePrice = value('purchaseprice');
    const sellingPrice = value('sellingprice');
    const lowStockThreshold = value('lowstockthreshold');
    const rowErrors: string[] = [];

    if (!sku) rowErrors.push(t('products.import.skuRequired'));
    if (!name) rowErrors.push(t('products.import.nameRequired'));
    if (!categoryId) rowErrors.push(t('products.import.unknownCategory', { value: value('category') }));
    if (!unitId) rowErrors.push(t('products.import.unknownUnit', { value: value('unit') }));
    if (!/^\d+(\.\d{1,4})?$/.test(purchasePrice)) rowErrors.push(t('products.import.invalidPurchasePrice'));
    if (!/^\d+(\.\d{1,4})?$/.test(sellingPrice)) rowErrors.push(t('products.import.invalidSellingPrice'));
    if (lowStockThreshold && !/^\d+(\.\d{1,3})?$/.test(lowStockThreshold)) rowErrors.push(t('products.import.invalidReorderLevel'));

    const skuKey = sku.toLowerCase();
    if (sku && seenSkus.has(skuKey)) rowErrors.push(t('products.import.duplicateSku'));
    if (sku) seenSkus.add(skuKey);

    if (rowErrors.length > 0) {
      errors.push(t('products.import.rowError', { row: line, errors: rowErrors.join(' ') }));
      return;
    }

    rows.push({
      sku,
      name,
      categoryId: categoryId!,
      unitId: unitId!,
      purchasePrice,
      sellingPrice,
      ...(lowStockThreshold ? { lowStockThreshold } : {}),
    });
  });

  return { rows, errors };
}

export function ProductImportDialog({ categories, units, onClose, onImported }: ProductImportDialogProps) {
  const { t } = useTranslation();
  const mutation = useImportProducts();
  const idempotencyKey = useRef<string | null>(null);
  const [parsed, setParsed] = useState<ParsedImport | null>(null);
  const [fileError, setFileError] = useState('');
  const hasErrors = fileError !== '' || (parsed?.errors.length ?? 0) > 0;

  const preview = useMemo(() => parsed?.rows.slice(0, 5) ?? [], [parsed]);

  async function readFile(file: File | undefined): Promise<void> {
    idempotencyKey.current = null;
    mutation.reset();
    setParsed(null);
    setFileError('');
    if (!file) return;
    if (file.size > MAX_BYTES) {
      setFileError(t('products.import.fileTooLarge'));
      return;
    }
    try {
      setParsed(parseProductRows(await file.text(), categories, units, t));
    } catch (error) {
      setFileError(error instanceof Error ? error.message : t('products.import.invalidCsv'));
    }
  }

  function downloadTemplate(): void {
    const headers = ['sku', 'name', 'category', 'unit', 'purchasePrice', 'sellingPrice', 'lowStockThreshold'];
    downloadCsv(
      'nexuserp-products-template.csv',
      csvLines(headers, [['SKU-001', 'Sample product', categories[0]?.name ?? 'Category', units[0]?.name ?? 'Unit', '0.0000', '0.0000', '']]),
    );
  }

  function importRows(): void {
    if (!parsed || hasErrors || parsed.rows.length === 0) return;
    idempotencyKey.current ??= crypto.randomUUID();
    mutation.mutate(
      { rows: parsed.rows, idempotencyKey: idempotencyKey.current },
      { onSuccess: (products) => onImported(products.length) },
    );
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={t('products.import.title')}
      actions={(
        <>
          <Button variant="default" onClick={onClose} disabled={mutation.isPending}>{t('common.actions.cancel')}</Button>
          <Button variant="primary" loading={mutation.isPending} disabled={!parsed || hasErrors || parsed.rows.length === 0} onClick={importRows}>
            {t('products.import.importRows', { count: parsed?.rows.length ?? 0 })}
          </Button>
        </>
      )}
    >
      <p>{t('products.import.description', { limit: MAX_ROWS })}</p>
      <Button variant="secondary" onClick={downloadTemplate}>{t('products.import.downloadTemplate')}</Button>
      <label className="field-label" htmlFor="product-import-file">{t('products.import.chooseFile')}</label>
      <input
        id="product-import-file"
        type="file"
        accept=".csv,text/csv"
        disabled={mutation.isPending}
        onChange={(event) => void readFile(event.currentTarget.files?.[0])}
      />
      {fileError && <p role="alert">{fileError}</p>}
      {parsed && !hasErrors && (
        <>
          <p role="status">{t('products.import.previewCount', { count: parsed.rows.length })}</p>
          <ul>
            {preview.map((row) => <li key={row.sku}>{row.sku} · {row.name}</li>)}
          </ul>
        </>
      )}
      {parsed && parsed.errors.length > 0 && (
        <div role="alert">
          <p>{t('products.import.correctErrors')}</p>
          <ul>{parsed.errors.slice(0, 10).map((error) => <li key={error}>{error}</li>)}</ul>
          {parsed.errors.length > 10 && <p>{t('products.import.moreErrors', { count: parsed.errors.length - 10 })}</p>}
        </div>
      )}
      {mutation.isError && <p role="alert">{mutation.error.message}</p>}
    </Dialog>
  );
}
