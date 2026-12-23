/** One hidden file input and the handling of whatever comes out of it. */

import { useRef } from 'react';
import { useStore } from '../state/store';
import { mirrorPhoto, readPhoto } from '../ui/photo';

export function usePhotoPicker() {
  const ref = useRef<HTMLInputElement>(null);
  const input = (
    <input
      ref={ref} type="file" accept="image/*" hidden data-testid="photo-input"
      onChange={async (e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        const { loadTraceImage, showToast } = useStore.getState();
        try {
          const p = await readPhoto(file);
          loadTraceImage(p.src, p.width, p.height);
        } catch {
          showToast('This browser can’t open that photo. Save it as a JPEG or PNG and try again.', 'error');
        }
      }}
    />
  );
  return { input, pick: () => ref.current?.click() };
}

export async function flipPhoto() {
  const { trace, replaceTraceSource, showToast } = useStore.getState();
  if (!trace) return;
  try {
    replaceTraceSource(await mirrorPhoto(trace.src, trace.imgW, trace.imgH));
  } catch {
    showToast('The photo couldn’t be flipped.', 'error');
  }
}
