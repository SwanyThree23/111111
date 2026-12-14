import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '@/utils/api';

interface Props { issuedAt?: string; rotateAfterDays?: number; onRotated: (newKey: string, issuedAt: string) => void }

// Advisory ring: how much of the recommended key lifetime is left. The key does NOT stop working at 0;
// it is a prompt to re-mint before a show. Re-minting changes the key, so OBS must be updated afterwards.
export default function KeyAgeRing({ issuedAt, rotateAfterDays = 90, onRotated }: Props) {
  const [busy, setBusy] = useState(false);
  if (!issuedAt) return null;
  const ageDays = Math.max(0, (Date.now() - new Date(issuedAt).getTime()) / 86_400_000);
  const left = Math.max(0, rotateAfterDays - ageDays);
  const frac = Math.min(1, left / rotateAfterDays);
  const color = left <= 0 ? '#ef4444' : left <= 7 ? '#f59e0b' : '#C9AF37';
  const r = 14, c = 2 * Math.PI * r;

  const rotate = async () => {
    if (!window.confirm('Re-mint your publish key? Your current key stops working immediately and you must paste the new one into OBS.')) return;
    setBusy(true);
    try {
      const res = await api.post('/streams/rotate-key');
      onRotated(res.data.streamKey, new Date().toISOString());
      toast.success('New key minted. Update it in OBS.');
    } catch (e: any) { toast.error(e?.response?.data?.error || 'Could not re-mint the key'); }
    finally { setBusy(false); }
  };

  const label = left <= 0 ? 'Rotation due' : `${Math.ceil(left)}d left`;
  return (
    <div className="flex items-center gap-2" title={`Key age ${Math.floor(ageDays)}d. Recommended rotation every ${rotateAfterDays}d. The key does not expire on its own.`}>
      <svg width="34" height="34" viewBox="0 0 34 34" role="img" aria-label={`Publish key: ${label}`}>
        <circle cx="17" cy="17" r={r} fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth="3" />
        <circle cx="17" cy="17" r={r} fill="none" stroke={color} strokeWidth="3" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - frac)} transform="rotate(-90 17 17)" style={{ transition: 'stroke-dashoffset .6s' }} />
      </svg>
      <span className="text-[11px] font-mono" style={{ color }}>{label}</span>
      <button onClick={rotate} disabled={busy} aria-label="Re-mint publish key" className="p-1.5 rounded-lg bg-white/5 border border-white/10 text-white/50 min-h-[32px] min-w-[32px] flex items-center justify-center disabled:opacity-40">
        <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
      </button>
    </div>
  );
}
