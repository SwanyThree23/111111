import { useEffect, useState, useCallback, useRef, useMemo } from 'react';
import { CalendarPlus, ChevronLeft, ChevronRight } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '@/utils/api';
import StartingInChip from '@/components/StartingInChip';

export interface Room {
  id: string; title: string; scheduledAt: string; status: string;
  stageRequests?: { id: string; status: string; guestName: string; user: { avatar: string | null } | null }[];
}

const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export async function downloadScheduleIcs(): Promise<void> {
  const res = await api.get('/streams/schedule.ics', { responseType: 'blob' });
  const url = URL.createObjectURL(res.data);
  const a = document.createElement('a'); a.href = url; a.download = 'seewhy-schedule.ics'; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function useSchedule() {
  const [rooms, setRooms] = useState<Room[]>([]);
  const load = useCallback(async () => {
    try { setRooms((await api.get('/streams/schedule')).data.rooms || []); } catch { /* silent */ }
  }, []);
  useEffect(() => { load(); }, [load]);
  return { rooms, setRooms, reload: load };
}

// Studio schedule: upcoming rows with a starting-in chip, month view with hover preview,
// drag a room's dot to another day to reschedule, and a month/year jump.
export default function SchedulePanel() {
  const { rooms, setRooms, reload } = useSchedule();
  const today = new Date();
  const [cursor, setCursor] = useState(new Date(today.getFullYear(), today.getMonth(), 1));
  const [hoverDay, setHoverDay] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [dragging, setDragging] = useState<{ id: string } | null>(null);
  const [overDay, setOverDay] = useState<string | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  const byDay = useMemo(() => {
    const m = new Map<string, Room[]>();
    for (const r of rooms) { const k = dayKey(new Date(r.scheduledAt)); m.set(k, [...(m.get(k) ?? []), r]); }
    return m;
  }, [rooms]);

  const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
  const lead = first.getDay();
  const dim = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate();
  const cells: (Date | null)[] = [...Array(lead).fill(null), ...Array.from({ length: dim }, (_, i) => new Date(cursor.getFullYear(), cursor.getMonth(), i + 1))];
  while (cells.length % 7) cells.push(null);

  const shift = (n: number) => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + n, 1));
  const years = Array.from({ length: 6 }, (_, i) => today.getFullYear() + i - 1);

  const reschedule = async (id: string, target: Date) => {
    const room = rooms.find((r) => r.id === id); if (!room) return;
    const old = new Date(room.scheduledAt);
    const next = new Date(target.getFullYear(), target.getMonth(), target.getDate(), old.getHours(), old.getMinutes());
    if (next.getTime() < Date.now()) { toast.error('Pick a day in the future'); return; }
    if (dayKey(next) === dayKey(old)) return;
    const prev = rooms;
    setRooms(rooms.map((r) => (r.id === id ? { ...r, scheduledAt: next.toISOString() } : r)));
    try { await api.patch(`/streams/${id}`, { scheduledAt: next.toISOString() }); toast.success(`Moved to ${next.toLocaleDateString([], { month: 'short', day: 'numeric' })}`); }
    catch (e: any) { setRooms(prev); toast.error(e?.response?.data?.error || 'Could not reschedule'); reload(); }
  };

  // Pointer-based drag works for mouse and touch.
  const startDrag = (e: React.PointerEvent, id: string) => {
    e.preventDefault(); e.stopPropagation();
    setDragging({ id });
    const find = (x: number, y: number) => (document.elementFromPoint(x, y) as HTMLElement | null)?.closest<HTMLElement>('[data-day]')?.dataset.day ?? null;
    const move = (ev: PointerEvent) => setOverDay(find(ev.clientX, ev.clientY));
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
      const k = find(ev.clientX, ev.clientY);
      setDragging(null); setOverDay(null);
      if (k) { const [y, m, d] = k.split('-').map(Number); reschedule(id, new Date(y, m, d)); }
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };

  const upcoming = rooms.filter((r) => new Date(r.scheduledAt).getTime() > Date.now() - 3_600_000).slice(0, 12);
  const shownDay = selected ?? hoverDay;
  const shownRooms = shownDay ? byDay.get(shownDay) ?? [] : [];

  return (
    <div className="card space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-mono text-sm text-white/60 uppercase tracking-widest">Schedule</h3>
        <button onClick={() => downloadScheduleIcs().catch(() => toast.error('Could not export'))}
          className="flex items-center gap-1 px-2 min-h-[32px] rounded-lg text-[10px] font-mono bg-white/5 border border-white/10 text-white/60">
          <CalendarPlus className="w-3.5 h-3.5" /> Copy schedule (.ics)
        </button>
      </div>

      {/* Month / year jump */}
      <div className="flex items-center gap-1">
        <button onClick={() => shift(-1)} aria-label="Previous month" className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg bg-white/5"><ChevronLeft className="w-4 h-4" /></button>
        <select aria-label="Month" value={cursor.getMonth()} onChange={(e) => setCursor(new Date(cursor.getFullYear(), Number(e.target.value), 1))}
          className="flex-1 min-w-0 bg-white/5 text-white text-xs font-mono rounded-lg px-2 min-h-[36px] border border-white/10">
          {MONTHS.map((m, i) => <option key={m} value={i} className="bg-obsidian">{m}</option>)}
        </select>
        <select aria-label="Year" value={cursor.getFullYear()} onChange={(e) => setCursor(new Date(Number(e.target.value), cursor.getMonth(), 1))}
          className="bg-white/5 text-white text-xs font-mono rounded-lg px-2 min-h-[36px] border border-white/10">
          {years.map((y) => <option key={y} value={y} className="bg-obsidian">{y}</option>)}
        </select>
        <button onClick={() => shift(1)} aria-label="Next month" className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg bg-white/5"><ChevronRight className="w-4 h-4" /></button>
      </div>

      <div ref={gridRef} className="grid grid-cols-7 gap-0.5 text-center select-none" role="grid">
        {['S','M','T','W','T','F','S'].map((d, i) => <div key={i} className="text-[9px] font-mono text-white/30 py-1">{d}</div>)}
        {cells.map((d, i) => {
          if (!d) return <div key={i} />;
          const k = dayKey(d); const list = byDay.get(k) ?? []; const isToday = k === dayKey(today);
          return (
            <div key={i} data-day={k} role="gridcell" tabIndex={0}
              onMouseEnter={() => setHoverDay(k)} onMouseLeave={() => setHoverDay((h) => (h === k ? null : h))}
              onFocus={() => setHoverDay(k)} onClick={() => setSelected((s) => (s === k ? null : k))}
              className={`relative aspect-square rounded-md flex flex-col items-center justify-center text-[11px] font-mono cursor-pointer transition
                ${overDay === k ? 'bg-gold/25 ring-1 ring-gold' : 'hover:bg-white/10'} ${isToday ? 'text-gold border border-gold/40' : 'text-white/60'} ${selected === k ? 'bg-white/10' : ''}`}>
              {d.getDate()}
              <div className="flex gap-0.5 mt-0.5 h-1.5">
                {list.slice(0, 3).map((r) => (
                  <span key={r.id} onPointerDown={(e) => startDrag(e, r.id)} title="Drag to another day to reschedule"
                    className={`block w-1.5 h-1.5 rounded-full bg-gold cursor-grab ${dragging?.id === r.id ? 'opacity-40' : ''}`} style={{ touchAction: 'none' }} />
                ))}
              </div>
            </div>
          );
        })}
      </div>

      {/* Hover / tap preview */}
      <div className="min-h-[44px] rounded-xl bg-white/5 border border-white/10 px-3 py-2" aria-live="polite">
        {shownDay && shownRooms.length > 0 ? (
          <ul className="space-y-0.5">{shownRooms.map((r) => (
            <li key={r.id} className="flex justify-between gap-2 text-xs"><span className="text-white/80 truncate">{r.title}</span><span className="font-mono text-gold flex-shrink-0">{fmtTime(r.scheduledAt)}</span></li>
          ))}</ul>
        ) : <p className="text-[11px] font-mono text-white/30">{shownDay ? 'No rooms this day. Drag a dot here to move a room.' : 'Hover or tap a day to preview its rooms.'}</p>}
      </div>

      <ul className="space-y-1.5">
        {upcoming.length === 0 && <li className="text-[11px] font-mono text-white/25">No upcoming rooms. Set a time when you create a room.</li>}
        {upcoming.map((r) => (
          <li key={r.id} className="flex items-center gap-2 rounded-xl bg-white/5 border border-white/10 px-3 py-2">
            <div className="min-w-0 flex-1">
              <p className="text-sm text-white/90 truncate">{r.title}</p>
              <p className="text-[10px] font-mono text-white/35">{new Date(r.scheduledAt).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</p>
            </div>
            <StartingInChip at={r.scheduledAt} />
          </li>
        ))}
      </ul>
    </div>
  );
}
