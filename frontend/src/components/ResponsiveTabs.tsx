import { useState, useEffect, useRef } from 'react';
import { ChevronDown, Check } from 'lucide-react';
import { useSwipeTabs } from '@/hooks/useSwipeTabs';

export interface TabDef<T extends string> { id: T; label: string; badge?: number }
interface Props<T extends string> {
  tabs: readonly TabDef<T>[];
  active: T;
  onChange: (id: T) => void;
  children: React.ReactNode;       // active panel content
  className?: string;
}

// Tab pills that become an accordion-style picker on ultra-narrow screens (<380px),
// with swipe left/right between tabs on touch devices.
export default function ResponsiveTabs<T extends string>({ tabs, active, onChange, children, className = '' }: Props<T>) {
  const [open, setOpen] = useState(false);
  const swipe = useSwipeTabs(tabs.map((t) => t.id), active, onChange);
  const activeRef = useRef<HTMLButtonElement>(null);
  const current = tabs.find((t) => t.id === active);

  useEffect(() => { setOpen(false); activeRef.current?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }); }, [active]);

  return (
    <div className={`flex flex-col min-h-0 gap-2 ${className}`}>
      {/* Ultra-narrow: collapsible accordion */}
      <div className="xs:hidden flex-shrink-0">
        <button
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="w-full flex items-center justify-between px-4 min-h-[44px] rounded-xl glass text-sm font-mono text-white"
        >
          <span className="flex items-center gap-2">
            <span className="w-1.5 h-1.5 rounded-full bg-gold" />{current?.label}
          </span>
          <ChevronDown className={`w-4 h-4 text-white/50 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
        <div className={`grid transition-all duration-200 ${open ? 'grid-rows-[1fr] mt-1.5' : 'grid-rows-[0fr]'}`}>
          <div className="overflow-hidden">
            <div className="rounded-xl glass p-1 flex flex-col">
              {tabs.map((t) => (
                <button key={t.id} onClick={() => onChange(t.id)}
                  className={`flex items-center justify-between px-3 min-h-[44px] rounded-lg text-sm font-mono ${t.id === active ? 'text-gold bg-gold/10' : 'text-white/60'}`}>
                  <span>{t.label}</span>
                  {t.id === active ? <Check className="w-4 h-4" /> : t.badge ? <span className="text-[10px] px-1.5 rounded-full bg-burgundy/60">{t.badge}</span> : null}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Normal: scrollable pills */}
      <div role="tablist" data-no-swipe
        className="hidden xs:flex flex-shrink-0 gap-1 p-1 rounded-xl glass overflow-x-auto no-scrollbar">
        {tabs.map((t) => (
          <button key={t.id} role="tab" aria-selected={t.id === active}
            ref={t.id === active ? activeRef : undefined}
            onClick={() => onChange(t.id)}
            className={`flex-1 whitespace-nowrap px-3 min-h-[36px] rounded-lg text-[11px] font-mono transition ${
              t.id === active ? 'bg-burgundy/50 text-white shadow-sm' : 'text-white/40 hover:text-white/70'}`}>
            {t.label}{t.badge ? <span className="ml-1 text-[9px] px-1 rounded-full bg-gold/20 text-gold">{t.badge}</span> : null}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto min-h-0 space-y-2 overscroll-contain" {...swipe}>
        {children}
      </div>
    </div>
  );
}
