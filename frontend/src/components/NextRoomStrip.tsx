import { CalendarPlus } from 'lucide-react';
import toast from 'react-hot-toast';
import { useSchedule, downloadScheduleIcs } from '@/components/SchedulePanel';
import StartingInChip from '@/components/StartingInChip';

// Go Live: the host's next scheduled room, who is expected, and a one-tap calendar export.
export default function NextRoomStrip() {
  const { rooms } = useSchedule();
  const next = rooms.find((r) => r.status === 'IDLE' && new Date(r.scheduledAt).getTime() > Date.now() - 3_600_000);
  if (!next) return null;
  const guests = next.stageRequests ?? [];
  return (
    <div className="card flex flex-wrap items-center gap-x-3 gap-y-2 py-3" aria-label="Next room">
      <div className="min-w-0 flex-1 basis-40">
        <p className="text-[10px] font-mono text-gold uppercase tracking-widest">Next room</p>
        <p className="text-sm text-white truncate">{next.title}</p>
      </div>
      <StartingInChip at={next.scheduledAt} />
      <div className="flex items-center" aria-label={`${guests.length} expected guests`}>
        {guests.length === 0 ? <span className="text-[10px] font-mono text-white/30">No guests yet</span> : (
          <>
            {guests.slice(0, 5).map((g, i) => (
              <span key={g.id} title={`${g.guestName} (${g.status})`} style={{ marginLeft: i ? -8 : 0 }}
                className={`w-7 h-7 rounded-full border-2 overflow-hidden bg-obsidian-100 flex items-center justify-center text-[10px] text-white/70 ${g.status === 'approved' ? 'border-green-500/70' : 'border-white/20'}`}>
                {g.user?.avatar ? <img src={g.user.avatar} alt="" className="w-full h-full object-cover" /> : g.guestName[0]?.toUpperCase()}
              </span>
            ))}
            {guests.length > 5 && <span className="ml-1.5 text-[10px] font-mono text-white/40">+{guests.length - 5}</span>}
          </>
        )}
      </div>
      <button onClick={() => downloadScheduleIcs().then(() => toast.success('Schedule downloaded')).catch(() => toast.error('Could not export'))}
        className="flex items-center gap-1 px-2.5 min-h-[36px] rounded-lg text-[11px] font-mono bg-white/5 border border-white/10 text-white/60">
        <CalendarPlus className="w-3.5 h-3.5" /> Copy schedule
      </button>
    </div>
  );
}
