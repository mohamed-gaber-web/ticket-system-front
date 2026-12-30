import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, ChevronLeft, ChevronRight, Loader2, Send, Square } from 'lucide-react';
import { toast } from 'sonner';
import Swal from 'sweetalert2';
import { Button } from '@/components/ui/button';
import { getCampaign, getCampaigns, stopCampaign } from '@/api/leadCampaignApi';
import { useAppSelector } from '@/redux/hooks/hooks';
import { isReadOnly } from '@/lib/teleSalesRole';
import { apiErrorMessage } from '@/lib/salesAssistant';
import type { CampaignRecipientStatus, CampaignStatus, LeadCampaign, LeadCampaignDetail } from '@/types/leadCampaign.types';

const REFRESH_MS = 5000;

const CAMPAIGN_BADGE: Record<CampaignStatus, { label: string; cls: string }> = {
  sending: { label: 'Sending', cls: 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200' },
  completed: { label: 'Finished', cls: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200' },
  stopped: { label: 'Stopped', cls: 'bg-surface-container-high text-on-surface-variant' },
};

const RECIPIENT_BADGE: Record<CampaignRecipientStatus, { label: string; cls: string }> = {
  pending: { label: 'Waiting', cls: 'text-on-surface-variant' },
  sending: { label: 'Sending', cls: 'text-blue-700 dark:text-blue-300' },
  sent: { label: 'Sent', cls: 'text-green-700 dark:text-green-300' },
  failed: { label: 'Failed', cls: 'text-error' },
  skipped: { label: 'Left out', cls: 'text-on-surface-variant' },
  cancelled: { label: 'Cancelled', cls: 'text-on-surface-variant' },
};

const dateTime = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';

function Results({ campaign }: { campaign: LeadCampaignDetail }) {
  return (
    <div className="max-h-96 overflow-auto border-t border-outline-variant/20">
      <table className="w-full text-sm">
        <thead>
          <tr className="bg-surface-container/50 text-left text-xs uppercase tracking-wide text-on-surface-variant">
            {['Record', 'Email', 'Result', 'Details'].map((h) => <th key={h} className="px-4 py-2 font-semibold">{h}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-outline-variant/10">
          {campaign.recipients.map((r) => (
            <tr key={r._id}>
              <td className="px-4 py-2"><Link to={`/tele-sales/leads/${r.lead}`} className="text-on-surface hover:text-primary hover:underline">{r.name}</Link></td>
              <td className="px-4 py-2 text-on-surface-variant">{r.email || '—'}</td>
              <td className={`px-4 py-2 font-medium ${RECIPIENT_BADGE[r.status].cls}`}>{RECIPIENT_BADGE[r.status].label}</td>
              <td className="px-4 py-2 text-on-surface-variant">{r.reason || dateTime(r.sentAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Campaigns sent from the Data tab: progress, results per record, and Stop. */
export default function EmailCampaigns() {
  const { user } = useAppSelector((s) => s.auth);
  const readOnly = isReadOnly(user);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [campaigns, setCampaigns] = useState<LeadCampaign[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [detail, setDetail] = useState<LeadCampaignDetail | null>(null);

  const load = useCallback(async () => {
    try {
      const [list, one] = await Promise.all([getCampaigns(page), openId ? getCampaign(openId) : null]);
      setCampaigns(list.data);
      setPages(list.pages);
      setDetail(one?.data ?? null);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [page, openId]);

  useEffect(() => { if (!readOnly) load(); }, [load, readOnly]);

  // Follow the progress while something is being sent.
  const sending = campaigns?.some((c) => c.status === 'sending') ?? false;
  useEffect(() => {
    if (!sending) return;
    const timer = window.setInterval(load, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [sending, load]);

  const stop = async (c: LeadCampaign) => {
    const ok = await Swal.fire({
      title: 'Stop this campaign?',
      text: `${c.counts.pending.toLocaleString()} not sent yet will be cancelled. Emails already sent cannot be taken back.`,
      icon: 'warning', showCancelButton: true, confirmButtonText: 'Stop campaign', confirmButtonColor: '#ef4444', cancelButtonText: 'Keep sending',
    });
    if (!ok.isConfirmed) return;
    try {
      await stopCampaign(c._id);
      toast.success('Campaign stopped');
    } catch (error) {
      toast.error(apiErrorMessage(error, 'Could not stop the campaign'));
    }
    load();
  };

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-on-surface">Email Campaigns</h1>
        <p className="mt-1 text-sm text-on-surface-variant">
          To send one, tick records in <Link to="/tele-sales/data" className="text-primary hover:underline">Data</Link> and choose Send Email Campaign.
        </p>
      </div>

      {readOnly ? (
        <p className="rounded-2xl border border-outline-variant/20 bg-surface-container-lowest p-8 text-center text-on-surface-variant">Your role can view tele-sales but not send campaigns.</p>
      ) : failed && !campaigns ? (
        <div className="rounded-2xl border border-outline-variant/20 bg-surface-container-lowest p-8 text-center">
          <p className="mb-3 text-on-surface-variant">The campaigns could not be loaded.</p>
          <Button variant="outline" onClick={load}>Try again</Button>
        </div>
      ) : !campaigns ? (
        <div className="flex justify-center py-12"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>
      ) : campaigns.length === 0 ? (
        <div className="flex flex-col items-center rounded-2xl border border-outline-variant/20 bg-surface-container-lowest py-16 text-on-surface-variant">
          <Send className="mb-3 h-10 w-10 opacity-30" />
          <p className="font-medium">No campaigns yet</p>
        </div>
      ) : (
        <div className="space-y-3">
          {campaigns.map((c) => {
            const done = c.counts.sent + c.counts.failed;
            const total = done + c.counts.pending + c.counts.sending + c.counts.cancelled;
            const open = openId === c._id;
            return (
              <div key={c._id} className="overflow-hidden rounded-2xl border border-outline-variant/20 bg-surface-container-lowest shadow-sm">
                <div className="flex flex-wrap items-center gap-4 p-4">
                  <button type="button" onClick={() => setOpenId(open ? null : c._id)} aria-expanded={open} className="flex min-w-0 flex-1 items-start gap-3 text-left">
                    <ChevronDown className={`mt-0.5 h-5 w-5 shrink-0 text-on-surface-variant transition-transform ${open ? '' : '-rotate-90'}`} />
                    <span className="min-w-0">
                      <span dir="auto" className="block truncate font-semibold text-on-surface">{c.subject}</span>
                      <span className="block text-xs text-on-surface-variant">
                        {c.createdByName} · {dateTime(c.createdAt)}{c.templateName && ` · ${c.templateName}`}{c.stopReason && ` · ${c.stopReason}`}
                      </span>
                    </span>
                  </button>
                  <div className="text-sm tabular-nums text-on-surface-variant">
                    <span className="font-semibold text-on-surface">{c.counts.sent.toLocaleString()}</span> of {total.toLocaleString()} sent
                    {c.counts.failed > 0 && <span className="text-error"> · {c.counts.failed.toLocaleString()} failed</span>}
                    {c.counts.skipped > 0 && <> · {c.counts.skipped.toLocaleString()} left out</>}
                  </div>
                  <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${CAMPAIGN_BADGE[c.status].cls}`}>{CAMPAIGN_BADGE[c.status].label}</span>
                  {c.status === 'sending' && (
                    <Button size="sm" variant="outline" onClick={() => stop(c)} className="gap-2"><Square className="h-3.5 w-3.5" /> Stop</Button>
                  )}
                </div>
                {c.status === 'sending' && (
                  <div className="h-1 bg-surface-container-high"><div className="h-full bg-primary transition-all" style={{ width: `${total ? (done / total) * 100 : 0}%` }} /></div>
                )}
                {open && (detail?._id === c._id
                  ? <Results campaign={detail} />
                  : <div className="flex justify-center border-t border-outline-variant/20 py-6"><Loader2 className="h-5 w-5 animate-spin text-primary" /></div>)}
              </div>
            );
          })}
          {pages > 1 && (
            <div className="flex items-center justify-center gap-3 text-sm text-on-surface-variant">
              <Button size="sm" variant="outline" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft className="h-4 w-4" /></Button>
              Page {page} of {pages}
              <Button size="sm" variant="outline" aria-label="Next page" disabled={page >= pages} onClick={() => setPage(page + 1)}><ChevronRight className="h-4 w-4" /></Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
