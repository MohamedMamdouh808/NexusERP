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

interface NativeBarcodeDetectorConstructor {
  new (options?: { formats?: string[] }): NativeBarcodeDetector;
  getSupportedFormats?: () => Promise<string[]>;
}

declare global {
  interface Window {
    BarcodeDetector?: NativeBarcodeDetectorConstructor;
  }
}

const DESIRED_FORMATS = ['qr_code', 'ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39'];

async function acquireCameraStream(facingMode: 'environment' | 'user'): Promise<MediaStream> {
  try {
    return await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: facingMode } },
      audio: false,
    });
  } catch (err) {
    // Do not retry on explicit permission denial; retry with plain video constraint
    // for devices that reject facingMode hints (OverconstrainedError, NotReadableError, etc.).
    if (err instanceof DOMException && (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError')) {
      throw err;
    }
    return navigator.mediaDevices.getUserMedia({ video: true, audio: false });
  }
}

async function safePlayVideo(video: HTMLVideoElement): Promise<void> {
  video.muted = true;
  video.playsInline = true;
  video.setAttribute('muted', '');
  video.setAttribute('playsinline', 'true');
  try {
    await video.play();
  } catch {
    // Some mobile browsers reject play() until loadedmetadata fires; wait briefly and retry once.
    await new Promise<void>((resolve) => {
      const onLoaded = () => {
        video.removeEventListener('loadedmetadata', onLoaded);
        resolve();
      };
      video.addEventListener('loadedmetadata', onLoaded, { once: true });
      window.setTimeout(resolve, 400);
    });
    try {
      await video.play();
    } catch {
      // Ignore autoplay error if video already started or is playing inline.
    }
  }
}

/**
 * Live camera barcode & QR scanner.
 *
 * Uses the browser's native `BarcodeDetector` when available (Chrome/Edge/Android)
 * and lazily falls back to `@zxing/browser` reusing the already-open stream so the
 * initial bundle stays untouched and mobile browsers never re-prompt or deadlock.
 */
export function CameraScanner({ active, onDetected }: CameraScannerProps) {
  const { t } = useTranslation();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const onDetectedRef = useRef(onDetected);
  onDetectedRef.current = onDetected;

  const [status, setStatus] = useState<'idle' | 'starting' | 'scanning' | 'error'>('idle');
  const [errorMessage, setErrorMessage] = useState('');
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [retryTick, setRetryTick] = useState(0);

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

      // 1. Acquire camera stream first so only genuine getUserMedia permission denials
      //    are reported as "Camera access was denied".
      try {
        stream = await acquireCameraStream(facingMode);
      } catch (caught) {
        if (cancelled) return;
        setStatus('error');
        const isDenied =
          caught instanceof DOMException &&
          (caught.name === 'NotAllowedError' || caught.name === 'PermissionDeniedError');
        setErrorMessage(isDenied ? t('common.codes.cameraDenied') : t('common.codes.cameraUnavailable'));
        return;
      }

      if (cancelled) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      const video = videoRef.current;
      if (!video) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      video.srcObject = stream;
      await safePlayVideo(video);
      if (cancelled) return;

      // 2. Try native BarcodeDetector first when supported
      if (typeof window !== 'undefined' && typeof window.BarcodeDetector === 'function') {
        try {
          let formats = DESIRED_FORMATS;
          if (typeof window.BarcodeDetector.getSupportedFormats === 'function') {
            const supported = await window.BarcodeDetector.getSupportedFormats();
            const filtered = DESIRED_FORMATS.filter((f) => supported.includes(f));
            if (filtered.length > 0) formats = filtered;
          }
          if (cancelled) return;
          const detector = new window.BarcodeDetector({ formats });
          setStatus('scanning');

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
        } catch {
          // Fall through to @zxing/browser if native BarcodeDetector fails to initialize
        }
      }

      // 3. Lazy fallback to @zxing/browser reusing the already-open MediaStream
      try {
        const { BrowserMultiFormatReader } = await import('@zxing/browser');
        if (cancelled) return;
        const reader = new BrowserMultiFormatReader();
        setStatus('scanning');
        zxingControls = await reader.decodeFromStream(stream, video, (result) => {
          if (result) {
            emit(result.getText());
          }
        });
      } catch {
        if (cancelled) return;
        setStatus('error');
        setErrorMessage(t('common.codes.cameraUnavailable'));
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
  }, [active, facingMode, retryTick, t]);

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
            <span>{errorMessage}</span>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setRetryTick((n) => n + 1)}
            >
              {t('common.actions.retry')}
            </Button>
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
