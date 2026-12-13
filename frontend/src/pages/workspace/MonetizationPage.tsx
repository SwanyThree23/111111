import { useState, useEffect } from 'react';
import {
  DollarSign, TrendingUp, Users, ExternalLink, CheckCircle, AlertCircle,
  Zap, ArrowUpRight, Gift, BarChart2, Clock, ChevronRight, Shield,
} from 'lucide-react';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { RoleGate } from '@/components/RoleGate';
import api from '@/utils/api';
import { useAuth } from '@/utils/auth';

interface RevenueData {
  allTime:  { total: number; count: number };
  last30d:  { total: number; count: number };
  topSupporters: { rank: number; username: string; userId: string | null; total: number }[];
  recentTips: {
    id: string; username: string; amount: number; message?: string; createdAt: string;
    stream?: { id: string; title: string } | null;
    fromUser?: { id: string; username: string; avatar?: string } | null;
  }[];
  byStream: { streamId: string | null; title: string; total: number; count: number }[];
}

interface StripeStatus {
  id: string;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
  detailsSubmitted: boolean;
}

const FEE_PERCENT = 10;

function usd(cents: number) {
  return `$${(cents / 100).toFixed(2)}`;
}

function creatorAmount(cents: number) {
  return cents * (1 - FEE_PERCENT / 100);
}

