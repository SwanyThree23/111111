import { useEffect, useRef, useState } from 'react';

// True while the user is scrolling down through a long page; false on scroll up, near the top or bottom.
export function useScrollHide(disabled = false): boolean {
  const [hidden, setHidden] = useState(false);
  const last = useRef(0);
  useEffect(() => {
    if (disabled) { setHidden(false); return; }
    last.current = window.scrollY;
    let raf = 0;
    const update = () => {
      raf = 0;
      const y = Math.max(0, window.scrollY);
      const dy = y - last.current;
      const nearBottom = y + window.innerHeight >= document.documentElement.scrollHeight - 24;
      if (y < 80 || nearBottom || dy < -6) setHidden(false);
      else if (dy > 8) setHidden(true);
      if (Math.abs(dy) > 6) last.current = y;
    };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(update); };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { window.removeEventListener('scroll', onScroll); if (raf) cancelAnimationFrame(raf); };
  }, [disabled]);
  return hidden;
}
