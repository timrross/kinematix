import { useEffect, useState } from 'react';

/** The stacked, finger-first layout. Keep in step with layout.css. */
export const STACKED = '(max-width: 979px) and (min-height: 501px), (max-width: 639px)';

export function useMedia(query: string): boolean {
  const supported = typeof matchMedia === 'function';
  const [on, setOn] = useState(() => supported && matchMedia(query).matches);
  useEffect(() => {
    if (!supported) return;
    const m = matchMedia(query);
    const update = () => setOn(m.matches);
    update();
    m.addEventListener('change', update);
    return () => m.removeEventListener('change', update);
  }, [query, supported]);
  return on;
}
