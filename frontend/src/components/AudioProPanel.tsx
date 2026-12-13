import { AudioProSettings } from '@/hooks/useAudioPro';
import { Mic, Music } from 'lucide-react';

interface Props {
  settings: AudioProSettings;
  onChange: (patch: Partial<AudioProSettings>) => void;
}

const BITRATES = [128, 192, 320] as const;

function Toggle({ label, description, value, onChange }: {
  label: string;
  description?: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="text-white/70 text-xs font-medium">{label}</p>
        {description && <p className="text-white/30 text-xs mt-0.5">{description}</p>}
      </div>
      <button
        onClick={() => onChange(!value)}
        className={`w-9 h-5 rounded-full flex-shrink-0 relative transition-colors ${value ? 'bg-gold' : 'bg-white/15'}`}
      >
        <span
          className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow-sm transition-all ${value ? 'left-4.5' : 'left-0.5'}`}
          style={{ left: value ? '18px' : '2px' }}
        />
      </button>
    </div>
  );
}

export default function AudioProPanel({ settings, onChange }: Props) {
  return (
    <div className="bg-obsidian/60 rounded-xl p-4 border border-white/10 space-y-4">
      <div className="flex items-center gap-2">
        <Music className="w-3.5 h-3.5 text-gold" />
        <h3 className="text-white font-semibold text-sm">Audio Pro</h3>
      </div>

      <div className="space-y-3">
        <Toggle
          label="Stereo"
          description="Dual-channel audio — good for music"
          value={settings.stereo}
          onChange={v => onChange({ stereo: v })}
        />
        <Toggle
          label="Echo cancellation"
          description="Removes room echo and feedback"
          value={settings.echoCancellation}
          onChange={v => onChange({ echoCancellation: v })}
        />
        <Toggle
          label="Noise suppression"
          description="Filters background noise"
          value={settings.noiseSuppression}
          onChange={v => onChange({ noiseSuppression: v })}
        />
        <Toggle
          label="Auto gain control"
          description="Keeps volume consistent"
          value={settings.autoGainControl}
          onChange={v => onChange({ autoGainControl: v })}
        />

        <div>
          <div className="flex items-center gap-1.5 mb-2">
            <Mic className="w-3 h-3 text-white/40" />
            <p className="text-white/60 text-xs">Audio bitrate</p>
          </div>
          <div className="flex gap-2">
            {BITRATES.map(br => (
              <button
                key={br}
                onClick={() => onChange({ bitrate: br })}
                className={`flex-1 py-1.5 rounded-lg text-xs font-mono border transition-colors ${
                  settings.bitrate === br
                    ? 'bg-gold/20 border-gold/40 text-gold'
                    : 'bg-white/5 border-white/10 text-white/40 hover:bg-white/10'
                }`}
              >
                {br}k
              </button>
            ))}
          </div>
          <p className="text-white/20 text-xs mt-1.5">
            {settings.bitrate === 128 && 'Standard — works on most connections'}
            {settings.bitrate === 192 && 'High quality — recommended for music'}
            {settings.bitrate === 320 && 'Maximum — requires a solid upload connection'}
          </p>
        </div>
      </div>
    </div>
  );
}
