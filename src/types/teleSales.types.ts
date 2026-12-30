// ── TeleSales Team ───────────────────────────────────────────────────────────

/**
 * The tenant boundary of the tele-sales module: Egypt, UAE and KSA each own their
 * own leads, agents and pipeline and cannot see each other's data. Every lead and
 * agent belongs to exactly one, and the backend scopes every query by it.
 */
export interface TeleSalesTeam {
  _id: string;
  name: string;
  /** Short uppercase identifier — EG / AE / SA. */
  code: string;
  description?: string;
  isActive: boolean;
  /** Only returned by the single-team endpoint, for the management screen. */
  agentCount?: number;
  leadCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateTeamData {
  name: string;
  code: string;
  description?: string;
  isActive?: boolean;
}

export type UpdateTeamData = Partial<CreateTeamData>;

export interface TeamsListResponse {
  success: boolean;
  total: number;
  data: TeleSalesTeam[];
}

export interface TeamResponse {
  success: boolean;
  message: string;
  data: TeleSalesTeam;
}

/**
 * A team reference as it arrives on a lead or agent: populated by the API, but
 * typed loosely because an un-populated payload is still just an id string.
 */
export type TeamRef = TeleSalesTeam | string | null;

/** The team's display name, whatever shape the reference arrived in. */
export function teamName(ref: TeamRef | undefined): string {
  if (!ref || typeof ref === 'string') return '—';
  return ref.name;
}

/** The team's id, whatever shape the reference arrived in. */
export function teamId(ref: TeamRef | undefined): string {
  if (!ref) return '';
  return typeof ref === 'string' ? ref : ref._id;
}

// ── TeleSales Agent ──────────────────────────────────────────────────────────

/**
 * The tele-sales "agents" are the employees of the sales family:
 *   sales          → agent:         sees their whole team, works their own + unassigned leads
 *   sales_manager  → runs the dept: sees and works every team, manages the roster
 *   admin          → system admin:  everything, plus the teams themselves
 */
export type TeleSalesRole = 'sales' | 'sales_manager' | 'admin';
export type TeleSalesStatus = 'active' | 'inactive' | 'on_leave';

export const TELE_SALES_ROLE_LABELS: Record<TeleSalesRole, string> = {
  sales: 'Agent',
  sales_manager: 'Sales Manager',
  admin: 'Administrator',
};

export interface TeleSalesAgent {
  _id: string;
  firstName: string;
  lastName: string;
  fullName: string;
  email: string;
  phone?: string;
  role: TeleSalesRole;
  status: TeleSalesStatus;
  /** Null for admins and the sales manager, who work across every team. */
  team?: TeamRef;
  /** Home team and every ticked team (the employee record's checkboxes). */
  teleSalesTeam?: TeamRef;
  teleSalesTeams?: TeamRef[];
  lastLogin?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateAgentData {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
  phone?: string;
  role?: TeleSalesRole;
  /** Ignored unless the caller is a super admin — managers always create in their own team. */
  team?: string;
}

export interface UpdateAgentData {
  firstName?: string;
  lastName?: string;
  phone?: string;
  status?: TeleSalesStatus;
  role?: TeleSalesRole;
  /** Super admin only. */
  team?: string;
}

export interface AgentsListResponse {
  success: boolean;
  total: number;
  page: number;
  pages: number;
  data: TeleSalesAgent[];
}

export interface AgentResponse {
  success: boolean;
  message: string;
  data: TeleSalesAgent;
}

export interface AgentQueryParams {
  search?: string;
  status?: TeleSalesStatus;
  role?: TeleSalesRole;
  /** Honoured for super admins only; everyone else is pinned to their own team. */
  team?: string;
  page?: number;
  limit?: number;
}

// ── Lead ─────────────────────────────────────────────────────────────────────

// The status union + full per-status workflow (transitions, mandatory fields,
// auto tasks) lives in src/config/leadStatusWorkflow.ts — that's the single
// source of truth, re-exported here so existing `LeadStatus` imports keep working.
import type { LeadStatus } from '@/config/leadStatusWorkflow';
export type { LeadStatus };

export type LeadPriority = 'High' | 'Medium' | 'Low';

export type LeadSource =
  | 'LinkedIn'
  | 'Website'
  | 'Referral'
  | 'Cold Call'
  | 'Exhibition'
  | 'Partner'
  | 'Other';

/** Every lead source, in picker order (lead form, bulk edit, Proposal Builder). */
export const LEAD_SOURCES: LeadSource[] = ['LinkedIn', 'Website', 'Referral', 'Cold Call', 'Exhibition', 'Partner', 'Other'];

/**
 * The one extra detail each lead source asks for. Sources missing from this map
 * ('Website', 'Other') take no detail — the field is hidden and cleared.
 * Mirrors LEAD_SOURCE_DETAILS on the backend.
 */
export const LEAD_SOURCE_DETAILS: Partial<
  Record<LeadSource, { label: string; type: 'text' | 'url'; placeholder: string }>
> = {
  Referral: { label: 'Referrer Name', type: 'text', placeholder: 'Who referred this lead' },
  LinkedIn: { label: 'LinkedIn URL', type: 'url', placeholder: 'https://linkedin.com/in/jane-doe' },
  'Cold Call': { label: 'Data Source', type: 'text', placeholder: 'Where the number came from' },
  Exhibition: { label: 'Exhibition Name', type: 'text', placeholder: 'e.g. Cairo ICT 2026' },
  Partner: { label: 'Partner Name', type: 'text', placeholder: 'Partner company or contact' },
};

// Lenient http(s) URL check — scheme optional, host needs a dot and a 2+ char TLD.
// Mirrors URL_REGEX on the backend.
export const URL_REGEX = /^(https?:\/\/)?([\w-]+\.)+[a-z]{2,}(\/[^\s]*)?$/i;

export function isValidUrl(raw: string | null | undefined): boolean {
  return URL_REGEX.test(String(raw ?? '').trim());
}

// ── Spec enums (tele-sales lead field specification) ──────────────────────────

// Sales_Type — the pipeline stage: raw Data → Lead → Opportunity (see src/lib/leadStages.ts).
export const SALES_TYPES = ['Data', 'Lead', 'Opportunity'] as const;
export type SalesType = (typeof SALES_TYPES)[number];

// Field 1: Entity_Type
export const ENTITY_TYPES = ['Hotel', 'Restaurant', 'Cafe', 'Factory', 'Company'] as const;
export type EntityType = (typeof ENTITY_TYPES)[number];

// Customer or Competitor — optional on every stage.
export const ACCOUNT_TYPES = ['Customer', 'Competitor'] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

// Field 3: Industry_Sector — 26 normalised sectors.
export const INDUSTRY_SECTORS = [
  'Hospitality',
  'Food & Beverage',
  'Retail',
  'Wholesale & Trade',
  'Manufacturing',
  'Construction & Real Estate',
  'Healthcare & Pharmaceuticals',
  'Education',
  'Information Technology',
  'Telecommunications',
  'Financial Services',
  'Insurance',
  'Tourism & Travel',
  'Transportation',
  'Logistics & Supply Chain',
  'Agriculture',
  'Energy & Utilities',
  'Oil & Gas',
  'Media & Entertainment',
  'Automotive',
  'Textiles & Apparel',
  'Professional Services',
  'Government & Public Sector',
  'Non-Profit & NGO',
  'Chemicals',
  'Unclassified',
] as const;
// Industry_Sector is now an admin-managed lookup (see IndustrySector setup screen),
// so the stored value is any active sector name — a plain string, not a fixed union.
// INDUSTRY_SECTORS above is kept only as the default seed list / import fallback.
export type IndustrySector = string;

// Field 8: Phone_Primary — E.164 Egypt format. Kept for the bulk-import normaliser.
export const PHONE_E164_EG_REGEX = /^\+20[\s-]?\d(?:[\s-]?\d){6,10}$/;

/**
 * Validate a Phone_Primary for manual create/update. International: accepts any
 * country (KSA, Bahrain, USA, …) — an optional leading "+" then 6–15 digits with
 * spaces, hyphens, dots or parentheses as separators. Mirrors the backend.
 */
export function isValidPhone(raw: string | null | undefined): boolean {
  if (raw == null) return false;
  const str = String(raw).trim();
  if (!str) return false;
  if (!/^\+?[0-9\s().-]+$/.test(str)) return false;
  const digits = str.replace(/\D/g, '');
  return digits.length >= 6 && digits.length <= 15;
}

/**
 * Normalise an Egyptian phone number to compact E.164 (+20…) when possible so
 * locally-formatted input ("01001234567", "02 2735 1234") passes the
 * Phone_Primary validator. Returns the input trimmed if it can't be confidently
 * normalised (e.g. 5-digit hotlines, foreign numbers). Mirrors the backend.
 */
export function normalizeEgyptPhone(raw: string | null | undefined): string {
  if (raw == null) return '';
  const str = String(raw).trim();
  if (!str) return '';
  let digits = str.replace(/\D/g, '');
  if (!digits) return str;
  if (digits.startsWith('0020')) digits = digits.slice(4);
  else if (digits.startsWith('20') && digits.length >= 10) digits = digits.slice(2);
  else if (digits.startsWith('0')) digits = digits.slice(1);
  else return str;
  if (digits.length < 7 || digits.length > 11) return str;
  return `+20${digits}`;
}

/**
 * Build a `tel:` URI for click-to-call. Strips spaces/formatting, keeping digits
 * and a leading `+`, so the OS hands it to the registered dialer / linked device.
 */
export function telHref(num: string | null | undefined): string {
  if (!num) return '';
  const cleaned = String(num).trim().replace(/[^\d+]/g, '');
  return cleaned ? `tel:${cleaned}` : '';
}

export interface Lead {
  _id: string;
  customerId?: string; // auto-generated reference, e.g. CUST-2026-00042 (read-only)
  companyName: string;
  contactPersonName: string;
  email?: string;
  /** Every email campaign skips this address. */
  doNotEmail?: boolean;
  jobTitle?: string;
  industry?: string;
  // ── Spec fields ─────────────────────────────────────────────────────────────
  salesType?: SalesType;
  entityType?: EntityType;
  accountType?: AccountType | null;
  businessClassification?: string;
  industrySector?: IndustrySector;
  country?: string;
  fullAddress?: string;
  phonePrimary?: string;
  phoneSecondary?: string;
  phoneOther?: string;
  website?: string;
  dataSource?: string;
  // ────────────────────────────────────────────────────────────────────────────
  leadSource?: LeadSource;
  leadSourceDetail?: string;
  /**
   * The team that owns this lead — the access boundary. Distinct from `country`
   * above, which says where the customer is: the Egypt team may own a Saudi
   * prospect. Only a super admin can move a lead between teams.
   */
  team?: TeamRef;
  assignedTo?: TeleSalesAgent | null;
  priority: LeadPriority;
  /** The lead's value — see LEAD_VALUE_SOURCES for where it comes from. */
  potentialValue?: number;
  /** Always USD when set. */
  valueCurrency?: ValueCurrency;
  valueSource?: LeadValueSource;
  valueUpdatedAt?: string;
  /** The proposal price — the Quoted Value logged at "Proposal Sent". Not replaced by later Revised / Final values. */
  proposalValue?: number;
  proposalCurrency?: ValueCurrency;
  proposalUpdatedAt?: string;
  /** When / by whom the record moved Data → Lead and Lead → Opportunity. */
  convertedToLeadAt?: string;
  convertedToLeadBy?: string;
  convertedToOpportunityAt?: string;
  convertedToOpportunityBy?: string;
  status: LeadStatus;
  lastCallDate?: string;
  nextFollowUpDate?: string;
  callAttempts: number;
  meetingsCount: number;
  firstContactDeadline?: string;
  painPoints?: string;
  /** Free-text needs from before the catalog lookup; read-only now. */
  customerNeeds?: string;
  /** Customer Need — catalog products (populated on the lead page, ids elsewhere). */
  customerNeedProducts?: Array<NeedProductRef | string>;
  /** Existing customer: the account (ticketing Company) and who asked (one of its Customer users). */
  isExistingCustomer?: boolean;
  account?: AccountRef | string | null;
  accountContact?: AccountContact | string | null;
  budget?: string;
  isDecisionMaker?: boolean;
  /** Proposal details on an Opportunity — read by the Proposal Builder. */
  legalEntities?: { name: string; location: string; industry: string }[];
  /** Keys of PROPOSAL_INTERESTS (src/lib/proposalInterests.ts). */
  proposalInterests?: string[];
  expectedUsers?: number | null;
  tags: string[];
  createdBy: TeleSalesAgent;
  callLogs?: CallLog[];
  followUps?: FollowUp[];
  attachments?: LeadAttachment[];
  createdAt: string;
  updatedAt: string;
}

export interface CreateLeadData {
  companyName: string;
  contactPersonName: string;
  email?: string;
  /** Every email campaign skips this address. */
  doNotEmail?: boolean;
  jobTitle?: string;
  industry?: string;
  // ── Spec fields ─────────────────────────────────────────────────────────────
  salesType?: SalesType;
  entityType?: EntityType;
  accountType?: AccountType | null;
  businessClassification?: string;
  industrySector?: IndustrySector;
  country?: string;
  fullAddress?: string;
  phonePrimary?: string;
  phoneSecondary?: string;
  phoneOther?: string;
  website?: string;
  dataSource?: string;
  // ────────────────────────────────────────────────────────────────────────────
  leadSource?: LeadSource;
  leadSourceDetail?: string;
  /** Ignored unless the caller is a super admin — everyone else creates in their own team. */
  team?: string;
  assignedTo?: string;
  priority?: LeadPriority;
  potentialValue?: number;
  valueCurrency?: ValueCurrency;
  status?: LeadStatus;
  painPoints?: string;
  customerNeeds?: string;
  /** Product ids picked as Customer Need. */
  customerNeedProducts?: string[];
  isExistingCustomer?: boolean;
  /** Company id; required when isExistingCustomer. */
  account?: string;
  /** Customer id of that company; optional. */
  accountContact?: string;
  budget?: string;
  isDecisionMaker?: boolean;
  /** Proposal details on an Opportunity — read by the Proposal Builder. */
  legalEntities?: { name: string; location: string; industry: string }[];
  /** Keys of PROPOSAL_INTERESTS (src/lib/proposalInterests.ts). */
  proposalInterests?: string[];
  expectedUsers?: number | null;
  tags?: string[];
}

/** POST /leads/bulk — shared changes applied to many selected records. */
export interface BulkUpdateLeadsRequest {
  ids: string[];
  /** Only non-empty values are applied; a bulk edit never blanks a field. */
  set?: Partial<Pick<CreateLeadData,
    'priority' | 'entityType' | 'accountType' | 'industrySector' | 'businessClassification' | 'country' | 'leadSource' | 'leadSourceDetail' | 'dataSource'>>;
  tags?: { add?: string[]; remove?: string[] };
  /** Managers and admins only. */
  assignedTo?: string;
  status?: { newStatus: LeadStatus; values: Record<string, unknown> };
}

export interface BulkUpdateLeadsResponse {
  success: boolean;
  message: string;
  total: number;
  updated: number;
  /** Records left unchanged, each with the reason. */
  skipped: { _id: string; name: string; reason: string }[];
}

/** An existing customer's company (ticketing Company), as the lead lookups return it. */
export interface AccountRef {
  _id: string;
  name: string;
}

/** One of that company's people, with the details the lead form copies. */
export interface AccountContact {
  _id: string;
  contactPerson: string;
  companyName?: string;
  email?: string;
  phone?: string;
  address?: string;
  city?: string;
  country?: string;
}

/** The id of a populated-or-not reference. */
export const refId = (ref: { _id: string } | string | null | undefined): string =>
  !ref ? '' : typeof ref === 'string' ? ref : ref._id;

/** A Customer Need product as the lead API returns it. */
export interface NeedProductRef {
  _id: string;
  name: string;
  sku?: string;
  category?: string;
  status?: 'active' | 'archived';
}

/** The ids of a lead's Customer Need products, populated or not. */
export const needProductIds = (lead: Pick<Lead, 'customerNeedProducts'>): string[] =>
  (lead.customerNeedProducts ?? []).map((p) => (typeof p === 'string' ? p : p._id));

export interface UpdateLeadData extends Partial<CreateLeadData> {}

export interface LeadQueryParams {
  search?: string;
  // status, priority, assignedTo, team, entityType, industrySector and country
  // take one value or a comma list ("High,Medium"), matching any of them.
  status?: LeadStatus | string;
  priority?: LeadPriority | string;
  /** Agent ids, and/or the literal 'unassigned' for the team's unclaimed pool. */
  assignedTo?: string;
  /** Any teams for cross-team readers; everyone else only among their own teams. */
  team?: string;
  tags?: string;
  salesType?: SalesType;
  entityType?: EntityType | string;
  accountType?: AccountType | string;
  industrySector?: IndustrySector | string;
  country?: string;
  leadSource?: string;
  businessClassification?: string;
  dataSource?: string;
  /** Product ids. */
  customerNeedProducts?: string;
  /** 'yes', 'no', or both (= no filter). */
  isExistingCustomer?: string;
  /** Narrows inside the tab: the Leads tab lists Leads and Opportunities. */
  recordType?: string;
  /** Created date range, 'YYYY-MM-DD' (the end day is included). */
  from?: string;
  to?: string;
  followUpFrom?: string;
  followUpTo?: string;
  proposalMin?: number;
  proposalMax?: number;
  page?: number;
  limit?: number;
}

/** Values the list's free-text filters can offer, from the caller's own records. */
export interface LeadFilterOptions {
  country: string[];
  businessClassification: string[];
  dataSource: string[];
  tags: string[];
  customerNeedProducts: { _id: string; name: string }[];
}

/** "Delete all" on the Data tab: every record matching the filters. */
export interface DeleteAllDataResponse {
  success: boolean;
  message: string;
  total: number;
  deleted: number;
  /** Records the caller may not delete (another team's), left in place. */
  skippedCount: number;
}

export interface BulkDeleteLeadsResponse {
  success: boolean;
  message: string;
  total: number;
  deleted: number;
  /** Records left in place, each with the reason. */
  skipped: { _id: string; name: string; reason: string }[];
}

export interface LeadsListResponse {
  success: boolean;
  total: number;
  page: number;
  pages: number;
  data: Lead[];
}

export interface LeadResponse {
  success: boolean;
  message: string;
  data: Lead;
}

/** Money totals for one currency — money never adds across currencies. */
export interface CurrencyTotal {
  currency: ValueCurrency;
  total: number;
  /** Leads that carry a value in this currency. */
  count: number;
}

export interface LeadStatsResponse {
  success: boolean;
  data: {
    total: number;
    byStatus: { _id: LeadStatus; count: number; value: number }[];
    /** Sum of lead values: open = not Closed Won/Lost. Biggest total first. */
    values?: { open: CurrencyTotal[]; won: CurrencyTotal[]; lost: CurrencyTotal[] };
    /** Records per pipeline stage, within what the caller may see. */
    byStage?: Record<SalesType, number>;
  };
}

// ── Lead value ────────────────────────────────────────────────────────────────
// Mirrors VALUE_CURRENCIES / VALUE_SOURCES in the backend's leadStatusWorkflow.js.
// Tele-sales prices are in US dollars only.

export const VALUE_CURRENCIES = ['USD'] as const;
export type ValueCurrency = (typeof VALUE_CURRENCIES)[number];
export const DEFAULT_VALUE_CURRENCY: ValueCurrency = 'USD';

export type LeadValueSource = 'manual' | 'quoted' | 'revised' | 'final';

/** Where a lead's value came from, in words — shown on the lead page. */
export const LEAD_VALUE_SOURCES: Record<LeadValueSource, { label: string; explain: string }> = {
  manual: { label: 'Potential Value', explain: 'Estimate typed on the lead form (Edit Lead).' },
  quoted: { label: 'Quoted Value', explain: 'Amount of the proposal, entered when the status moved to Proposal Sent.' },
  revised: { label: 'Revised Value', explain: 'Amount agreed in negotiation, entered when the status moved to Negotiation.' },
  final: { label: 'Final Deal Value', explain: 'Signed contract amount, entered when the lead was Closed Won.' },
};

/** "$50,000" — every tele-sales amount is USD (older records were relabelled). */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const formatMoney = (amount: number, _currency?: string): string =>
  `$${Math.round(amount).toLocaleString('en-US')}`;

// ── Status History ────────────────────────────────────────────────────────────

/** One status change, with the dynamic field values captured for that status. */
export interface LeadStatusHistoryEntry {
  _id: string;
  lead: string;
  oldStatus: LeadStatus | null;
  newStatus: LeadStatus;
  changedBy: Pick<TeleSalesAgent, '_id' | 'firstName' | 'lastName' | 'email'> | null;
  changedByUserType: 'tele_sales' | 'consultant';
  fieldValues: Record<string, any>;
  changedAt: string;
  createdAt: string;
  /** Set when the details were corrected in place (Quick Update → Edit). */
  editedAt?: string | null;
  editedBy?: Pick<TeleSalesAgent, '_id' | 'firstName' | 'lastName'> | null;
}

export interface LeadStatusHistoryResponse {
  success: boolean;
  total: number;
  data: LeadStatusHistoryEntry[];
}

export interface ChangeLeadStatusData {
  newStatus: LeadStatus;
  values: Record<string, any>;
  /** Correct the current status's last update instead of logging a new one. */
  amendLast?: boolean;
}

export interface ChangeLeadStatusResponse {
  success: boolean;
  message: string;
  data: {
    lead: Lead;
    historyEntry: LeadStatusHistoryEntry;
    followUp: FollowUp | null;
  };
}

export interface ChangeLeadStatusError {
  success: false;
  message: string;
  errors?: { field: string; label: string; message: string }[];
  allowed?: LeadStatus[];
}

// ── Call Log ──────────────────────────────────────────────────────────────────

export interface CallLog {
  _id: string;
  lead: string;
  calledBy: TeleSalesAgent;
  callDate: string;
  duration?: number;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateCallLogData {
  callDate?: string;
  duration?: number;
  notes?: string;
}

export interface CallLogsResponse {
  success: boolean;
  total: number;
  data: CallLog[];
}

// Recent Calls: a global, cross-lead view where `lead` is populated
export interface RecentCall extends Omit<CallLog, 'lead'> {
  lead: Pick<Lead, '_id' | 'companyName' | 'contactPersonName' | 'phonePrimary' | 'phoneSecondary' | 'status'>;
}

export interface RecentCallsResponse {
  success: boolean;
  total: number;
  data: RecentCall[];
}

// ── Follow-up ─────────────────────────────────────────────────────────────────

export type FollowUpType = 'Call' | 'WhatsApp' | 'Email' | 'Meeting';
export type FollowUpStatus = 'Pending' | 'Done';

export interface FollowUp {
  _id: string;
  lead: string | Lead;
  reminderDate: string;
  followUpType: FollowUpType;
  status: FollowUpStatus;
  notes?: string;
  createdBy: TeleSalesAgent;
  createdAt: string;
  updatedAt: string;
}

export interface CreateFollowUpData {
  reminderDate: string;
  followUpType: FollowUpType;
  notes?: string;
  status?: FollowUpStatus;
}

export interface FollowUpsResponse {
  success: boolean;
  total: number;
  data: FollowUp[];
}

// ── Lead Attachment ───────────────────────────────────────────────────────────

export interface LeadAttachment {
  _id: string;
  lead: string;
  fileId: string;
  fileName: string;
  fileType?: string;
  fileSize?: number;
  uploadedBy: TeleSalesAgent;
  createdAt: string;
}

export interface AttachmentsResponse {
  success: boolean;
  total: number;
  data: LeadAttachment[];
}

// ── Lead Email ────────────────────────────────────────────────────────────────

/** A file already stored in GridFS, referenced by an outgoing email. */
export interface EmailAttachment {
  fileId: string;
  fileName: string;
  fileType?: string;
  fileSize?: number;
}

export type LeadEmailDirection = 'outbound' | 'inbound';
/** outbound: sent → replied | failed · inbound: received → read → replied */
export type LeadEmailStatus = 'sent' | 'failed' | 'replied' | 'received' | 'read';

export interface LeadEmail {
  _id: string;
  lead: string;
  team?: string | null;
  direction: LeadEmailDirection;
  /** Inbound only: the lead's address / display name. */
  from?: string;
  fromName?: string;
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  /** The conversation within the record (subject without Re:/Fwd:/tag); absent on old messages. */
  subjectKey?: string;
  /** Sanitised HTML exactly as it was sent / received. */
  body: string;
  bodyPreview?: string;
  attachments: EmailAttachment[];
  sentBy?: Pick<TeleSalesAgent, '_id' | 'firstName' | 'lastName' | 'email'> | string | null;
  sentByType?: 'TeleSalesAgent' | 'Consultant';
  sentByName?: string;
  sentByEmail?: string;
  status: LeadEmailStatus;
  errorMessage?: string;
  messageId?: string;
  graphMessageId?: string;
  /** The mailbox the message lives in (shared, or the employee's own). */
  mailbox?: string;
  conversationId?: string;
  inReplyTo?: string | null;
  sentAt: string;
  receivedAt?: string | null;
  readAt?: string | null;
  repliedAt?: string | null;
  createdAt: string;
}

/**
 * One message of any email conversation — a lead's or a ticket's — without
 * what it hangs off. The shared thread and compose components take this.
 */
export type ThreadEmail = Omit<LeadEmail, 'lead' | 'team'>;

export interface LeadEmailThreadSummary {
  sent: number;
  failed: number;
  received: number;
  unread: number;
  awaitingLead: boolean;
  awaitingAgent: boolean;
  lastInboundAt: string | null;
  lastOutboundAt: string | null;
  lastMessageAt: string | null;
}

/** One row of the Email Management page: a lead's whole conversation. */
export interface EmailInboxRow {
  lead: { _id: string; companyName: string; contactPersonName?: string; email?: string; status?: string; assignedTo?: string } | null;
  messages: number;
  sent: number;
  received: number;
  unread: number;
  awaitingAgent: boolean;
  awaitingLead: boolean;
  lastAt: string;
  lastInboundAt: string | null;
  lastOutboundAt: string | null;
  agents: string[];
  /** The conversation within the record: one row per record AND subject (see lib/emailSubject.ts). */
  subjectKey: string;
  last: Pick<LeadEmail, '_id' | 'direction' | 'status' | 'subject' | 'bodyPreview' | 'from' | 'fromName' | 'sentByName'>;
}

export type EmailInboxFilter = 'all' | 'unread' | 'awaiting_agent' | 'awaiting_lead' | 'mine';

export interface EmailInboxResponse {
  success: boolean;
  total: number;
  page: number;
  pages: number;
  totals: { conversations: number; unread: number; awaitingAgent: number; awaitingLead: number };
  data: EmailInboxRow[];
}

export interface SendLeadEmailData {
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  /** HTML body from the compose editor. Sanitised server-side. */
  message: string;
  attachments?: EmailAttachment[];
  /** Send from the shared mailbox (default) or the employee's own. */
  sendAs?: EmailSendAs;
}

export type EmailSendAs = 'shared' | 'personal';

/** Who a composer may send from: the shared mailbox, and the employee's own when allowed. */
export interface EmailSenderInfo {
  mailbox: string | null;
  name?: string | null;
  personal: { mailbox: string; name: string } | null;
}

export interface LeadEmailsResponse {
  success: boolean;
  total: number;
  data: LeadEmail[];
  summary: LeadEmailThreadSummary;
}

export interface LeadEmailResponse {
  success: boolean;
  message: string;
  data: LeadEmail;
}

// ── Import ────────────────────────────────────────────────────────────────────

/** A single parsed row ready to be imported. Mirrors the importable Lead fields. */
export interface ImportLeadRow {
  companyName?: string;
  /** Imports land in Data, where nothing is mandatory. */
  contactPersonName?: string;
  email?: string;
  jobTitle?: string;
  industry?: string;
  department?: string;
  // ── Spec fields ─────────────────────────────────────────────────────────────
  salesType?: string;
  entityType?: string;
  accountType?: string;
  businessClassification?: string;
  industrySector?: string;
  country?: string;
  fullAddress?: string;
  phonePrimary?: string;
  phoneSecondary?: string;
  phoneOther?: string;
  website?: string;
  dataSource?: string;
  // ────────────────────────────────────────────────────────────────────────────
  leadSource?: LeadSource;
  leadSourceDetail?: string;
  priority?: LeadPriority;
  status?: LeadStatus;
  tags?: string[];
}

export interface ImportLeadsRequest {
  leads: ImportLeadRow[];
  assignedTo?: string;
  status?: LeadStatus;
  leadSource?: LeadSource;
  /** Ignored unless the caller is a super admin — everyone else imports into their own team. */
  team?: string;
  /** Duplicates are detected within the importing team only, not across teams. */
  skipDuplicates?: boolean;
}

export interface ImportError {
  row: number | null;
  reason: string;
  duplicate?: boolean;
}

export interface ImportLeadsResponse {
  success: boolean;
  message: string;
  inserted: number;
  skipped: number;
  duplicates: number;
  total: number;
  errors: ImportError[];
}

// ── Stats ─────────────────────────────────────────────────────────────────────

export type LeadStats = LeadStatsResponse['data'];

// ── Dashboard (GET /leads/dashboard) ─────────────────────────────────────────
// Every period number follows the from/to/team/agent filters; `previous` is the
// same number of days immediately before `from`. Snapshot figures are "right now"
// (not period-bound) but still follow the team/agent filters.

export interface TeleSalesDashboardParams {
  /** Cairo calendar day, YYYY-MM-DD (inclusive). Omitted → month to date. */
  from?: string;
  to?: string;
  team?: string;
  agent?: string;
}

/** A period figure and the same figure for the previous period. Null = not computable (e.g. no closed deals). */
export interface DashboardKpi {
  value: number | null;
  previous: number | null;
}

export type DashboardKpiKey =
  | 'newRecords'
  | 'calls'
  | 'callsAnswered'
  | 'followUpsDone'
  | 'convertedToLead'
  | 'convertedToOpportunity'
  | 'proposalsSent'
  | 'won'
  | 'wonValue'
  | 'lost'
  | 'winRate'
  | 'avgDealSize'
  | 'avgDaysToClose';

export interface DashboardRef {
  _id: string;
  name: string;
}

export type DashboardFunnelKey = 'data' | 'lead' | 'opportunity' | 'proposal' | 'won';

export interface DashboardFunnelStep {
  key: DashboardFunnelKey;
  label: string;
  count: number;
}

export interface DashboardLeaderboardRow {
  agent: DashboardRef;
  calls: number;
  callsAnswered: number;
  followUpsDone: number;
  convertedToLead: number;
  convertedToOpportunity: number;
  proposalsSent: number;
  won: number;
  wonValue: number;
  lost: number;
  winRate: number | null;
}

export interface DashboardTrendWeek {
  /** Sunday of the week (Cairo), YYYY-MM-DD. */
  weekStart: string;
  newRecords: number;
  won: number;
  wonValue: number;
}

export interface DashboardFollowUpItem {
  _id: string;
  reminderDate: string;
  followUpType: FollowUpType;
  lead: { _id: string; name: string; status: LeadStatus };
  owner: DashboardRef | null;
}

export interface DashboardStaleLead {
  _id: string;
  name: string;
  status: LeadStatus;
  stage: SalesType;
  assignedTo: DashboardRef | null;
  lastActivityAt: string;
  daysIdle: number;
}

export interface DashboardActionList<T> {
  total: number;
  items: T[];
}

export interface TeleSalesDashboardData {
  period: { from: string; to: string; prevFrom: string; prevTo: string };
  filters: { team: string | null; agent: string | null; canFilterAgent: boolean; teams: DashboardRef[] };
  kpis: Record<DashboardKpiKey, DashboardKpi>;
  snapshot: {
    followUpsOverdue: number;
    pipelineValue: number;
    openOpportunities: number;
    byStatus: { status: LeadStatus; count: number }[];
    byStage: Record<SalesType, number>;
  };
  funnel: DashboardFunnelStep[];
  /** Null for plain agents. Sorted by wonValue desc. */
  leaderboard: DashboardLeaderboardRow[] | null;
  /** 12 weeks ending with the week of `to`, zero-filled. */
  trend: DashboardTrendWeek[];
  actions: {
    overdueFollowUps: DashboardActionList<DashboardFollowUpItem>;
    todayFollowUps: DashboardActionList<DashboardFollowUpItem>;
    staleLeads: DashboardActionList<DashboardStaleLead>;
  };
}

export interface TeleSalesDashboardResponse {
  success: boolean;
  data: TeleSalesDashboardData;
}
