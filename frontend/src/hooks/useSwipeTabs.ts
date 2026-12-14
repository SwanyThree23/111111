import { useRef, useCallback } from 'react';

// Horizontal swipe between tabs on touch screens.
// Ignores gestures that start in inputs or horizontally scrollable areas, and mostly-vertical drags,
// so scrolling and text selection keep working.
export function useSwipeTabs(ids: readonly string[], active: string, onChange: (id: any) => void) {
  const start = useRef<{ x: number; y: number; t: number } | null>(null);

  const blocked = (el: EventTarget | null): boolean => {
    let n = el as HTMLElement | null;
    while (n && n.nodeType === 1) {
      const tag = n.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || n.isContentEditable) return true;
      if (n.dataset?.noSwipe !== undefined) return true;
      if (n.scrollWidth > n.clientWidth + 4 && getComputedStyle(n).overflowX !== 'visible') return true;
      n = n.parentElement;
    }
    return false;
  };

  const onTouchStart = useCallback((e: React.TouchEvent) => {
    if (e.touches.length !== 1 || blocked(e.target)) { start.current = null; return; }
    start.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() };
  }, []);

  const onTouchEnd = useCallback((e: React.TouchEvent) => {
    const s = start.current; start.current = null;
    if (!s) return;
    const dx = e.changedTouches[0].clientX - s.x;
    const dy = e.changedTouches[0].clientY - s.y;
    if (Math.abs(dx) < 56 || Math.abs(dx) < Math.abs(dy) * 1.6 || Date.now() - s.t > 700) return;
    const i = ids.indexOf(active);
    const next = dx < 0 ? i + 1 : i - 1;
    if (i >= 0 && next >= 0 && next < ids.length) {
      onChange(ids[next]);
      try { navigator.vibrate?.(8); } catch { /* unsupported */ }
    }
  }, [ids, active, onChange]);

  return { onTouchStart, onTouchEnd };
}
