import { Link, useLocation } from 'react-router-dom';
import { Compass } from 'lucide-react';

// Minimal chrome for signed-out visitors on public pages (watch a room without an account).
export default function PublicShell({ children }: { children: React.ReactNode }) {
  const { pathname } = useLocation();
  return (
    <div className="min-h-[100dvh] bg-obsidian text-white flex flex-col">
      <header className="sticky top-0 z-40 flex items-center justify-between gap-2 px-3 sm:px-6 h-14 pt-safe glass-strong" style={{ borderRadius: 0 }}>
        <Link to="/discover" className="font-display text-xl tracking-widest">SEEWHY<span className="text-gold"> LIVE</span></Link>
        <nav className="flex items-center gap-2">
          {pathname !== '/discover' && (
            <Link to="/discover" className="btn-ghost text-xs flex items-center gap-1.5"><Compass className="w-4 h-4" /> Discover</Link>
          )}
          <Link to="/login" className="btn-ghost text-xs">Sign in</Link>
          <Link to="/register" className="btn-gold text-xs !py-2 !px-4">Join</Link>
        </nav>
      </header>
      <main className="flex-1 min-h-0">{children}</main>
    </div>
  );
}
