import { useSwipeTabs } from '@/hooks/useSwipeTabs';

interface Props<T extends string> {
  tabs: readonly { id: T; label: string; dot?: 'ok' | 'warn' | 'bad' | null; dotLabel?: string }[];
  active: T;
  onChange: (id: T) => void;
  children: React.ReactNode;
  disabled?: boolean;   // render children only (no bar, no swipe)
}

// Segmented tab bar whose indicator slides between tabs; swipe the content to change tab.
export default function SlidingTabs<T extends string>({ tabs, active, onChange, children, disabled }: Props<T>) {
  const swipe = useSwipeTabs(tabs.map((t) => t.id), active, onChange);
  const i = Math.max(0, tabs.findIndex((t) => t.id === active));
  if (disabled) return <>{children}</>;
  return (
    <div className="flex flex-col min-h-0">
      <div role="tablist" className="relative flex p-1 rounded-2xl glass mx-3 my-2 flex-shrink-0">
        <span aria-hidden className="absolute top-1 bottom-1 left-1 rounded-xl bg-burgundy/60 border border-burgundy-light/40 transition-transform duration-300 ease-out"
          style={{ width: `calc((100% - 0.5rem) / ${tabs.length})`, transform: `translateX(${i * 100}%)` }} />
        {tabs.map((t) => (
          <button key={t.id} role="tab" aria-selected={t.id === active} onClick={() => onChange(t.id)}
            className={`relative z-10 flex-1 min-h-[44px] text-sm font-mono transition-colors ${t.id === active ? 'text-white' : 'text-white/45'}`}>
            {t.label}
            {t.dot && (
              <span role="status" aria-label={t.dotLabel} title={t.dotLabel}
                className={`absolute top-2 right-[22%] w-2 h-2 rounded-full ${t.dot === 'ok' ? 'bg-green-400' : t.dot === 'warn' ? 'bg-amber-400 animate-pulse' : 'bg-red-500'}`} />
            )}
          </button>
        ))}
      </div>
      <div className="flex-1 min-h-0" {...swipe}>{children}</div>
    </div>
  );
}
