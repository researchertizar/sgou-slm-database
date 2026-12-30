/** Full-screen Original vs Enhanced A/B compare sheet with rotate & delete actions. */
import { useEffect, useState } from 'preact/hooks';
import { SegmentedControl } from '../../components/Controls';
import { Icon } from '../../components/Icon';
import { Sheet } from '../../components/Sheet';
import { getPageBlob } from './drafts-db';
import type { AssignmentPage } from './types';

export function PageCompareSheet({
  page,
  pdfPageNum,
  totalPages,
  onToggleEnhance,
  onRotate,
  onDelete,
  onClose
}: {
  page: AssignmentPage;
  pdfPageNum: number;
  totalPages: number;
  onToggleEnhance: (wantEnhanced: boolean) => Promise<void>;
  onRotate: (delta: 90 | -90) => Promise<void>;
  onDelete: () => void;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<'orig' | 'enh'>(page.useEnhanced && page.hasEnhancedBlob ? 'enh' : 'orig');
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setMode(page.useEnhanced && page.hasEnhancedBlob ? 'enh' : 'orig');
  }, [page.id, page.useEnhanced, page.hasEnhancedBlob]);

  useEffect(() => {
    let alive = true;
    let objUrl = '';
    const variant = mode === 'enh' && page.hasEnhancedBlob ? 'enhanced' : 'original';
    void getPageBlob(page.id, variant).then((b) => {
      if (!alive || !b) return;
      objUrl = URL.createObjectURL(b);
      setUrl(objUrl);
    });
    return () => {
      alive = false;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [page.id, page.hasEnhancedBlob, mode]);

  const switchMode = async (next: 'orig' | 'enh') => {
    setBusy(true);
    try {
      await onToggleEnhance(next === 'enh');
      setMode(next);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      title={`Page ${pdfPageNum} of ${totalPages}`}
      subtitle={page.sourceFileName}
      wide
      onClose={onClose}
      footer={
        <div class="row-between" style={{ width: '100%', gap: '8px' }}>
          <button type="button" class="btn secondary sm" onClick={() => void onRotate(-90)}>
            <Icon name="rotate-ccw" size="xs" /> Left
          </button>
          <button type="button" class="btn secondary sm" onClick={() => void onRotate(90)}>
            <Icon name="rotate-cw" size="xs" /> Right
          </button>
          <button type="button" class="btn danger sm" onClick={() => { onDelete(); onClose(); }}>
            <Icon name="trash" size="xs" /> Delete
          </button>
        </div>
      }
    >
      <div class="stack-sm">
        <div class="cmp-stage">
          {url ? (
            <img
              src={url}
              alt={`Preview page ${pdfPageNum}`}
              style={{ transform: `rotate(${page.rotation}deg)` }}
            />
          ) : (
            <span class="t-sub">{busy ? 'Enhancing scan…' : 'Loading…'}</span>
          )}
        </div>
        <SegmentedControl<'orig' | 'enh'>
          ariaLabel="Compare original and enhanced scan"
          value={mode}
          options={[
            { value: 'orig', label: 'Original' },
            { value: 'enh', label: busy ? 'Enhancing…' : 'Enhanced' }
          ]}
          onChange={(v) => void switchMode(v)}
        />
      </div>
    </Sheet>
  );
}
