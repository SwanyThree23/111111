import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import type { LucideIcon } from 'lucide-react';
import {
  LayoutDashboard, Video, Settings, Radio, Compass,
  BarChart3, DollarSign, Users, MoreHorizontal, X,
} from 'lucide-react';
import { useSwipeTabs } from '@/hooks/useSwipeTabs';
import { useScrollHide } from '@/hooks/useScrollHide';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useWorkspace } from '@/contexts/WorkspaceContext';

interface Tab { name: string; href: string; icon: LucideIcon; special?: boolean }

const BAR_STYLE = {
  background: 'rgba(14,14,22,0.82)', backdropFilter: 'blur(18px) saturate(140%)', WebkitBackdropFilter: 'blur(18px) saturate(140%)',
  borderTop: '1px solid rgba(255,255,255,0.08)', paddingBottom: 'env(safe-area-inset-bottom)',
} as const;

const buzz = () => { try { navigator.vibrate?.(6); } catch { /* unsupported */ } };

function Bar({ tabs, more = [] }: { tabs: Tab[]; more?: Tab[] }) {
  const { pathname } = useLocation();
  const [sheet, setSheet] = useState(false);
  const narrow = useMediaQuery('(max-width: 419px)');
  const hidden = useScrollHide(sheet);
  const isActive = (t: Tab) => pathname === t.href || pathname.startsWith(t.href + '/');
  // Under 420px the overflow items live in the More sheet; wider screens show everything inline.
  const inline = narrow ? tabs : [...tabs, ...more];
  const overflow = narrow ? more : [];
  const moreActive = overflow.some(isActive);

  useEffect(() => { setSheet(false); }, [pathname, narrow]);
  useEffect(() => {
    if (!sheet) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setSheet(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sheet]);
  // Let the mini audio player follow the bar when it slides away.
  useEffect(() => {
    document.documentElement.style.setProperty('--tabbar-h', hidden ? '0.5rem' : '4.25rem');
    return () => { document.documentElement.style.removeProperty('--tabbar-h'); };
  }, [hidden]);

  return (
    <>
      <nav
        aria-label="Primary"
        className="fixed bottom-0 left-0 right-0 z-50 flex items-end transition-transform duration-300 ease-out"
        style={{ ...BAR_STYLE, transform: hidden ? 'translateY(110%)' : 'translateY(0)' }}
      >
        {inline.map((tab) => {
          const active = isActive(tab);
          if (tab.special) {
            return (
              <Link key={tab.name} to={tab.href} className="flex-1 flex flex-col items-center justify-center py-2 relative">
                <div className="w-12 h-12 -mt-5 mb-0.5 bg-burgundy rounded-full flex items-center justify-center shadow-lg"
                     style={{ boxShadow: '0 0 20px rgba(128,0,32,0.5), 0 4px 12px rgba(0,0,0,0.4)' }}>
                  <tab.icon className="w-5 h-5 text-white" />
                </div>
                <span className={`text-[10px] font-mono mt-0.5 ${active ? 'text-gold' : 'text-white/40'}`}>{tab.name}</span>
              </Link>
            );
          }
          return (
            <Link key={tab.name} to={tab.href} onClick={buzz} aria-current={active ? 'page' : undefined}
                  className="flex-1 min-w-0 flex flex-col items-center justify-center py-3 gap-1 transition-colors min-h-[56px]">
              <tab.icon key={active ? 'on' : 'off'} className={`w-5 h-5 transition-colors ${active ? 'text-gold tab-bump' : 'text-white/30'}`} />
              <span className={`text-[10px] font-mono transition-colors truncate max-w-full px-0.5 ${active ? 'text-gold' : 'text-white/30'}`}>{tab.name}</span>
            </Link>
          );
        })}
        {overflow.length > 0 && (
          <button onClick={() => { buzz(); setSheet(true); }} aria-haspopup="dialog" aria-expanded={sheet}
                  className="flex-1 min-w-0 flex flex-col items-center justify-center py-3 gap-1 min-h-[56px]">
            <MoreHorizontal className={`w-5 h-5 ${moreActive ? 'text-gold' : 'text-white/30'}`} />
            <span className={`text-[10px] font-mono ${moreActive ? 'text-gold' : 'text-white/30'}`}>More</span>
          </button>
        )}
      </nav>

      {sheet && overflow.length > 0 && (
        <div className="fixed inset-0 z-[70]" role="dialog" aria-modal="true" aria-label="More">
          <button aria-label="Close" className="absolute inset-0 bg-black/60" onClick={() => setSheet(false)} />
          <div className="absolute bottom-0 left-0 right-0 glass-strong rounded-t-3xl p-4 animate-slide-up"
               style={{ paddingBottom: 'calc(1rem + env(safe-area-inset-bottom))' }}>
            <div className="flex items-center justify-between mb-3">
              <span className="font-display tracking-wider text-white">MORE</span>
              <button onClick={() => setSheet(false)} aria-label="Close" className="w-11 h-11 -mr-2 flex items-center justify-center text-white/50">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {overflow.map((t) => {
                const active = isActive(t);
                return (
                  <Link key={t.name} to={t.href} onClick={() => setSheet(false)}
                        className={`flex flex-col items-center justify-center gap-1.5 min-h-[76px] rounded-2xl border text-xs font-mono ${
                          active ? 'border-gold/40 bg-gold/10 text-gold' : 'border-white/10 bg-white/5 text-white/60'}`}>
                    <t.icon className="w-5 h-5" />
                    {t.name}
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export default function BottomTabBar() {
  const slug = useParams<{ workspaceSlug?: string }>().workspaceSlug;
  return slug ? <WorkspaceBar slug={slug} /> : <PersonalBar />;
}

function WorkspaceBar({ slug }: { slug: string }) {
  const { can } = useWorkspace();
  const base = `/dashboard/${slug}`;
  // Same 7 destinations (and the same permission gates) as the desktop sidebar.
  const tabs: Tab[] = [
    { name: 'Overview', href: `${base}/overview`,     icon: LayoutDashboard },
    { name: 'Content',  href: `${base}/content`,      icon: Video },
    { name: 'Live',     href: `${base}/live-control`, icon: Radio, special: true },
    ...(can('analytics.view') ? [{ name: 'Stats', href: `${base}/analytics`, icon: BarChart3 }] : []),
    ...(can('workspace.billing') ? [{ name: 'Money', href: `${base}/monetization`, icon: DollarSign }] : []),
  ];
  const more: Tab[] = [
    ...(can('member.invite') ? [{ name: 'Team', href: `${base}/team`, icon: Users }] : []),
    { name: 'Settings', href: `${base}/settings`, icon: Settings },
  ];
  return <Bar tabs={tabs} more={more} />;
}

function PersonalBar() {
  const tabs: Tab[] = [
    { name: 'Home',     href: '/dashboard', icon: LayoutDashboard },
    { name: 'Discover', href: '/discover',  icon: Compass },
    { name: 'Live',     href: '/go-live',   icon: Radio, special: true },
    { name: 'Streams',  href: '/streams',   icon: Video },
    { name: 'Settings', href: '/settings',  icon: Settings },
  ];
  return <Bar tabs={tabs} />;
}

const PERSONAL_HREFS = ['/dashboard', '/discover', '/go-live', '/streams', '/settings'] as const;

// Wraps page content on mobile: swipe left/right on a top-level tab page to move to the neighbouring tab.
export function SwipeTabsMain({ className, children }: { className?: string; children: React.ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const slug = useParams<{ workspaceSlug?: string }>().workspaceSlug;
  const hrefs: string[] = slug
    ? ['overview', 'content', 'live-control', 'analytics', 'monetization'].map((t) => `/dashboard/${slug}/${t}`)
    : [...PERSONAL_HREFS];
  const active = hrefs.find((h) => location.pathname === h) ?? '';
  const swipe = useSwipeTabs(hrefs, active, (h: string) => navigate(h));
  // Only the exact top-level tab pages swipe; detail pages (e.g. /streams/:id) keep native gestures.
  return <main className={className} {...(active ? swipe : {})}>{children}</main>;
}
