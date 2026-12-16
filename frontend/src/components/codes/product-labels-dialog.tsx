import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { buildProductQrPayload } from '@nexuserp/shared';
import { Button, Dialog, Input, Select } from '../ui';
import { BarcodeSvg } from './barcode-svg';
import { QrCodeSvg } from './qr-code-svg';
import { formatMoneyLocalized, useOrganizationCurrency } from '../../lib/i18n-format';

export interface PrintableProductLabel {
  readonly id: string;
  readonly sku: string;
  readonly barcode?: string | null;
  readonly name: string;
  readonly sellingPrice: string;
}

export interface ProductLabelsDialogProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly products: readonly PrintableProductLabel[];
}

export function ProductLabelsDialog({ open, onClose, products }: ProductLabelsDialogProps) {
  const { t } = useTranslation();
  const currency = useOrganizationCurrency();
  const [copies, setCopies] = useState('1');
  const [layout, setLayout] = useState<'a4' | 'thermal'>('a4');

  const copyCount = Math.min(30, Math.max(1, Number.parseInt(copies, 10) || 1));
  const expanded = products.flatMap((product) =>
    Array.from({ length: copyCount }, (_, index) => ({
      key: `${product.id}-${index}`,
      product,
    })),
  );

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('products.codes.printLabelsTitle')}
      actions={
        <>
          <Button type="button" onClick={onClose}>
            {t('common.actions.close')}
          </Button>
          <Button
            type="button"
            variant="primary"
            disabled={expanded.length === 0}
            onClick={() => window.print()}
          >
            {t('products.codes.printNow')}
          </Button>
        </>
      }
    >
      <div className="label-sheet-dialog">
        <div className="label-sheet-dialog__controls no-print">
          <Select
            id="label-sheet-layout"
            label={t('products.codes.labelLayout')}
            value={layout}
            onChange={(e) => setLayout(e.target.value === 'thermal' ? 'thermal' : 'a4')}
            options={[
              { value: 'a4', label: t('products.codes.layoutA4') },
              { value: 'thermal', label: t('products.codes.layoutThermal') },
            ]}
          />
          <Input
            id="label-sheet-copies"
            label={t('products.codes.copiesPerProduct')}
            type="number"
            min={1}
            max={30}
            value={copies}
            onChange={(e) => setCopies(e.target.value)}
          />
        </div>

        <div className={`label-sheet label-sheet--${layout} print-target`}>
          {expanded.map(({ key, product }) => {
            const codeValue = product.barcode?.trim() || product.sku;
            return (
              <div className="product-label-tile" key={key}>
                <div className="product-label-tile__top">
                  <div className="product-label-tile__text">
                    <strong className="product-label-tile__name">{product.name}</strong>
                    <span className="product-label-tile__price">
                      {formatMoneyLocalized(product.sellingPrice, currency)}
                    </span>
                  </div>
                  <QrCodeSvg value={buildProductQrPayload(codeValue)} size={48} />
                </div>
                <BarcodeSvg value={codeValue} height={32} />
              </div>
            );
          })}
        </div>
      </div>
    </Dialog>
  );
}
