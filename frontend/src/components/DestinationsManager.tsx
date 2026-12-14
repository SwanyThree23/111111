import { useState, useEffect } from 'react';

interface Destination {
  id: string;
  platform: string;
  label: string;
  rtmpBaseUrl: string;
  isActive: boolean;
  createdAt: string;
}

const PLATFORMS = [
  { value: 'youtube', label: 'YouTube Live' },
  { value: 'twitch', label: 'Twitch' },
  { value: 'facebook', label: 'Facebook Live' },
  { value: 'kick', label: 'Kick' },
  { value: 'tiktok', label: 'TikTok Live' },
  { value: 'custom', label: 'Custom RTMP' },
];

export default function DestinationsManager() {
  const [destinations, setDestinations] = useState<Destination[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);

  const [platform, setPlatform] = useState('youtube');
  const [label, setLabel] = useState('');
  const [streamKey, setStreamKey] = useState('');
  const [customRtmpUrl, setCustomRtmpUrl] = useState('');
  const [channelUrl, setChannelUrl] = useState('');
  const [followers, setFollowers] = useState('');
  const [saving, setSaving] = useState(false);

  const token = localStorage.getItem('token');

  async function fetchDestinations() {
    try {
      const res = await fetch('/api/destinations', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('Failed to load destinations');
      const data = await res.json();
      setDestinations(data.destinations ?? []);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Error loading destinations');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { fetchDestinations(); }, []);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const body: Record<string, string | number> = { platform, label, streamKey };
      if (channelUrl.trim()) body.channelUrl = channelUrl.trim();
      if (followers.trim() !== '' && Number.isFinite(Number(followers))) body.followers = Math.max(0, Math.floor(Number(followers)));
      if (platform === 'custom') body.rtmpBaseUrl = customRtmpUrl;
      const res = await fetch('/api/destinations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error ?? 'Failed to add destination');
      }
      setShowAddForm(false);
      setPlatform('youtube');
      setLabel('');
      setStreamKey('');
      setCustomRtmpUrl('');
      setChannelUrl('');
      setFollowers('');
      await fetchDestinations();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Error saving destination');
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(id: string, current: boolean) {
    await fetch(`/api/destinations/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ isActive: !current }),
    });
    await fetchDestinations();
  }

  async function handleDelete(id: string) {
    if (!confirm('Remove this destination?')) return;
    await fetch(`/api/destinations/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    await fetchDestinations();
  }

  const platformLabel = (val: string) => PLATFORMS.find(p => p.value === val)?.label ?? val;

  return (
    <div className="bg-obsidian/60 rounded-xl p-5 border border-white/10">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h3 className="text-white font-semibold text-sm">Stream Destinations</h3>
          <p className="text-white/40 text-xs mt-0.5">Keys are encrypted and never shown after saving</p>
        </div>
        {!showAddForm && (
          <button
            onClick={() => setShowAddForm(true)}
            className="text-xs bg-burgundy/80 hover:bg-burgundy text-white px-3 py-1.5 rounded-lg transition-colors"
          >
            + Add
          </button>
        )}
      </div>

      {error && (
        <div className="text-red-400 text-xs bg-red-900/20 border border-red-800/40 rounded-lg px-3 py-2 mb-3">
          {error}
        </div>
      )}

      {showAddForm && (
        <form onSubmit={handleAdd} className="bg-white/5 rounded-lg p-4 mb-4 space-y-3 border border-white/10">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-white/60 text-xs block mb-1">Platform</label>
              <select
                value={platform}
                onChange={e => setPlatform(e.target.value)}
                className="w-full bg-white/10 text-white text-sm rounded-lg px-3 py-2 border border-white/20 focus:outline-none focus:border-gold/60"
              >
                {PLATFORMS.map(p => (
                  <option key={p.value} value={p.value}>{p.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-white/60 text-xs block mb-1">Label (optional)</label>
              <input
                type="text"
                value={label}
                onChange={e => setLabel(e.target.value)}
                placeholder="e.g. Main channel"
                className="w-full bg-white/10 text-white text-sm rounded-lg px-3 py-2 border border-white/20 focus:outline-none focus:border-gold/60 placeholder-white/30"
              />
            </div>
          </div>

          {platform === 'custom' && (
            <div>
              <label className="text-white/60 text-xs block mb-1">RTMP URL</label>
              <input
                type="text"
                value={customRtmpUrl}
                onChange={e => setCustomRtmpUrl(e.target.value)}
                placeholder="rtmp://your-server.com/live"
                required
                className="w-full bg-white/10 text-white text-sm rounded-lg px-3 py-2 border border-white/20 focus:outline-none focus:border-gold/60 placeholder-white/30"
              />
            </div>
          )}

          <div>
            <label className="text-white/60 text-xs block mb-1">Stream Key</label>
            <input
              type="password"
              value={streamKey}
              onChange={e => setStreamKey(e.target.value)}
              placeholder="Paste your stream key — stored encrypted"
              required
              autoComplete="new-password"
              className="w-full bg-white/10 text-white text-sm rounded-lg px-3 py-2 border border-white/20 focus:outline-none focus:border-gold/60 placeholder-white/30"
            />
          </div>

          <div className="grid grid-cols-1 xs:grid-cols-3 gap-3">
            <div className="xs:col-span-2">
              <label className="text-white/60 text-xs block mb-1">Channel link (optional, shown to viewers while you broadcast)</label>
              <input type="url" value={channelUrl} onChange={e => setChannelUrl(e.target.value)} placeholder="https://…"
                className="w-full bg-white/10 text-white text-sm rounded-lg px-3 py-2 border border-white/20 focus:outline-none focus:border-gold/60 placeholder-white/30" />
            </div>
            <div>
              <label className="text-white/60 text-xs block mb-1">Followers (self-reported)</label>
              <input type="number" min={0} inputMode="numeric" value={followers} onChange={e => setFollowers(e.target.value)} placeholder="0"
                className="w-full bg-white/10 text-white text-sm rounded-lg px-3 py-2 border border-white/20 focus:outline-none focus:border-gold/60 placeholder-white/30" />
            </div>
          </div>

          <div className="flex gap-2 justify-end">
            <button
              type="button"
              onClick={() => { setShowAddForm(false); setError(''); }}
              className="text-xs text-white/60 hover:text-white px-3 py-1.5 rounded-lg transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="text-xs bg-gold/80 hover:bg-gold disabled:opacity-50 text-black font-semibold px-4 py-1.5 rounded-lg transition-colors"
            >
              {saving ? 'Saving…' : 'Save destination'}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <p className="text-white/40 text-xs text-center py-4">Loading…</p>
      ) : destinations.length === 0 ? (
        <p className="text-white/30 text-xs text-center py-4">No destinations yet. Add one above to multistream.</p>
      ) : (
        <ul className="space-y-2">
          {destinations.map(d => (
            <li key={d.id} className="flex items-center justify-between bg-white/5 rounded-lg px-3 py-2.5 border border-white/10">
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className={`w-2 h-2 rounded-full flex-shrink-0 ${d.isActive ? 'bg-green-400' : 'bg-white/20'}`}
                />
                <div className="min-w-0">
                  <p className="text-white text-xs font-medium truncate">
                    {d.label || platformLabel(d.platform)}
                  </p>
                  <p className="text-white/40 text-xs">{platformLabel(d.platform)} · key ••••••••</p>
                </div>
              </div>
              <div className="flex items-center gap-2 flex-shrink-0">
                <button
                  onClick={() => toggleActive(d.id, d.isActive)}
                  className={`text-xs px-2 py-1 rounded transition-colors ${
                    d.isActive
                      ? 'bg-green-900/40 text-green-400 hover:bg-red-900/40 hover:text-red-400'
                      : 'bg-white/10 text-white/50 hover:bg-green-900/40 hover:text-green-400'
                  }`}
                >
                  {d.isActive ? 'Active' : 'Off'}
                </button>
                <button
                  onClick={() => handleDelete(d.id)}
                  className="text-white/30 hover:text-red-400 text-xs px-1.5 py-1 rounded transition-colors"
                >
                  ✕
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
