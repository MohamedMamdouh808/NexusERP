import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../ui';

export interface CameraScannerProps {
  readonly active: boolean;
  readonly onDetected: (rawValue: string) => void;
}

interface NativeBarcodeDetector {
  detect(source: HTMLVideoElement): Promise<Array<{ rawValue?: string }>>;
}

declare global {
  interface Window {
    BarcodeDetector?: new (options?: { formats?: string[] }) => NativeBarcodeDetector;
  }
}

/**
 * Live camera barcode & QR scanner.
 *
 * Uses the browser's native `BarcodeDetector` when available (Chrome/Edge/Android)
 * and lazily falls back to `@zxing/browser` so the initial bundle stays untouched.
 */
export function CameraScanner({ active, onDetected }: CameraScannerProps) {
  const { t } = useTranslation();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const onDetectedRef = useRef(onDetected);
  onDetectedRef.current = onDetected;

  const [status, setStatus] = useState<'idle' | 'starting' | 'scanning' | 'error'>('idle');
  const [errorMessage, setErrorMessage] = useState('');
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');

  useEffect(() => {
    if (!active) {
      setStatus('idle');
      return;
    }

    let cancelled = false;
    let stream: MediaStream | null = null;
    let frameId = 0;
    let zxingControls: { stop: () => void } | null = null;
    let lastValue = '';
    let lastEmitAt = 0;

    function emit(value: string) {
      const trimmed = value.trim();
      if (trimmed === '') return;
      const now = Date.now();
      if (trimmed === lastValue && now - lastEmitAt < 1500) return;
      lastValue = trimmed;
      lastEmitAt = now;
      onDetectedRef.current(trimmed);
    }

    async function start() {
      setStatus('starting');
      setErrorMessage('');

      if (!navigator.mediaDevices?.getUserMedia) {
        setStatus('error');
        setErrorMessage(t('common.codes.cameraUnsupported'));
        return;
      }

      try {
        // 1. Prefer native BarcodeDetector when available
        if (typeof window !== 'undefined' && typeof window.BarcodeDetector === 'function') {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: facingMode } },
            audio: false,
          });
          if (cancelled) {
            stream.getTracks().forEach((track) => track.stop());
            return;
          }
          const video = videoRef.current;
          if (!video) return;
          video.srcObject = stream;
          await video.play();
          setStatus('scanning');

          const detector = new window.BarcodeDetector({
            formats: ['qr_code', 'ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39'],
          });

          const loop = async () => {
            if (cancelled) return;
            if (video.readyState >= 2) {
              try {
                const hits = await detector.detect(video);
                const first = hits.find((item) => typeof item.rawValue === 'string' && item.rawValue.trim() !== '');
                if (first?.rawValue) {
                  emit(first.rawValue);
                }
              } catch {
                // Ignore transient frame decode failures
              }
            }
            frameId = window.requestAnimationFrame(() => {
              void loop();
            });
          };
          frameId = window.requestAnimationFrame(() => {
            void loop();
          });
          return;
        }

        // 2. Lazy fallback to @zxing/browser
        const { BrowserMultiFormatReader } = await import('@zxing/browser');
        if (cancelled) return;
        const reader = new BrowserMultiFormatReader();
        const video = videoRef.current;
        if (!video) return;
        setStatus('scanning');
        zxingControls = await reader.decodeFromConstraints(
          { video: { facingMode: { ideal: facingMode } }, audio: false },
          video,
          (result) => {
            if (result) {
              emit(result.getText());
            }
          },
        );
      } catch (caught) {
        if (cancelled) return;
        setStatus('error');
        const message =
          caught instanceof DOMException && caught.name === 'NotAllowedError'
            ? t('common.codes.cameraDenied')
            : t('common.codes.cameraUnavailable');
        setErrorMessage(message);
      }
    }

    void start();

    return () => {
      cancelled = true;
      if (frameId) window.cancelAnimationFrame(frameId);
      if (zxingControls) {
        try {
          zxingControls.stop();
        } catch {
          // Ignore teardown error
        }
      }
      if (stream) {
        stream.getTracks().forEach((track) => track.stop());
      }
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
    };
  }, [active, facingMode, t]);

  return (
    <div className="camera-scanner">
      <div className="camera-scanner__viewport">
        <video
          ref={videoRef}
          className="camera-scanner__video"
          muted
          playsInline
          autoPlay
          aria-label={t('common.codes.cameraFeedAria')}
        />
        {status === 'scanning' && <div className="camera-scanner__reticle" aria-hidden="true" />}
        {status === 'starting' && (
          <div className="camera-scanner__overlay">{t('common.codes.startingCamera')}</div>
        )}
        {status === 'error' && (
          <div className="camera-scanner__overlay camera-scanner__overlay--error" role="alert">
            {errorMessage}
          </div>
        )}
      </div>
      <div className="camera-scanner__controls">
        <span className="camera-scanner__hint">{t('common.codes.cameraHint')}</span>
        <Button
          type="button"
          variant="secondary"
          onClick={() => setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'))}
        >
          {t('common.codes.switchCamera')}
        </Button>
      </div>
    </div>
  );
}
