import { Link, useLocation, useParams } from 'react-router-dom';
import { useNavigate } from 'react-router-dom';
import { useSwipeTabs } from '@/hooks/useSwipeTabs';
import {
  LayoutDashboard, Video, Settings, Radio, Compass,
  Zap, BarChart3, DollarSign, Users,
} from 'lucide-react';

export default function BottomTabBar() {
  const location = useLocation();
  const navigate = useNavigate();
  const params = useParams<{ workspaceSlug?: string }>();
  const slug = params.workspaceSlug;

  if (slug) {
    // Workspace tabs
    const base = `/dashboard/${slug}`;
    const WS_TABS = [
      { name: 'Overview', href: `${base}/overview`,     icon: LayoutDashboard },
      { name: 'Content',  href: `${base}/content`,      icon: Video },
      { name: 'Live',     href: `${base}/live-control`, icon: Radio, special: true },
      { name: 'Stats',    href: `${base}/analytics`,    icon: BarChart3 },
      { name: 'Money',    href: `${base}/monetization`, icon: DollarSign },
    ];

    return (
      <div
        className="fixed bottom-0 left-0 right-0 z-50 flex items-end"
        style={{ background: 'rgba(14,14,22,0.82)', backdropFilter: 'blur(18px) saturate(140%)', WebkitBackdropFilter: 'blur(18px) saturate(140%)', borderTop: '1px solid rgba(255,255,255,0.08)', paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        {WS_TABS.map((tab) => {
          const active = location.pathname.startsWith(tab.href);
          if (tab.special) {
            return (
              <Link key={tab.name} to={tab.href} className="flex-1 flex flex-col items-center justify-center py-2 relative">
                <div
                  className="w-12 h-12 -mt-5 mb-0.5 bg-burgundy rounded-full flex items-center justify-center shadow-lg"
                  style={{ boxShadow: '0 0 20px rgba(128,0,32,0.5), 0 4px 12px rgba(0,0,0,0.4)' }}
                >
                  <tab.icon className="w-5 h-5 text-white" />
                </div>
                <span className={`text-[10px] font-mono mt-0.5 ${active ? 'text-gold' : 'text-white/40'}`}>{tab.name}</span>
              </Link>
            );
          }
          return (
            <Link key={tab.name} to={tab.href} onClick={() => { try { navigator.vibrate?.(6); } catch { /* unsupported */ } }} className="flex-1 flex flex-col items-center justify-center py-3 gap-1 transition-colors min-h-[56px]">
              <tab.icon key={active ? 'on' : 'off'} className={`w-5 h-5 transition-colors ${active ? 'text-gold tab-bump' : 'text-white/30'}`} />
              <span className={`text-[10px] font-mono transition-colors ${active ? 'text-gold' : 'text-white/30'}`}>{tab.name}</span>
            </Link>
          );
        })}
      </div>
    );
  }

  // Personal tabs (default)
  const TABS = [
    { name: 'Home',     href: '/dashboard', icon: LayoutDashboard },
    { name: 'Discover', href: '/discover',  icon: Compass },
    { name: 'Live',     href: '/go-live',   icon: Radio, special: true },
    { name: 'Streams',  href: '/streams',   icon: Video },
    { name: 'Settings', href: '/settings',  icon: Settings },
  ];

  return (
    <div
      className="fixed bottom-0 left-0 right-0 z-50 flex items-end"
      style={{ background: 'rgba(14,14,22,0.82)', backdropFilter: 'blur(18px) saturate(140%)', WebkitBackdropFilter: 'blur(18px) saturate(140%)', borderTop: '1px solid rgba(255,255,255,0.08)', paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      {TABS.map((tab) => {
        const active = location.pathname === tab.href || location.pathname.startsWith(tab.href + '/');
        if (tab.special) {
          return (
            <button key={tab.name} onClick={() => navigate('/go-live')} className="flex-1 flex flex-col items-center justify-center py-2 relative">
              <div
                className="w-12 h-12 -mt-5 mb-0.5 bg-burgundy rounded-full flex items-center justify-center shadow-lg"
                style={{ boxShadow: '0 0 20px rgba(128,0,32,0.5), 0 4px 12px rgba(0,0,0,0.4)' }}
              >
                <tab.icon className="w-5 h-5 text-white" />
              </div>
              <span className="text-[10px] font-mono text-white/40 mt-0.5">{tab.name}</span>
            </button>
          );
        }
        return (
          <Link key={tab.name} to={tab.href} onClick={() => { try { navigator.vibrate?.(6); } catch { /* unsupported */ } }} className="flex-1 flex flex-col items-center justify-center py-3 gap-1 transition-colors min-h-[56px]">
            <tab.icon key={active ? 'on' : 'off'} className={`w-5 h-5 transition-colors ${active ? 'text-gold tab-bump' : 'text-white/30'}`} />
            <span className={`text-[10px] font-mono transition-colors ${active ? 'text-gold' : 'text-white/30'}`}>{tab.name}</span>
          </Link>
        );
      })}
    </div>
  );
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
