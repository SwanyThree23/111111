import { useState, useCallback } from 'react';

export interface AudioProSettings {
  stereo:            boolean;
  echoCancellation:  boolean;
  noiseSuppression:  boolean;
  autoGainControl:   boolean;
  bitrate:           number; // kbps: 128 | 192 | 320
}

const STORAGE_KEY = 'seewhy_audio_pro';

function loadSettings(): AudioProSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return { ...defaults(), ...JSON.parse(raw) };
  } catch { /* ignore */ }
  return defaults();
}

function defaults(): AudioProSettings {
  return {
    stereo:           false,
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl:  true,
    bitrate:          128,
  };
}

export function useAudioPro() {
  const [settings, setSettings] = useState<AudioProSettings>(loadSettings);

  const update = useCallback((patch: Partial<AudioProSettings>) => {
    setSettings(prev => {
      const next = { ...prev, ...patch };
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  }, []);

  // Builds getUserMedia audio constraints from current settings
  const audioConstraints = useCallback((): MediaTrackConstraints => ({
    echoCancellation: settings.echoCancellation,
    noiseSuppression: settings.noiseSuppression,
    autoGainControl:  settings.autoGainControl,
    channelCount:     settings.stereo ? 2 : 1,
  }), [settings]);

  return { settings, update, audioConstraints };
}
