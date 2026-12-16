import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { buildUserQrPayload } from '@nexuserp/shared';
import { Badge, Button } from '../ui';
import { BarcodeSvg } from './barcode-svg';
import { QrCodeSvg } from './qr-code-svg';
import {
  badgeInitials,
  buildStaffBadgeSvg,
  downloadSvgMarkup,
  downloadSvgMarkupAsPng,
  printSvgMarkup,
} from './code-export';

export interface StaffBadgeCardProps {
  readonly displayName: string;
  readonly email: string;
  readonly organizationName: string;
  readonly badgeCode: string;
  readonly roles: readonly string[];
  readonly isActive?: boolean;
  readonly showActions?: boolean;
}

/**
 * Printable & downloadable Staff ID Badge featuring a scannable QR code
 * (`nexuserp://v1/user/<badgeCode>`) and Code-128 barcode.
 */
export function StaffBadgeCard({
  displayName,
  email,
  organizationName,
  badgeCode,
  roles,
  isActive = true,
  showActions = true,
}: StaffBadgeCardProps) {
  const { t } = useTranslation();
  const badgeRef = useRef<HTMLDivElement | null>(null);
  const qrRef = useRef<SVGSVGElement | null>(null);
  const barcodeRef = useRef<SVGSVGElement | null>(null);
  const qrValue = buildUserQrPayload(badgeCode);
  const initials = badgeInitials(displayName);
  const statusLabel = isActive
    ? t('administration.users.userStatus.USER_ACTIVE')
    : t('administration.users.userStatus.USER_DEACTIVATED');
  const codeLabel = t('common.codes.staffBadgeCode');

  function exportBadgeSvg() {
    return buildStaffBadgeSvg({
      organizationName,
      statusLabel,
      isActive,
      initials,
      displayName,
      email,
      roles,
      codeLabel,
      badgeCode,
      qrSvg: qrRef.current,
      barcodeSvg: barcodeRef.current,
      badgeEl: badgeRef.current,
    });
  }

  return (
    <div className="staff-badge-wrapper">
      <div
        ref={badgeRef}
        className="staff-badge print-target"
        aria-label={t('common.codes.staffBadgeAria', { name: displayName })}
      >
        <div className="staff-badge__header">
          <span className="staff-badge__org">{organizationName}</span>
          <Badge tone={isActive ? 'success' : 'destructive'}>{statusLabel}</Badge>
        </div>

        <div className="staff-badge__identity">
          <div className="staff-badge__avatar" aria-hidden="true">
            {initials}
          </div>
          <div className="staff-badge__info">
            <strong className="staff-badge__name">{displayName}</strong>
            <span className="staff-badge__email">{email}</span>
            <div className="role-badges">
              {roles.map((role) => (
                <Badge key={role} tone="info">
                  {role}
                </Badge>
              ))}
            </div>
          </div>
        </div>

        <div className="staff-badge__codes">
          <QrCodeSvg
            ref={qrRef}
            value={qrValue}
            size={108}
            label={t('common.codes.staffQrAria', { code: badgeCode })}
          />
          <div className="staff-badge__barcode-col">
            <span className="staff-badge__code-label">{codeLabel}</span>
            <BarcodeSvg
              ref={barcodeRef}
              value={badgeCode}
              height={40}
              label={t('common.codes.staffBarcodeAria', { code: badgeCode })}
            />
          </div>
        </div>
      </div>

      {showActions && (
        <div className="code-actions no-print">
          <Button
            type="button"
            variant="primary"
            onClick={() => {
              const { markup } = exportBadgeSvg();
              printSvgMarkup(markup, `${displayName} — ${badgeCode}`);
            }}
          >
            {t('common.codes.printBadge')}
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              const { markup } = exportBadgeSvg();
              downloadSvgMarkup(markup, `${badgeCode}-badge.svg`);
            }}
          >
            {t('common.codes.downloadSvg')}
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              const { markup, width, height } = exportBadgeSvg();
              downloadSvgMarkupAsPng(markup, width, height, `${badgeCode}-badge.png`);
            }}
          >
            {t('common.codes.downloadPng')}
          </Button>
        </div>
      )}
    </div>
  );
}