export default function MonetizationPage() {
  const { workspace } = useWorkspace();
  const { user } = useAuth();
  const [revenue, setRevenue] = useState<RevenueData | null>(null);
  const [stripeStatus, setStripeStatus] = useState<StripeStatus | null>(null);
  const [onboarding, setOnboarding] = useState(false);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'overview' | 'tips' | 'streams' | 'payouts'>('overview');

  useEffect(() => {
    if (!workspace) return;
    Promise.all([
      api.get(`/payments/workspace/${workspace.slug}/revenue`),
      user?.stripeAccountId
        ? api.get(`/payments/connect/status/${user.stripeAccountId}`)
        : Promise.resolve(null),
    ]).then(([revRes, stripeRes]) => {
      setRevenue(revRes.data);
      if (stripeRes) setStripeStatus(stripeRes.data.status ?? stripeRes.data);
    }).catch(() => {}).finally(() => setLoading(false));
  }, [workspace, user?.stripeAccountId]);

  const handleConnectStripe = async () => {
    setOnboarding(true);
    try {
      const { data } = await api.post('/payments/connect/onboard');
      window.open(data.onboardingUrl, '_blank');
    } catch {
      alert('Failed to start Stripe onboarding. Check your Stripe configuration.');
    } finally {
      setOnboarding(false);
    }
  };

  if (!workspace) return null;

  const TABS = [
    { id: 'overview', label: 'Overview', icon: TrendingUp },
    { id: 'tips',     label: 'Tip History', icon: Gift },
    { id: 'streams',  label: 'By Stream', icon: BarChart2 },
    { id: 'payouts',  label: 'Payouts', icon: DollarSign },
  ] as const;

  return (
    <RoleGate
      action="workspace.billing"
      fallback={
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <Shield className="w-12 h-12 text-white/20 mb-4" />
          <p className="text-white/40 text-lg font-semibold">Access Restricted</p>
          <p className="text-white/25 text-sm mt-1">Monetization is only visible to workspace owners.</p>
        </div>
      }
    >
      <div>
        {/* Page header */}
        <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
          <div>
            <h1 className="text-2xl font-bold text-white flex items-center gap-2">
              <DollarSign className="w-6 h-6 text-gold" /> Monetization
            </h1>
            <p className="text-white/40 text-sm mt-1">Revenue, tips, and payout management for {workspace.name}</p>
          </div>
        </div>

        {/* Stripe Connect banner */}
        <StripeConnectBanner
          stripeStatus={stripeStatus}
          onboarding={onboarding}
          onConnect={handleConnectStripe}
        />

        {/* KPI row */}
        {!loading && revenue && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
            <KpiCard
              label="All-time Revenue"
              value={usd(revenue.allTime.total)}
              sub={`${revenue.allTime.count} tips`}
              icon={<DollarSign className="w-5 h-5 text-gold" />}
              accent
            />
            <KpiCard
              label="Last 30 days"
              value={usd(revenue.last30d.total)}
              sub={`${revenue.last30d.count} tips`}
              icon={<TrendingUp className="w-5 h-5 text-green-400" />}
            />
            <KpiCard
              label="You Receive"
              value={usd(creatorAmount(revenue.allTime.total))}
              sub={`After ${FEE_PERCENT}% platform fee`}
              icon={<ArrowUpRight className="w-5 h-5 text-blue-400" />}
            />
            <KpiCard
              label="Top Supporters"
              value={String(revenue.topSupporters.length)}
              sub="unique tippers"
              icon={<Users className="w-5 h-5 text-purple-400" />}
            />
          </div>
        )}

        {loading && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6 animate-pulse">
            {[...Array(4)].map((_, i) => <div key={i} className="h-24 rounded-2xl bg-white/5" />)}
          </div>
        )}

        {/* Tabs */}
        <div className="flex gap-1 p-1 rounded-xl bg-white/5 border border-white/10 mb-6 w-fit">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium transition ${
                tab === id
                  ? 'bg-white/10 text-white'
                  : 'text-white/40 hover:text-white/60'
              }`}
            >
              <Icon className="w-4 h-4" />
              {label}
            </button>
          ))}
        </div>

        {/* Tab: Overview */}
        {tab === 'overview' && revenue && (
          <div className="grid grid-cols-12 gap-6">
            {/* Top Supporters */}
            <div className="col-span-12 lg:col-span-5">
              <SectionCard title="Top Supporters" icon={<Users className="w-4 h-4 text-gold" />}>
                {revenue.topSupporters.length === 0 && (
                  <p className="px-5 py-6 text-sm text-white/30 text-center">No tips yet</p>
                )}
                {revenue.topSupporters.map((s) => (
                  <div key={s.username} className="flex items-center gap-3 px-5 py-3 border-b border-white/5 last:border-0">
                    <span className="text-xs font-mono text-white/30 w-5 text-right">{s.rank}</span>
                    <div className="w-7 h-7 rounded-full bg-gradient-to-br from-burgundy to-gold/60 flex items-center justify-center text-white text-xs font-bold flex-shrink-0">
                      {s.username[0].toUpperCase()}
                    </div>
                    <span className="flex-1 text-sm text-white/80 truncate">{s.username}</span>
                    <span className="text-sm font-semibold text-gold">{usd(s.total)}</span>
                  </div>
                ))}
              </SectionCard>
            </div>

            {/* Recent Tips */}
            <div className="col-span-12 lg:col-span-7">
              <SectionCard title="Recent Tips" icon={<Gift className="w-4 h-4 text-pink-400" />}>
                {revenue.recentTips.length === 0 && (
                  <p className="px-5 py-6 text-sm text-white/30 text-center">No tips yet</p>
                )}
                {revenue.recentTips.slice(0, 8).map((t) => (
                  <TipRow key={t.id} tip={t} />
                ))}
                {revenue.recentTips.length > 8 && (
                  <button
                    onClick={() => setTab('tips')}
                    className="w-full px-5 py-3 text-xs text-white/30 hover:text-white/60 flex items-center justify-center gap-1 transition"
                  >
                    View all {revenue.recentTips.length} tips <ChevronRight className="w-3 h-3" />
                  </button>
                )}
              </SectionCard>
            </div>
          </div>
        )}

        {/* Tab: Tip History */}
        {tab === 'tips' && revenue && (
          <SectionCard title="All Tips" icon={<Gift className="w-4 h-4 text-pink-400" />}>
            {revenue.recentTips.length === 0 && (
              <p className="px-5 py-10 text-sm text-white/30 text-center">No tips received yet</p>
            )}
            {revenue.recentTips.map((t) => <TipRow key={t.id} tip={t} showStream />)}
          </SectionCard>
        )}

        {/* Tab: By Stream */}
        {tab === 'streams' && revenue && (
          <SectionCard title="Revenue by Stream" icon={<BarChart2 className="w-4 h-4 text-blue-400" />}>
            {revenue.byStream.length === 0 && (
              <p className="px-5 py-10 text-sm text-white/30 text-center">No stream revenue yet</p>
            )}
            {revenue.byStream.map((s, i) => (
              <div key={s.streamId ?? i} className="flex items-center gap-4 px-5 py-3.5 border-b border-white/5 last:border-0">
                <span className="text-xs font-mono text-white/30 w-5">{i + 1}</span>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-white truncate">{s.title}</p>
                  <p className="text-xs text-white/30 font-mono">{s.count} tips</p>
                </div>
                {/* Revenue bar */}
                <div className="hidden sm:block w-32 h-1.5 rounded-full bg-white/5 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-burgundy to-gold/60"
                    style={{ width: `${Math.min(100, (s.total / (revenue.byStream[0]?.total || 1)) * 100)}%` }}
                  />
                </div>
                <span className="text-sm font-semibold text-gold w-20 text-right">{usd(s.total)}</span>
              </div>
            ))}
          </SectionCard>
        )}

        {/* Tab: Payouts */}
        {tab === 'payouts' && (
          <div className="max-w-2xl space-y-4">
            {/* Stripe status card */}
            <div className="rounded-2xl border border-white/10 p-5" style={{ background: 'rgba(255,255,255,0.02)' }}>
              <h3 className="text-sm font-semibold text-white mb-4 flex items-center gap-2">
                <Zap className="w-4 h-4 text-gold" /> Stripe Connect
              </h3>
              {stripeStatus ? (
                <div className="space-y-3">
                  <StatusRow label="Charges enabled"  ok={stripeStatus.chargesEnabled} />
                  <StatusRow label="Payouts enabled"  ok={stripeStatus.payoutsEnabled} />
                  <StatusRow label="Details submitted" ok={stripeStatus.detailsSubmitted} />
                  <div className="pt-2">
                    <button
                      onClick={handleConnectStripe}
                      disabled={onboarding}
                      className="flex items-center gap-2 px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10
                                 border border-white/10 text-sm text-white/70 hover:text-white transition"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      {onboarding ? 'Opening Stripe…' : 'Open Stripe Dashboard'}
                    </button>
                  </div>
                </div>
              ) : (
                <div>
                  <p className="text-sm text-white/50 mb-4">
                    Connect your Stripe account to receive payouts directly. The platform retains a {FEE_PERCENT}% fee on all tips.
                  </p>
                  <button
                    onClick={handleConnectStripe}
                    disabled={onboarding}
                    className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-burgundy hover:bg-burgundy-dark
                               text-white font-semibold text-sm transition disabled:opacity-50"
                  >
                    <ExternalLink className="w-4 h-4" />
                    {onboarding ? 'Opening Stripe…' : 'Connect Stripe Account'}
                  </button>
                </div>
              )}
            </div>

            {/* Fee breakdown */}
            <div className="rounded-2xl border border-white/10 p-5" style={{ background: 'rgba(255,255,255,0.02)' }}>
              <h3 className="text-sm font-semibold text-white mb-4">Platform Fee Breakdown</h3>
              <div className="space-y-2 text-sm">
                <div className="flex justify-between text-white/60">
                  <span>Viewer tips</span><span>100%</span>
                </div>
                <div className="flex justify-between text-red-400/80">
                  <span>Platform fee ({FEE_PERCENT}%)</span><span>−{FEE_PERCENT}%</span>
                </div>
                <div className="border-t border-white/10 pt-2 flex justify-between text-gold font-semibold">
                  <span>You receive</span><span>{100 - FEE_PERCENT}%</span>
                </div>
              </div>
              {revenue && revenue.allTime.total > 0 && (
                <div className="mt-4 pt-4 border-t border-white/10 space-y-1 text-sm">
                  <div className="flex justify-between text-white/60">
                    <span>Gross tips</span><span>{usd(revenue.allTime.total)}</span>
                  </div>
                  <div className="flex justify-between text-red-400/70">
                    <span>Platform fee</span><span>−{usd(revenue.allTime.total * FEE_PERCENT / 100)}</span>
                  </div>
                  <div className="flex justify-between text-gold font-semibold">
                    <span>Your payout</span><span>{usd(creatorAmount(revenue.allTime.total))}</span>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </RoleGate>
  );
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function StripeConnectBanner({ stripeStatus, onboarding, onConnect }: {
  stripeStatus: StripeStatus | null;
  onboarding: boolean;
  onConnect: () => void;
}) {
  if (stripeStatus?.chargesEnabled && stripeStatus?.payoutsEnabled) {
    return (
      <div className="flex items-center gap-3 px-4 py-3 rounded-2xl bg-green-900/20 border border-green-500/20 mb-6 text-sm">
        <CheckCircle className="w-4 h-4 text-green-400 flex-shrink-0" />
        <span className="text-green-300">Stripe Connect active — payouts are enabled</span>
      </div>
    );
  }
  if (!stripeStatus) {
    return (
      <div className="flex flex-wrap items-center gap-3 px-4 py-3 rounded-2xl bg-yellow-900/20 border border-yellow-500/20 mb-6">
        <AlertCircle className="w-4 h-4 text-yellow-400 flex-shrink-0" />
        <span className="text-sm text-yellow-300 flex-1">Stripe Connect not set up — connect to receive tip payouts</span>
        <button
          onClick={onConnect}
          disabled={onboarding}
          className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-yellow-500/20 hover:bg-yellow-500/30
                     border border-yellow-500/30 text-yellow-300 text-xs font-semibold transition disabled:opacity-50"
        >
          <ExternalLink className="w-3 h-3" />
          {onboarding ? 'Opening…' : 'Set up Stripe'}
        </button>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-3 px-4 py-3 rounded-2xl bg-orange-900/20 border border-orange-500/20 mb-6">
      <AlertCircle className="w-4 h-4 text-orange-400 flex-shrink-0" />
      <span className="text-sm text-orange-300 flex-1">Stripe setup incomplete — finish onboarding to enable payouts</span>
      <button
        onClick={onConnect}
        disabled={onboarding}
        className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-orange-500/20 hover:bg-orange-500/30
                   border border-orange-500/30 text-orange-300 text-xs font-semibold transition"
      >
        <ExternalLink className="w-3 h-3" />
        Continue setup
      </button>
    </div>
  );
}

function KpiCard({ label, value, sub, icon, accent = false }: {
  label: string; value: string; sub: string; icon: React.ReactNode; accent?: boolean;
}) {
  return (
    <div
      className={`rounded-2xl border p-4 ${accent ? 'border-gold/20 bg-gold/5' : 'border-white/10'}`}
      style={accent ? {} : { background: 'rgba(255,255,255,0.02)' }}
    >
      <div className="flex items-center gap-2 mb-2">
        {icon}
        <span className="text-[10px] font-mono text-white/40 uppercase tracking-wider">{label}</span>
      </div>
      <p className="text-2xl font-bold text-white">{value}</p>
      <p className="text-xs text-white/30 mt-1">{sub}</p>
    </div>
  );
}

function SectionCard({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-white/10 overflow-hidden" style={{ background: 'rgba(255,255,255,0.02)' }}>
      <div className="flex items-center gap-2 px-5 py-3 border-b border-white/10">
        {icon}
        <span className="text-sm font-semibold text-white">{title}</span>
      </div>
      {children}
    </div>
  );
}

function TipRow({ tip, showStream = false }: {
  tip: {
    id: string; username: string; amount: number; message?: string; createdAt: string;
    stream?: { id: string; title: string } | null;
  };
  showStream?: boolean;
}) {
  return (
    <div className="flex items-start gap-3 px-5 py-3 border-b border-white/5 last:border-0">
      <div className="w-7 h-7 rounded-full bg-gradient-to-br from-burgundy to-gold/60 flex items-center justify-center text-white text-xs font-bold flex-shrink-0 mt-0.5">
        {tip.username[0].toUpperCase()}
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm text-white/80">
          <span className="font-semibold text-white">{tip.username}</span>
          {tip.message && <span className="text-white/50"> — "{tip.message}"</span>}
        </p>
        <div className="flex items-center gap-2 mt-0.5 text-[10px] font-mono text-white/30">
          <Clock className="w-2.5 h-2.5" />
          {new Date(tip.createdAt).toLocaleString()}
          {showStream && tip.stream && (
            <><span>·</span><span className="truncate max-w-[120px]">{tip.stream.title}</span></>
          )}
        </div>
      </div>
      <span className="text-sm font-semibold text-gold flex-shrink-0">{usd(tip.amount)}</span>
    </div>
  );
}

function StatusRow({ label, ok }: { label: string; ok: boolean }) {
  return (
    <div className="flex items-center justify-between text-sm">
      <span className="text-white/60">{label}</span>
      {ok
        ? <span className="flex items-center gap-1 text-green-400"><CheckCircle className="w-3.5 h-3.5" /> Active</span>
        : <span className="flex items-center gap-1 text-yellow-400"><AlertCircle className="w-3.5 h-3.5" /> Pending</span>
      }
    </div>
  );
}
