import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, ArrowRight, GitBranch, RotateCcw, Save } from 'lucide-react';
import { useAppDispatch, useAppSelector } from '@/redux/hooks/hooks';
import { fetchTicketSettings, saveStatusFlow } from '@/redux/slices/ticketSettingsSlice';
import { useTicketSettings } from '@/redux/hooks/useTicketSettings';
import { Button } from '@/components/ui/button';
import {
  FIELD_HINTS,
  FIELD_LABELS,
  STATUS_FORM_FIELDS,
  STATUS_LABELS,
  TICKET_STATUSES,
  fullFlow,
  openFlow,
  type StatusFlowStep,
  type StatusFormFieldKey,
  type TicketStatusKey,
} from '@/lib/ticketStatusFlow';

type FieldMode = 'off' | 'optional' | 'required';
type Flow = Record<TicketStatusKey, StatusFlowStep>;

const MODES: { value: FieldMode; label: string }[] = [
  { value: 'off', label: 'Off' },
  { value: 'optional', label: 'Optional' },
  { value: 'required', label: 'Required' },
];

const STATUS_DOT: Record<TicketStatusKey, string> = {
  new: 'bg-blue-500',
  assigned: 'bg-indigo-500',
  in_progress: 'bg-amber-500',
  customer_pending: 'bg-purple-500',
  on_hold: 'bg-slate-500',
  resolved: 'bg-green-500',
  tested: 'bg-teal-500',
  delivered: 'bg-cyan-600',
  closed: 'bg-gray-600',
  reopened: 'bg-orange-500',
  not_related: 'bg-stone-500',
  cancelled: 'bg-rose-600',
};

const modeOf = (step: StatusFlowStep, key: StatusFormFieldKey): FieldMode => {
  const f = step.fields.find((x) => x.key === key);
  return !f ? 'off' : f.required ? 'required' : 'optional';
};

/**
 * Ticketing Setup › Status Flow (admins). For every status: which statuses a
 * ticket may move to next, and the form shown when a ticket moves into it.
 * Employees follow the order; admins may still pick any status.
 */
