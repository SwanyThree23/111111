import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronDown, Plus, Check, Building2 } from 'lucide-react';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import api from '@/utils/api';

export default function WorkspaceSwitcher() {
  const { workspace, workspaces, refreshWorkspaces } = useWorkspace();
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newSlug, setNewSlug] = useState('');
  const [err, setErr] = useState('');
  const navigate = useNavigate();

  const handleSwitch = (slug: string) => {
    setOpen(false);
    navigate(`/dashboard/${slug}/overview`);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    try {
      const { data } = await api.post('/workspaces', { name: newName, slug: newSlug });
      await refreshWorkspaces();
      setCreating(false);
      setNewName(''); setNewSlug('');
      navigate(`/dashboard/${data.slug}/overview`);
    } catch (ex: any) {
      setErr(ex?.response?.data?.error || 'Failed to create workspace');
    }
  };

  const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

  return (
    <div className="relative">
      <button
        onClick={() => setOpen(!open)}
        className="w-full flex items-center gap-2 px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10
                   border border-white/10 transition text-left"
      >
        <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-burgundy to-gold/60 flex items-center
                        justify-center text-white font-bold text-xs flex-shrink-0">
          {workspace?.name?.[0]?.toUpperCase() || <Building2 className="w-3.5 h-3.5" />}
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-white truncate">{workspace?.name || 'Select workspace'}</p>
          {workspace?.plan && (
            <p className="text-[10px] text-white/40 font-mono uppercase">{workspace.plan}</p>
          )}
        </div>
        <ChevronDown className={`w-4 h-4 text-white/40 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div
          className="absolute left-0 right-0 mt-1 z-50 rounded-xl border border-white/10 shadow-2xl overflow-hidden"
          style={{ background: '#16162a' }}
        >
          {workspaces.map((ws) => (
            <button
              key={ws.id}
              onClick={() => handleSwitch(ws.slug)}
              className="w-full flex items-center gap-2 px-3 py-2.5 hover:bg-white/5 transition text-left"
            >
              <div className="w-6 h-6 rounded-md bg-gradient-to-br from-burgundy to-gold/60 flex items-center
                              justify-center text-white font-bold text-[10px] flex-shrink-0">
                {ws.name[0].toUpperCase()}
              </div>
              <span className="flex-1 text-sm text-white truncate">{ws.name}</span>
              {ws.slug === workspace?.slug && <Check className="w-3.5 h-3.5 text-gold" />}
            </button>
          ))}

          <div className="border-t border-white/10">
            {creating ? (
              <form onSubmit={handleCreate} className="p-3 space-y-2">
                <input
                  value={newName}
                  onChange={(e) => { setNewName(e.target.value); setNewSlug(slugify(e.target.value)); }}
                  placeholder="Workspace name"
                  className="w-full px-2 py-1.5 text-sm rounded-lg bg-white/5 border border-white/10
                             text-white placeholder-white/30 focus:outline-none focus:border-gold/40"
                />
                <input
                  value={newSlug}
                  onChange={(e) => setNewSlug(slugify(e.target.value))}
                  placeholder="slug"
                  className="w-full px-2 py-1.5 text-sm rounded-lg bg-white/5 border border-white/10
                             text-white/70 placeholder-white/30 font-mono focus:outline-none focus:border-gold/40"
                />
                {err && <p className="text-red-400 text-xs">{err}</p>}
                <div className="flex gap-2">
                  <button type="submit" className="flex-1 py-1.5 text-xs font-semibold rounded-lg bg-burgundy hover:bg-burgundy-dark text-white transition">
                    Create
                  </button>
                  <button type="button" onClick={() => setCreating(false)} className="px-3 py-1.5 text-xs rounded-lg bg-white/5 hover:bg-white/10 text-white/60 transition">
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <button
                onClick={() => { setCreating(true); setOpen(false); setTimeout(() => setOpen(true), 10); }}
                className="w-full flex items-center gap-2 px-3 py-2.5 hover:bg-white/5 transition text-white/50 hover:text-white"
              >
                <Plus className="w-4 h-4" />
                <span className="text-sm">New workspace</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
