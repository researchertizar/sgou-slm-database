/** Full-screen multi-shot camera viewfinder with A4 guide frame & seamless native camera fallback. */
import { useEffect, useRef, useState } from 'preact/hooks';
import { Icon } from '../../components/Icon';
import { showToast } from '../../components/Toast';

export function CameraModal({
  onCapture,
  onFallbackFile,
  onClose
}: {
  onCapture: (blob: Blob) => Promise<void>;
  onFallbackFile: () => void;
  onClose: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [shots, setShots] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    if (!navigator.mediaDevices?.getUserMedia) {
      showToast('Using your phone camera app');
      onFallbackFile();
      onClose();
      return;
    }
    void navigator.mediaDevices
      .getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 2560 } }, audio: false })
      .then((stream) => {
        if (!alive) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) videoRef.current.srcObject = stream;
      })
      .catch(() => {
        if (!alive) return;
        showToast('Camera blocked — opening phone camera');
        onFallbackFile();
        onClose();
      });

    return () => {
      alive = false;
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, []);

  const snap = async () => {
    const v = videoRef.current;
    if (!v || busy || v.videoWidth < 10) return;
    setBusy(true);
    try {
      const c = document.createElement('canvas');
      c.width = v.videoWidth;
      c.height = v.videoHeight;
      c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height);
      const blob = await new Promise<Blob | null>((res) => c.toBlob((b) => res(b), 'image/jpeg', 0.88));
      if (blob) {
        await onCapture(blob);
        setShots((s) => s + 1);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div class="cam-overlay" role="dialog" aria-modal="true" aria-label="Camera scanner">
      <div class="cam-top">
        <button type="button" class="icon-btn" style={{ color: '#FFFFFF' }} onClick={onClose} aria-label="Close camera">
          <Icon name="x" />
        </button>
        <b style={{ fontSize: '0.94rem' }}>Align notebook inside frame</b>
        <span style={{ width: '44px' }} />
      </div>
      <div class="cam-stage">
        <video ref={videoRef} class="cam-video" autoPlay playsInline muted />
        <div class="cam-guide" aria-hidden="true" />
      </div>
      <div class="cam-foot">
        <span style={{ fontSize: '0.82rem', minWidth: '72px' }}>{shots > 0 ? `${shots} saved` : 'Ready'}</span>
        <button type="button" class="cam-shutter" onClick={() => void snap()} aria-label="Take photo" />
        <button type="button" class="btn primary sm" onClick={onClose}>
          {shots > 0 ? `Done (${shots})` : 'Close'}
        </button>
      </div>
    </div>
  );
}
