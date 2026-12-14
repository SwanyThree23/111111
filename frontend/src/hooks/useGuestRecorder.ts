import { useRef, useState, useCallback } from 'react';

const CHUNK_MS = 5 * 60 * 1000; // 5-minute slices

function pickMimeType(): string {
  const candidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ];
  return candidates.find(t => MediaRecorder.isTypeSupported(t)) ?? 'video/webm';
}

interface RecorderEntry {
  recorder: MediaRecorder;
  sessionId: string;
  chunkIndex: number;
}

interface UseGuestRecorderReturn {
  startRecording: (guestUserId: string, guestName: string, stream: MediaStream) => void;
  stopRecording:  (guestUserId: string) => void;
  stopAll:        () => void;
  isRecording:    (guestUserId: string) => boolean;
  recordingIds:   Set<string>;
}

export function useGuestRecorder(streamId: string): UseGuestRecorderReturn {
  const entries = useRef<Map<string, RecorderEntry>>(new Map());
  const [recordingIds, setRecordingIds] = useState<Set<string>>(new Set());
  const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;

  const uploadChunk = useCallback(async (
    blob: Blob, guestUserId: string, guestName: string, sessionId: string, idx: number
  ) => {
    if (blob.size < 512) return; // skip empty slices
    const form = new FormData();
    form.append('chunk', blob, `chunk-${idx}.webm`);
    form.append('streamId', streamId);
    form.append('guestUserId', guestUserId);
    form.append('guestName', guestName);
    form.append('sessionId', sessionId);
    form.append('chunkIndex', String(idx));
    form.append('durationMs', String(CHUNK_MS));
    await fetch('/api/recordings/chunk', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    }).catch(err => console.error('[recorder] chunk upload failed', err));
  }, [streamId, token]);

  const startRecording = useCallback((guestUserId: string, guestName: string, stream: MediaStream) => {
    if (entries.current.has(guestUserId)) return;

    const sessionId = crypto.randomUUID();
    let chunkIndex = 0;
    const mimeType = pickMimeType();

    const recorder = new MediaRecorder(stream, { mimeType });

    recorder.ondataavailable = (e) => {
      const idx = chunkIndex++;
      uploadChunk(e.data, guestUserId, guestName, sessionId, idx);
    };

    recorder.onerror = (e) => console.error('[recorder] error', e);

    recorder.start(CHUNK_MS);
    entries.current.set(guestUserId, { recorder, sessionId, chunkIndex: 0 });
    setRecordingIds(prev => new Set(prev).add(guestUserId));
  }, [uploadChunk]);

  const stopRecording = useCallback((guestUserId: string) => {
    const entry = entries.current.get(guestUserId);
    if (!entry) return;
    // requestData flushes the final partial chunk before stop
    if (entry.recorder.state === 'recording') entry.recorder.requestData();
    entry.recorder.stop();
    entries.current.delete(guestUserId);
    setRecordingIds(prev => { const s = new Set(prev); s.delete(guestUserId); return s; });
  }, []);

  const stopAll = useCallback(() => {
    entries.current.forEach((entry) => {
      if (entry.recorder.state === 'recording') {
        entry.recorder.requestData();
        entry.recorder.stop();
      }
    });
    entries.current.clear();
    setRecordingIds(new Set());
  }, []);

  const isRecording = useCallback((guestUserId: string) => recordingIds.has(guestUserId), [recordingIds]);

  return { startRecording, stopRecording, stopAll, isRecording, recordingIds };
}
