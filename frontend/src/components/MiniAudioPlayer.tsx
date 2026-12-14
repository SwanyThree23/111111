import { Link } from 'react-router-dom';
import { Pause, Play, Volume2, VolumeX, X } from 'lucide-react';
import { useMiniAudio } from '@/context/MiniAudio';

// Persistent audio bar. Sits above the mobile tab bar (and its safe-area inset); floats bottom-right on desktop.
export default function MiniAudioPlayer() {
  const { track, playing, muted, toggle, toggleMute, stop } = useMiniAudio();
  if (!track) return null;
  return (
    <div
      className="fixed z-[60] left-2 right-2 md:left-auto md:right-4 md:w-80 glass-strong rounded-2xl flex items-center gap-2 pl-2 pr-1 py-1.5 shadow-2xl animate-slide-up"
      style={{ bottom: 'calc(var(--tabbar-h, 4.25rem) + env(safe-area-inset-bottom))', transition: 'bottom 300ms ease-out' }}
      role="region" aria-label="Audio player"
    >
      <button onClick={toggle} aria-label={playing ? 'Pause' : 'Play'}
        className="w-11 h-11 flex-shrink-0 rounded-full bg-gold text-obsidian flex items-center justify-center active:scale-95 transition">
        {playing ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 ml-0.5" />}
      </button>
      <Link to={`/streams/${track.streamId}`} className="flex-1 min-w-0 px-1">
        <p className="text-sm font-medium text-white truncate">{track.title}</p>
        <p className="text-[10px] font-mono text-gold flex items-center gap-1.5">
          <span className={`inline-block w-1.5 h-1.5 rounded-full ${playing ? 'bg-red-500 animate-pulse' : 'bg-white/30'}`} />
          {playing ? 'LIVE AUDIO' : 'PAUSED'}
        </p>
      </Link>
      <button onClick={toggleMute} aria-label={muted ? 'Unmute' : 'Mute'} className="w-10 h-10 flex items-center justify-center text-white/60">
        {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
      </button>
      <button onClick={stop} aria-label="Close player" className="w-10 h-10 flex items-center justify-center text-white/40">
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}
