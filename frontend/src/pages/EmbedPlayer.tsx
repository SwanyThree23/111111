import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';

interface EmbedData {
  streamId: string;
  title: string;
  whepUrl: string;
  livekitUrl: string;
  livekitToken: string;
  isLive: boolean;
}

// PostMessage commands the host page can send into the iframe:
//   { type: 'seewhy:play' }
//   { type: 'seewhy:pause' }
//   { type: 'seewhy:volume', value: 0–1 }
//   { type: 'seewhy:mute' }
//   { type: 'seewhy:unmute' }

export default function EmbedPlayer() {
  const { viewKey } = useParams<{ viewKey: string }>();
  const videoRef  = useRef<HTMLVideoElement>(null);
  const pcRef     = useRef<RTCPeerConnection | null>(null);
  const [data, setData]       = useState<EmbedData | null>(null);
  const [error, setError]     = useState('');
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(true);
  const [muted, setMuted]     = useState(false);

  // Fetch stream info
  useEffect(() => {
    if (!viewKey) return;
    fetch(`/api/embed/${encodeURIComponent(viewKey)}`)
      .then(r => r.json())
      .then((d: EmbedData & { error?: string }) => {
        if (d.error) { setError(d.error); setLoading(false); return; }
        setData(d);
        setLoading(false);
      })
      .catch(() => { setError('Failed to load stream'); setLoading(false); });
  }, [viewKey]);

  // WHEP WebRTC connection
  async function connectWhep(whepUrl: string) {
    const pc = new RTCPeerConnection({
      iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
    });
    pcRef.current = pc;

    pc.addTransceiver('video', { direction: 'recvonly' });
    pc.addTransceiver('audio', { direction: 'recvonly' });

    pc.ontrack = (e) => {
      if (videoRef.current && e.streams[0]) {
        videoRef.current.srcObject = e.streams[0];
        videoRef.current.play().catch(() => {});
        setPlaying(true);
      }
    };

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);

    const res = await fetch(whepUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/sdp' },
      body: offer.sdp,
    });

    if (res.status === 201 || res.ok) {
      const location = res.headers.get('Location');
      const answerSdp = await res.text();
      if (answerSdp.startsWith('v=0')) {
        await pc.setRemoteDescription({ type: 'answer', sdp: answerSdp });
      } else if (location) {
        // Redirect pattern — fetch the answer from the Location
        const r2 = await fetch(location, { headers: { Accept: 'application/sdp' } });
        const sdp = await r2.text();
        await pc.setRemoteDescription({ type: 'answer', sdp });
      }
    }
  }

  useEffect(() => {
    if (!data?.whepUrl) return;
    connectWhep(data.whepUrl).catch(err => {
      console.error('[embed] WHEP connection failed:', err);
    });
    return () => { pcRef.current?.close(); };
  }, [data?.whepUrl]);

  // PostMessage API
  useEffect(() => {
    function onMessage(e: MessageEvent) {
      const v = videoRef.current;
      if (!v) return;
      const { type, value } = e.data ?? {};
      if (type === 'seewhy:play')   { v.play(); setPlaying(true); }
      if (type === 'seewhy:pause')  { v.pause(); setPlaying(false); }
      if (type === 'seewhy:volume') { v.volume = Math.min(1, Math.max(0, value ?? 1)); }
      if (type === 'seewhy:mute')   { v.muted = true;  setMuted(true); }
      if (type === 'seewhy:unmute') { v.muted = false; setMuted(false); }
    }
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  if (loading) {
    return (
      <div className="w-full h-screen flex items-center justify-center bg-black">
        <div className="w-6 h-6 border-2 border-white/20 border-t-white rounded-full animate-spin" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="w-full h-screen flex flex-col items-center justify-center bg-black gap-3">
        <div className="w-10 h-10 rounded-full bg-white/5 flex items-center justify-center">
          <span className="text-white/40 text-xl">•</span>
        </div>
        <p className="text-white/40 text-sm font-mono">{error}</p>
      </div>
    );
  }

  return (
    <div
      className="w-full h-screen bg-black flex flex-col relative select-none"
      style={{ fontFamily: 'monospace' }}
    >
      {/* Video */}
      <video
        ref={videoRef}
        className="w-full h-full object-contain"
        autoPlay
        playsInline
        muted={muted}
        controls={false}
      />

      {/* Live badge */}
      {playing && (
        <div className="absolute top-3 left-3 flex items-center gap-1.5 bg-red-700/90 backdrop-blur-sm rounded px-2 py-1">
          <div className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
          <span className="text-white text-[10px] font-bold tracking-widest">LIVE</span>
        </div>
      )}

      {/* Title */}
      {data?.title && (
        <div
          className="absolute bottom-0 left-0 right-0 px-3 py-2 pointer-events-none"
          style={{ background: 'linear-gradient(to top, rgba(0,0,0,0.75), transparent)' }}
        >
          <p className="text-white/80 text-xs truncate">{data.title}</p>
          <p className="text-white/30 text-[10px]">SeeWhy LIVE</p>
        </div>
      )}

      {/* Waiting overlay */}
      {!playing && !error && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/80">
          <div className="w-4 h-4 border-2 border-white/20 border-t-white/60 rounded-full animate-spin" />
          <p className="text-white/40 text-xs font-mono">Connecting…</p>
        </div>
      )}
    </div>
  );
}
