import { useState } from 'react';
import { Share2, X, Copy, Facebook, Twitter, Send, MessageCircle } from 'lucide-react';
import toast from 'react-hot-toast';

interface Props { url: string; title: string; label?: string }

export default function ShareSheet({ url, title, label = 'Share' }: Props) {
  const [open, setOpen] = useState(false);
  const u = encodeURIComponent(url);
  const t = encodeURIComponent(title);

  const copy = () => { navigator.clipboard.writeText(url); toast.success('Link copied — paste it into Instagram, TikTok or Snapchat'); };

  const onClick = async () => {
    if (navigator.share) {
      try { await navigator.share({ title, url }); return; } catch { /* cancelled; fall through to sheet */ }
    }
    setOpen(true);
  };

  const targets = [
    { name: 'Facebook',  Icon: Facebook,      href: `https://www.facebook.com/sharer/sharer.php?u=${u}` },
    { name: 'X',         Icon: Twitter,       href: `https://twitter.com/intent/tweet?url=${u}&text=${t}` },
    { name: 'WhatsApp',  Icon: MessageCircle, href: `https://wa.me/?text=${t}%20${u}` },
    { name: 'Telegram',  Icon: Send,          href: `https://t.me/share/url?url=${u}&text=${t}` },
    { name: 'Snapchat',  Icon: Share2,        href: `https://www.snapchat.com/scan?attachmentUrl=${u}` },
  ];

  return (
    <>
      <button onClick={onClick} className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-mono transition"
              style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.10)', color: 'rgba(255,255,255,0.60)' }}>
        <Share2 className="w-3.5 h-3.5" /> {label}
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.85)', backdropFilter: 'blur(6px)' }}
             onClick={() => setOpen(false)}>
          <div className="w-full max-w-sm rounded-2xl" style={{ background: '#12121C', border: '1px solid rgba(255,255,255,0.11)' }} onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between p-4" style={{ borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
              <h3 className="font-display text-lg tracking-wider text-white">SHARE</h3>
              <button onClick={() => setOpen(false)} className="p-1.5 hover:bg-white/10 rounded-lg"><X className="w-4 h-4 text-white/50" /></button>
            </div>
            <div className="p-4 space-y-3">
              <div className="grid grid-cols-3 gap-2">
                {targets.map(({ name, Icon, href }) => (
                  <a key={name} href={href} target="_blank" rel="noopener noreferrer"
                     className="flex flex-col items-center gap-1.5 py-3 rounded-xl text-white/60 hover:text-white transition"
                     style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)' }}>
                    <Icon className="w-5 h-5" /><span className="text-[10px] font-mono">{name}</span>
                  </a>
                ))}
                <button onClick={copy} className="flex flex-col items-center gap-1.5 py-3 rounded-xl text-white/60 hover:text-white transition"
                        style={{ background: 'rgba(201,175,55,0.08)', border: '1px solid rgba(201,175,55,0.2)' }}>
                  <Copy className="w-5 h-5" /><span className="text-[10px] font-mono">Copy link</span>
                </button>
              </div>
              <p className="text-[10px] font-mono text-white/30 leading-relaxed">
                Instagram and TikTok don't accept web share links. Copy the link and paste it into a story, bio or DM. Anyone can watch without installing SeeWhy.
              </p>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
