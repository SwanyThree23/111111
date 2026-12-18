import { useState, useEffect } from 'react';
import { Outlet, Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  LayoutDashboard, Video, BarChart3, Settings, LogOut, Menu, ChevronLeft,
  Radio, Tv2, Wifi, WifiOff, Users, DollarSign, Zap, Bell, Compass,
} from 'lucide-react';
import { useAuth } from '@/utils/auth';
import { useWebSocket } from '@/hooks/useWebSocket';
import { useBreakpoint } from '@/hooks/useBreakpoint';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { WorkspaceProvider } from '@/contexts/WorkspaceContext';
import { RoleGate } from './RoleGate';
import WorkspaceSwitcher from './WorkspaceSwitcher';
import BottomTabBar, { SwipeTabsMain } from './BottomTabBar';
import MobileDrawer from './MobileDrawer';
import api from '@/utils/api';

function WorkspaceLayoutInner() {
  const [collapsed, setCollapsed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const location = useLocation();
  const navigate = useNavigate();
  const { workspaceSlug } = useParams<{ workspaceSlug: string }>();
  const { user, logout } = useAuth();
  const { isConnected } = useWebSocket();
  const { isMobile } = useBreakpoint();
  const { workspace, myRole } = useWorkspace();

  useEffect(() => {
    api.get('/users/me/notifications')
      .then((r) => setUnreadCount(r.data.unreadCount ?? 0))
      .catch(() => {});
  }, []);

  const base = `/dashboard/${workspaceSlug}`;

  const NAV = [
    { name: 'Overview',       href: `${base}/overview`,      icon: LayoutDashboard, action: null },
    { name: 'Live Control',   href: `${base}/live-control`,  icon: Zap,             action: null },
    { name: 'Content & VODs', href: `${base}/content`,       icon: Video,           action: null },
    { name: 'Analytics',      href: `${base}/analytics`,     icon: BarChart3,       action: 'analytics.view' as const },
    { name: 'Monetization',   href: `${base}/monetization`,  icon: DollarSign,      action: 'workspace.billing' as const },
    { name: 'Team',           href: `${base}/team`,          icon: Users,           action: 'member.invite' as const },
    { name: 'Settings',       href: `${base}/settings`,      icon: Settings,        action: null },
  ];

  const { can } = useWorkspace();

  const visibleNav = NAV.filter((item) => item.action === null || can(item.action as any));

  if (isMobile) {
    return (
      <div className="min-h-screen bg-obsidian text-white">
        <header
          className="fixed top-0 left-0 right-0 z-30 flex items-center justify-between px-4 h-14 flex-shrink-0"
          style={{ background: '#12121C', borderBottom: '1px solid rgba(255,255,255,0.08)' }}
        >
          <button onClick={() => setDrawerOpen(true)} className="p-2 hover:bg-white/10 rounded-xl transition text-white/60">
            <Menu className="w-5 h-5" />
          </button>
          <div className="flex flex-col items-center">
            <span className="font-display text-lg tracking-widest text-white">
              SEEWHY<span className="text-gold"> LIVE</span>
            </span>
            {workspace && (
              <span className="text-[10px] text-white/40 font-mono -mt-0.5">{workspace.name}</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {workspace && (
              <span className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
                myRole === 'owner' ? 'border-gold/40 text-gold' :
                myRole === 'admin' ? 'border-purple-400/40 text-purple-300' :
                'border-white/20 text-white/40'
              }`}>{myRole}</span>
            )}
            {isConnected ? <Wifi className="w-4 h-4 text-green-500" /> : <WifiOff className="w-4 h-4 text-red-500/60" />}
          </div>
        </header>
        <MobileDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)}
          workspaceSlug={workspaceSlug} workspaceName={workspace?.name} />
        <SwipeTabsMain className="pt-14 pb-24 px-3 xs:px-4 min-h-[100dvh]"><Outlet /></SwipeTabsMain>
        <BottomTabBar />
      </div>
    );
  }

  return (
    <div className="min-h-screen flex bg-obsidian">
      <aside
        className={`${collapsed ? 'w-[72px]' : 'w-64'} flex-shrink-0 bg-obsidian-50
                    flex flex-col fixed h-full z-40 transition-all duration-300`}
        style={{ borderRight: '1px solid rgba(255,255,255,0.08)' }}
      >
        {/* Brand + collapse */}
        <div
          className={`flex items-center h-16 ${collapsed ? 'justify-center px-4' : 'px-5 gap-3'}`}
          style={{ borderBottom: '1px solid rgba(255,255,255,0.08)' }}
        >
          {!collapsed && (
            <div className="flex-1 min-w-0">
              <span className="font-display text-gold text-xl tracking-widest">SEEWHY</span>
              <span className="font-display text-white/60 text-xl tracking-widest"> LIVE</span>
            </div>
          )}
          {collapsed && (
            <div className="w-8 h-8 bg-burgundy rounded-lg flex items-center justify-center">
              <Radio className="w-4 h-4 text-white" />
            </div>
          )}
          <button
            onClick={() => setCollapsed(!collapsed)}
            className="p-1.5 hover:bg-white/10 rounded-lg transition text-white/40 hover:text-white"
          >
            {collapsed ? <Menu className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        </div>

        {/* Workspace switcher */}
        {!collapsed && (
          <div className="p-3" style={{ borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
            <p className="text-[10px] font-mono text-white/30 uppercase tracking-widest px-2 mb-2">Workspace</p>
            <WorkspaceSwitcher />
            {myRole && (
              <p className={`text-[10px] font-mono mt-1.5 px-1 ${
                myRole === 'owner' ? 'text-gold' :
                myRole === 'admin' ? 'text-purple-400' :
                myRole === 'editor' ? 'text-blue-400' :
                myRole === 'producer' ? 'text-orange-400' :
                myRole === 'moderator' ? 'text-green-400' :
                'text-white/40'
              }`}>
                Role: {myRole}
              </p>
            )}
          </div>
        )}

        {/* Quick actions */}
        <div className="p-3 space-y-2" style={{ borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
          {!collapsed && (
            <p className="text-[10px] font-mono text-white/30 uppercase tracking-widest px-2 mb-2">Broadcast</p>
          )}
          <RoleGate action="stream.create">
            <button
              onClick={() => navigate(`/go-live?workspace=${workspaceSlug}`)}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl bg-burgundy hover:bg-burgundy-dark
                         transition text-white font-semibold text-sm ${collapsed ? 'justify-center' : ''}`}
            >
              <Radio className="w-4 h-4 flex-shrink-0" />
              {!collapsed && <span>Go Live</span>}
              {!collapsed && <span className="ml-auto"><span className="live-dot" /></span>}
            </button>
          </RoleGate>
          <button
            onClick={() => navigate(`/watch-party/party-${Date.now()}`)}
            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl bg-white/5 hover:bg-white/10
                       border border-white/10 transition text-white/70 hover:text-white font-medium text-sm
                       ${collapsed ? 'justify-center' : ''}`}
          >
            <Tv2 className="w-4 h-4 flex-shrink-0" />
            {!collapsed && <span>Watch Party</span>}
          </button>
        </div>

        {/* Navigation */}
        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {!collapsed && (
            <p className="text-[10px] font-mono text-white/30 uppercase tracking-widest px-2 mb-2">Navigate</p>
          )}
          {visibleNav.map((item) => {
            const active = location.pathname.startsWith(item.href);
            return (
              <Link
                key={item.name}
                to={item.href}
                title={item.name}
                className={`${active ? 'nav-link-active' : 'nav-link'} ${collapsed ? 'justify-center px-3' : ''}`}
              >
                <item.icon className="w-5 h-5 flex-shrink-0" />
                {!collapsed && <span>{item.name}</span>}
              </Link>
            );
          })}

          {/* Global links */}
          <div className="pt-2 border-t border-white/5 mt-2">
            <Link
              to="/discover"
              title="Discover"
              className={`${location.pathname === '/discover' ? 'nav-link-active' : 'nav-link'} ${collapsed ? 'justify-center px-3' : ''}`}
            >
              <Compass className="w-5 h-5 flex-shrink-0" />
              {!collapsed && <span>Discover</span>}
            </Link>
          </div>
        </nav>

        {/* Connection */}
        {!collapsed && (
          <div className="px-4 py-2 flex items-center gap-2 text-xs font-mono text-white/30">
            {isConnected
              ? <><Wifi className="w-3 h-3 text-green-500" /> Live updates active</>
              : <><WifiOff className="w-3 h-3 text-red-500/60" /> Disconnected</>
            }
          </div>
        )}

        {/* User */}
        <div className="p-3" style={{ borderTop: '1px solid rgba(255,255,255,0.08)' }}>
          <div className={`flex items-center gap-3 mb-3 ${collapsed ? 'justify-center' : ''}`}>
            <Link to={user?.username ? `/profile/${user.username}` : '/settings'} className="relative shrink-0">
              <div className="w-9 h-9 bg-gradient-to-br from-burgundy to-gold/60 rounded-full flex items-center justify-center text-white font-bold text-sm">
                {user?.username?.[0]?.toUpperCase() || 'S'}
              </div>
            </Link>
            {!collapsed && (
              <>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-white truncate">{user?.username || 'Creator'}</p>
                  <p className="text-xs text-white/40 font-mono truncate">{user?.email}</p>
                </div>
                <Link to="/settings" className="relative p-1.5 rounded-lg hover:bg-white/10 text-white/40 hover:text-white/70 transition">
                  <Bell className="w-4 h-4" />
                  {unreadCount > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 w-4 h-4 rounded-full bg-red-600 text-white text-[9px] font-bold flex items-center justify-center">
                      {unreadCount > 9 ? '9+' : unreadCount}
                    </span>
                  )}
                </Link>
              </>
            )}
          </div>
          <button
            onClick={() => logout()}
            className={`w-full flex items-center gap-3 px-3 py-2 bg-white/5 hover:bg-red-900/30
                       text-white/50 hover:text-red-400 rounded-xl transition text-sm font-medium
                       ${collapsed ? 'justify-center' : ''}`}
          >
            <LogOut className="w-4 h-4 flex-shrink-0" />
            {!collapsed && <span>Logout</span>}
          </button>
        </div>
      </aside>

      {/* Main canvas */}
      <div className={`flex-1 ${collapsed ? 'ml-[72px]' : 'ml-64'} transition-all duration-300 min-h-screen flex flex-col`}>
        {/* Top header bar */}
        <header
          className="sticky top-0 z-30 flex items-center justify-between px-6 h-14 flex-shrink-0"
          style={{ background: 'rgba(18,18,28,0.9)', borderBottom: '1px solid rgba(255,255,255,0.08)', backdropFilter: 'blur(12px)' }}
        >
          <div className="flex items-center gap-3">
            {workspace && (
              <>
                <span className="text-sm font-semibold text-white">{workspace.name}</span>
                <span className="text-white/20">/</span>
                <span className="text-sm text-white/50 capitalize">
                  {location.pathname.split('/').pop()}
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-3">
            {/* Live status badge */}
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/5 border border-white/10">
              <span className={`w-1.5 h-1.5 rounded-full ${isConnected ? 'bg-green-500 animate-pulse' : 'bg-red-500/60'}`} />
              <span className="text-xs font-mono text-white/50">{isConnected ? 'Connected' : 'Offline'}</span>
            </div>
          </div>
        </header>

        <main className="flex-1 p-6 lg:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

export default function WorkspaceLayout() {
  return (
    <WorkspaceProvider>
      <WorkspaceLayoutInner />
    </WorkspaceProvider>
  );
}
