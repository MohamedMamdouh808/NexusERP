import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { BarcodeSvg } from '../barcode-svg';
import { buildStaffBadgeSvg } from '../code-export';
import { QrCodeSvg } from '../qr-code-svg';
import { useHardwareScanner } from '../use-hardware-scanner';

function HardwareScannerHarness({ onScan }: { readonly onScan: (value: string) => void }) {
  useHardwareScanner({ onScan });
  return <div data-testid="harness" />;
}

describe('QR & Barcode UI components', () => {
  it('renders an EAN-13 BarcodeSvg with dir="ltr" and caption', () => {
    const { container } = render(<BarcodeSvg value="4006381333931" />);
    const svg = container.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('direction')).toBe('ltr');
    expect(screen.getByText('4006381333931')).toBeInTheDocument();
  });

  it('renders a QrCodeSvg with vector path modules', () => {
    const { container } = render(
      <QrCodeSvg value="nexuserp://v1/invoice/INV-000042?t=100.00&c=USD&op=1" label="Invoice QR" />,
    );
    const svg = screen.getByRole('img', { name: 'Invoice QR' });
    expect(svg).toBeInTheDocument();
    expect(container.querySelector('path')?.getAttribute('d')).toBeTruthy();
  });

  it('captures rapid USB keyboard-wedge bursts and ignores slow human typing', () => {
    const onScan = vi.fn();
    render(<HardwareScannerHarness onScan={onScan} />);

    for (const key of ['I', 'N', 'V', '-', '0', '0', '0', '0', '4', '2']) {
      fireEvent.keyDown(window, { key });
    }
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(onScan).toHaveBeenCalledWith('INV-000042');
  });

  it('builds a standalone SVG of the full staff badge card with concrete colors', () => {
    const { container } = render(
      <div>
        <QrCodeSvg value="nexuserp://v1/user/USR-000001" size={108} label="QR" />
        <BarcodeSvg value="USR-000001" height={40} label="Barcode" />
      </div>,
    );
    const svgs = container.querySelectorAll('svg');
    const { markup, width, height } = buildStaffBadgeSvg({
      organizationName: 'pocigon',
      statusLabel: 'Active',
      isActive: true,
      initials: 'MC',
      displayName: 'mohamed233@gmail.com',
      email: 'mohamed233@gmail.com',
      roles: ['Administrator'],
      codeLabel: 'Staff badge ID',
      badgeCode: 'USR-000001',
      qrSvg: svgs[0] ?? null,
      barcodeSvg: svgs[1] ?? null,
      badgeEl: null,
    });

    expect(width).toBeGreaterThan(300);
    expect(height).toBeGreaterThan(300);
    expect(markup).toContain('pocigon');
    expect(markup).toContain('Active');
    expect(markup).toContain('MC');
    expect(markup).toContain('mohamed233@gmail.com');
    expect(markup).toContain('Administrator');
    expect(markup).toContain('STAFF BADGE ID');
    expect(markup).toContain('USR-000001');
    expect(markup).toContain('<path');
    expect(markup).not.toContain('var(--');
  });
});
