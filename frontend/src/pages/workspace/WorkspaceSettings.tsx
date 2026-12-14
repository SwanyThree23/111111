import { useState } from 'react';
import { Save, Settings } from 'lucide-react';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { RoleGate } from '@/components/RoleGate';
import api from '@/utils/api';

export default function WorkspaceSettings() {
  const { workspace, refreshWorkspace } = useWorkspace();
  const [name, setName] = useState(workspace?.name ?? '');
  const [logoUrl, setLogoUrl] = useState(workspace?.logoUrl ?? '');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');

  if (!workspace) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true); setMsg('');
    try {
      await api.patch(`/workspaces/${workspace.slug}`, { name, logoUrl });
      await refreshWorkspace();
      setMsg('Saved!');
    } catch (ex: any) {
      setMsg(ex?.response?.data?.error || 'Failed to save');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-xl">
      <h1 className="text-2xl font-bold text-white flex items-center gap-2 mb-6">
        <Settings className="w-6 h-6 text-white/40" /> Workspace Settings
      </h1>

      <RoleGate action="stream.edit" fallback={
        <p className="text-white/40 text-sm">You don't have permission to edit workspace settings.</p>
      }>
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="block text-xs font-mono text-white/40 uppercase tracking-widest mb-1.5">Workspace Name</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white
                         focus:outline-none focus:border-gold/40 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-mono text-white/40 uppercase tracking-widest mb-1.5">Logo URL</label>
            <input
              value={logoUrl}
              onChange={(e) => setLogoUrl(e.target.value)}
              placeholder="https://..."
              className="w-full px-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white
                         placeholder-white/20 focus:outline-none focus:border-gold/40 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-mono text-white/40 uppercase tracking-widest mb-1.5">Slug (read-only)</label>
            <input
              value={workspace.slug}
              readOnly
              className="w-full px-4 py-2.5 rounded-xl bg-white/3 border border-white/5 text-white/30 text-sm font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-mono text-white/40 uppercase tracking-widest mb-1.5">Plan</label>
            <div className="flex items-center gap-2">
              <span className="text-sm text-gold font-semibold capitalize">{workspace.plan}</span>
            </div>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-burgundy hover:bg-burgundy-dark text-white font-semibold text-sm transition disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Saving…' : 'Save Changes'}
          </button>
          {msg && <p className={`text-sm ${msg === 'Saved!' ? 'text-green-400' : 'text-red-400'}`}>{msg}</p>}
        </form>
      </RoleGate>
    </div>
  );
}
