import { useEffect, useState } from 'react';
import { Copy, ExternalLink } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '@/utils/api';

interface Handles {
  paypalHandle?: string | null;
  cashappHandle?: string | null;
  venmoHandle?: string | null;
  zelleContact?: string | null;
  chimeHandle?: string | null;
}

interface Method { id: string; label: string; value: string; href?: string; color: string }

function buildMethods(h: Handles): Method[] {
  const out: Method[] = [];
  if (h.paypalHandle)  out.push({ id: 'paypal',  label: 'PayPal',   value: h.paypalHandle,  href: `https://paypal.me/${encodeURIComponent(h.paypalHandle)}`,        color: '#0070BA' });
  if (h.cashappHandle) out.push({ id: 'cashapp', label: 'Cash App', value: `$${h.cashappHandle}`, href: `https://cash.app/$${encodeURIComponent(h.cashappHandle)}`, color: '#00C244' });
  if (h.venmoHandle)   out.push({ id: 'venmo',   label: 'Venmo',    value: `@${h.venmoHandle}`,   href: `https://venmo.com/${encodeURIComponent(h.venmoHandle)}`,    color: '#3D95CE' });
  if (h.zelleContact)  out.push({ id: 'zelle',   label: 'Zelle',    value: h.zelleContact,  color: '#6D1ED4' });
  if (h.chimeHandle)   out.push({ id: 'chime',   label: 'Chime',    value: `$${h.chimeHandle}`,  color: '#1EC677' });
  return out;
}

export default function DirectPayPanel({ username }: { username?: string }) {
  const [methods, setMethods] = useState<Method[]>([]);

  useEffect(() => {
    if (!username) return;
    api.get(`/users/${encodeURIComponent(username)}/payment-handles`)
      .then((r) => setMethods(buildMethods(r.data.handles || {})))
      .catch(() => setMethods([]));
  }, [username]);

  if (methods.length === 0) return null;

  const copy = (v: string) => { navigator.clipboard.writeText(v); toast.success('Copied!'); };

  return (
    <div className="space-y-2">
      <p className="text-[10px] font-mono text-white/30 uppercase tracking-widest">Pay creator directly · no platform fee</p>
      {methods.map((m) => (
        <div key={m.id} className="flex items-center gap-2 p-2 rounded-xl" style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)' }}>
          <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: m.color }} />
          <div className="flex-1 min-w-0">
            <p className="text-xs font-mono text-white/80">{m.label}</p>
            <p className="text-[11px] font-mono text-white/40 truncate">{m.value}</p>
          </div>
          {m.href && (
            <a href={m.href} target="_blank" rel="noopener noreferrer" className="btn-ghost p-1.5" title={`Open ${m.label}`}>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
          <button onClick={() => copy(m.value)} className="btn-ghost p-1.5" title="Copy"><Copy className="w-3.5 h-3.5" /></button>
        </div>
      ))}
      <p className="text-[10px] font-mono text-white/20 leading-relaxed">Direct payments happen outside SeeWhy. No receipts or buyer protection from us.</p>
    </div>
  );
}
