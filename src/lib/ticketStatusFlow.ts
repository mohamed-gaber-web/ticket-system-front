/**
 * Ticket Status Flow — mirrors the backend's `src/utils/ticketStatusFlow.js`
 * (change both). Set up in Ticketing Setup › Status Flow:
 *   - `next`: which statuses a ticket may move to from each status (admins may skip the order),
 *   - `fields`: the form shown when a ticket moves INTO a status.
 * `null` = never configured = every move allowed, no form.
 */

export const TICKET_STATUSES = [
  'new',
  'assigned',
  'in_progress',
  'customer_pending',
  'on_hold',
  'resolved',
  'tested',
  'delivered',
  'closed',
  'reopened',
  'not_related',
  'cancelled',
] as const;

export type TicketStatusKey = (typeof TICKET_STATUSES)[number];

export const STATUS_LABELS: Record<TicketStatusKey, string> = {
  new: 'New',
  assigned: 'Assigned',
  in_progress: 'In Progress',
  customer_pending: 'Customer Pending',
  on_hold: 'On Hold',
  resolved: 'Resolved',
  tested: 'Tested',
  delivered: 'Delivered',
  closed: 'Closed',
  reopened: 'Reopened',
  not_related: 'Not Related',
  cancelled: 'Cancelled',
};

export const STATUS_FORM_FIELDS = ['comment', 'reason', 'hours', 'attachment'] as const;
export type StatusFormFieldKey = (typeof STATUS_FORM_FIELDS)[number];

export const FIELD_LABELS: Record<StatusFormFieldKey, string> = {
  comment: 'Comment',
  reason: 'Reason',
  hours: 'Hours spent',
  attachment: 'Attachment',
};

export const FIELD_HINTS: Record<StatusFormFieldKey, string> = {
  comment: 'Saved as an internal comment on the ticket',
  reason: 'Why the status changes — kept in the status history',
  hours: "Added to the ticket's duration (like Log time)",
  attachment: 'Files added to the ticket',
};

export interface StatusFormField {
  key: StatusFormFieldKey;
  required: boolean;
}

export interface StatusFlowStep {
  next: TicketStatusKey[];
  fields: StatusFormField[];
}

export type StatusFlow = Partial<Record<TicketStatusKey, StatusFlowStep>>;

/** What the status form sends with `PATCH /tickets/:id/status`. */
export interface StatusFormValues {
  comment?: string;
  reason?: string;
  hours?: number;
  attachments?: { fileName: string; filePath: string; fileSize: number; fileType: string }[];
}

export const statusLabel = (s: string) => STATUS_LABELS[s as TicketStatusKey] ?? s.replace(/_/g, ' ');

/** Statuses a ticket in `from` may move to. */
export const allowedNext = (flow: StatusFlow | null | undefined, from: string, admin = false): TicketStatusKey[] => {
  const all = TICKET_STATUSES.filter((s) => s !== from);
  if (admin || !flow || !flow[from as TicketStatusKey]) return all;
  return flow[from as TicketStatusKey]?.next ?? all;
};

/** The form fields shown when moving into `to`. */
export const formFieldsFor = (flow: StatusFlow | null | undefined, to: string): StatusFormField[] =>
  flow?.[to as TicketStatusKey]?.fields ?? [];

export const hasRequiredForm = (flow: StatusFlow | null | undefined, to: string) =>
  formFieldsFor(flow, to).some((f) => f.required);

/** A full flow where every move is allowed and nothing is asked — the starting point of the setup screen. */
export const openFlow = (): Record<TicketStatusKey, StatusFlowStep> => {
  const flow = {} as Record<TicketStatusKey, StatusFlowStep>;
  for (const s of TICKET_STATUSES) flow[s] = { next: TICKET_STATUSES.filter((n) => n !== s), fields: [] };
  return flow;
};

/** A saved flow completed with defaults for any status it doesn't mention. */
export const fullFlow = (flow: StatusFlow | null | undefined): Record<TicketStatusKey, StatusFlowStep> => {
  const base = openFlow();
  if (!flow) return base;
  for (const s of TICKET_STATUSES) {
    const step = flow[s];
    if (step) base[s] = { next: [...(step.next ?? [])], fields: (step.fields ?? []).map((f) => ({ ...f })) };
  }
  return base;
};
