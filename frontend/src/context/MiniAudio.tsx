import { createContext, useContext, useRef, useState, useCallback, useEffect } from 'react';

interface Track { streamId: string; title: string; hlsUrl: string; subtitle?: string }
interface Ctx {
  track: Track | null;
  playing: boolean;
  muted: boolean;
  play: (t: Track) => void;
  toggle: () => void;
  toggleMute: () => void;
  stop: () => void;
}
const MiniAudioCtx = createContext<Ctx | null>(null);
export const useMiniAudio = () => {
  const c = useContext(MiniAudioCtx);
  if (!c) throw new Error('MiniAudioProvider missing');
  return c;
};

// One <audio> element lives above the router, so listening continues while navigating.
// Audio-only playback from the HLS stream (video is not downloaded by the element: it is an <audio> tag,
// and hls.js is told to prefer the lowest rendition).
export function MiniAudioProvider({ children }: { children: React.ReactNode }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const hlsRef = useRef<any>(null);
  const [track, setTrack] = useState<Track | null>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);

  const teardown = () => { hlsRef.current?.destroy(); hlsRef.current = null; };

  const stop = useCallback(() => {
    const a = audioRef.current;
    teardown();
    if (a) { a.pause(); a.removeAttribute('src'); a.load(); }
    setTrack(null); setPlaying(false);
    if ('mediaSession' in navigator) navigator.mediaSession.metadata = null;
  }, []);

  const play = useCallback((t: Track) => {
    const a = audioRef.current; if (!a) return;
    teardown();
    setTrack(t);
    import('hls.js').then(({ default: Hls }) => {
      if (Hls.isSupported()) {
        const hls = new Hls({ enableWorker: true, startLevel: 0, capLevelToPlayerSize: true });
        hls.loadSource(t.hlsUrl); hls.attachMedia(a);
        hls.on(Hls.Events.MANIFEST_PARSED, () => { a.play().catch(() => {}); });
        hls.on(Hls.Events.ERROR, (_e: unknown, d: { fatal?: boolean }) => { if (d.fatal) stop(); });
        hlsRef.current = hls;
      } else if (a.canPlayType('application/vnd.apple.mpegurl')) {
        a.src = t.hlsUrl; a.play().catch(() => {});
      }
    }).catch(() => stop());
    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: t.subtitle || 'SeeWhy LIVE' });
      navigator.mediaSession.setActionHandler('play', () => a.play());
      navigator.mediaSession.setActionHandler('pause', () => a.pause());
      navigator.mediaSession.setActionHandler('stop', () => stop());
    }
  }, [stop]);

  const toggle = useCallback(() => { const a = audioRef.current; if (!a) return; a.paused ? a.play().catch(() => {}) : a.pause(); }, []);
  const toggleMute = useCallback(() => { const a = audioRef.current; if (!a) return; a.muted = !a.muted; setMuted(a.muted); }, []);

  useEffect(() => () => teardown(), []);

  return (
    <MiniAudioCtx.Provider value={{ track, playing, muted, play, toggle, toggleMute, stop }}>
      {children}
      <audio ref={audioRef} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} playsInline />
    </MiniAudioCtx.Provider>
  );
}