export default function StatusFlowPage() {
  const dispatch = useAppDispatch();
  const userId = useAppSelector((s) => s.auth.user?._id ?? null);
  const saving = useAppSelector((s) => s.ticketSettings.saving);
  const { statusFlow, ready, error } = useTicketSettings();

  const [flow, setFlow] = useState<Flow>(openFlow);
  const saved = useMemo(() => fullFlow(statusFlow), [statusFlow]);

  useEffect(() => {
    if (ready) setFlow(fullFlow(statusFlow));
  }, [ready, statusFlow]);

  const dirty = JSON.stringify(flow) !== JSON.stringify(saved);

  const toggleNext = (from: TicketStatusKey, to: TicketStatusKey) =>
    setFlow((f) => {
      const has = f[from].next.includes(to);
      const next = has ? f[from].next.filter((s) => s !== to) : TICKET_STATUSES.filter((s) => s === to || f[from].next.includes(s));
      return { ...f, [from]: { ...f[from], next } };
    });

  const setAllNext = (from: TicketStatusKey, all: boolean) =>
    setFlow((f) => ({ ...f, [from]: { ...f[from], next: all ? TICKET_STATUSES.filter((s) => s !== from) : [] } }));

  const setMode = (status: TicketStatusKey, key: StatusFormFieldKey, mode: FieldMode) =>
    setFlow((f) => {
      const others = f[status].fields.filter((x) => x.key !== key);
      const fields = mode === 'off' ? others : [...others, { key, required: mode === 'required' }];
      // Keep the form's field order stable
      fields.sort((a, b) => STATUS_FORM_FIELDS.indexOf(a.key) - STATUS_FORM_FIELDS.indexOf(b.key));
      return { ...f, [status]: { ...f[status], fields } };
    });

  const save = () => dispatch(saveStatusFlow(flow));

  if (!ready) {
    return <div className="p-8 text-on-surface-variant">Loading…</div>;
  }

  return (
    <div className="p-4 md:p-8 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="display-sm text-on-surface flex items-center gap-2">
            <GitBranch className="w-6 h-6" /> Status Flow
          </h1>
          <p className="text-on-surface-variant mt-1 max-w-3xl">
            For each status, choose which statuses a ticket can move to next and what the user must fill in when a ticket
            moves into it. Employees follow this order; admins can still pick any status to fix mistakes.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setFlow(openFlow())} disabled={saving}>
            <RotateCcw className="w-4 h-4 mr-2" /> Allow every move
          </Button>
          <Button variant="outline" onClick={() => setFlow(saved)} disabled={saving || !dirty}>
            Discard changes
          </Button>
          <Button onClick={save} disabled={saving || !dirty}>
            <Save className="w-4 h-4 mr-2" /> {saving ? 'Saving…' : 'Save'}
          </Button>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-xl bg-error/10 text-error px-4 py-3 text-sm">
          <AlertCircle className="w-4 h-4" /> {error}
          <button className="underline ml-auto" onClick={() => userId && dispatch(fetchTicketSettings({ userId, force: true }))}>Retry</button>
        </div>
      )}
      {!statusFlow && (
        <p className="rounded-xl bg-surface-container px-4 py-3 text-sm text-on-surface-variant">
          Not set up yet — today every status can move to every other status and no form is asked. Change the lists below and save.
        </p>
      )}

      <div className="space-y-3">
        {TICKET_STATUSES.map((status) => {
          const step = flow[status];
          const count = step.next.length;
          return (
            <section key={status} className="rounded-2xl bg-surface-container-lowest border border-outline-variant/30 p-4">
              <div className="flex flex-wrap items-center gap-3 mb-3">
                <span className={`w-2.5 h-2.5 rounded-full ${STATUS_DOT[status]}`} />
                <h2 className="text-base font-semibold text-on-surface">{STATUS_LABELS[status]}</h2>
                <span className="text-xs text-on-surface-variant">
                  {count === 0 ? 'Final — cannot move on' : `can move to ${count} status${count === 1 ? '' : 'es'}`}
                </span>
                <div className="ml-auto flex gap-3 text-xs">
                  <button type="button" className="text-primary hover:underline" onClick={() => setAllNext(status, true)}>All</button>
                  <button type="button" className="text-primary hover:underline" onClick={() => setAllNext(status, false)}>None</button>
                </div>
              </div>

              <div className="grid gap-4 lg:grid-cols-[1fr_minmax(320px,420px)]">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant mb-2 flex items-center gap-1">
                    {STATUS_LABELS[status]} <ArrowRight className="w-3 h-3" /> next status
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {TICKET_STATUSES.filter((s) => s !== status).map((to) => {
                      const on = step.next.includes(to);
                      return (
                        <button
                          key={to}
                          type="button"
                          aria-pressed={on}
                          onClick={() => toggleNext(status, to)}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors ${
                            on
                              ? 'border-primary bg-primary/10 text-primary'
                              : 'border-outline-variant text-on-surface-variant/70 hover:bg-surface-container'
                          }`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${on ? STATUS_DOT[to] : 'bg-outline-variant'}`} />
                          {STATUS_LABELS[to]}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant mb-2">
                    Form when moving to {STATUS_LABELS[status]}
                  </p>
                  <div className="space-y-1.5">
                    {STATUS_FORM_FIELDS.map((key) => {
                      const mode = modeOf(step, key);
                      return (
                        <div key={key} className="flex items-center gap-3">
                          <span className="text-sm text-on-surface w-28 shrink-0" title={FIELD_HINTS[key]}>{FIELD_LABELS[key]}</span>
                          <div className="inline-flex rounded-lg border border-outline-variant overflow-hidden" role="radiogroup" aria-label={`${FIELD_LABELS[key]} when moving to ${STATUS_LABELS[status]}`}>
                            {MODES.map((m) => (
                              <button
                                key={m.value}
                                type="button"
                                role="radio"
                                aria-checked={mode === m.value}
                                onClick={() => setMode(status, key, m.value)}
                                className={`px-2.5 py-1 text-xs font-medium transition-colors ${
                                  mode === m.value
                                    ? m.value === 'required'
                                      ? 'bg-primary text-white'
                                      : m.value === 'optional'
                                        ? 'bg-primary/10 text-primary'
                                        : 'bg-surface-container-high text-on-surface'
                                    : 'text-on-surface-variant hover:bg-surface-container'
                                }`}
                              >
                                {m.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </section>
          );
        })}
      </div>

      {dirty && (
        <div className="sticky bottom-4 flex justify-end">
          <Button onClick={save} disabled={saving} className="shadow-ambient">
            <Save className="w-4 h-4 mr-2" /> {saving ? 'Saving…' : 'Save status flow'}
          </Button>
        </div>
      )}
    </div>
  );
}
