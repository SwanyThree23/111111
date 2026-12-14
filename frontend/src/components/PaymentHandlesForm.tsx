import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import api from '@/utils/api';

const FIELDS = [
  { key: 'paypalHandle',  label: 'PayPal.me name',  ph: 'yourname' },
  { key: 'cashappHandle', label: 'Cash App $cashtag', ph: 'yourcashtag' },
  { key: 'venmoHandle',   label: 'Venmo username',  ph: 'yourname' },
  { key: 'zelleContact',  label: 'Zelle email or phone', ph: 'you@example.com' },
  { key: 'chimeHandle',   label: 'Chime $ChimeSign', ph: 'yourchimesign' },
] as const;

type Key = (typeof FIELDS)[number]['key'];

export default function PaymentHandlesForm() {
  const [vals, setVals] = useState<Record<Key, string>>({ paypalHandle: '', cashappHandle: '', venmoHandle: '', zelleContact: '', chimeHandle: '' });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.get('/users/me/payment-handles').then((r) => {
      const h = r.data.handles || {};
      setVals((v) => Object.fromEntries(FIELDS.map((f) => [f.key, h[f.key] || v[f.key]])) as Record<Key, string>);
    }).catch(() => {});
  }, []);

  const save = async () => {
    setSaving(true);
    try {
      const body = Object.fromEntries(FIELDS.map((f) => [f.key, vals[f.key].trim() || null]));
      await api.put('/users/me/payment-handles', body);
      toast.success('Payment handles saved');
    } catch { toast.error('Invalid handle — use letters, numbers, . _ - only'); }
    finally { setSaving(false); }
  };

  return (
    <div className="card space-y-4">
      <div>
        <h2 className="font-display text-xl tracking-wider text-white">DIRECT PAYMENTS</h2>
        <p className="text-xs font-mono text-white/40 mt-1">Viewers pay you straight from their app. SeeWhy takes no fee and can't see or refund these payments.</p>
      </div>
      {FIELDS.map((f) => (
        <div key={f.key}>
          <label className="text-xs font-mono text-white/40 uppercase tracking-widest">{f.label}</label>
          <input className="input w-full mt-1" placeholder={f.ph} value={vals[f.key]} onChange={(e) => setVals((v) => ({ ...v, [f.key]: e.target.value }))} />
        </div>
      ))}
      <button onClick={save} disabled={saving} className="btn-primary">{saving ? 'Saving…' : 'Save handles'}</button>
    </div>
  );
}
