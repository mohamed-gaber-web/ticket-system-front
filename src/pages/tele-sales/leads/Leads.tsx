import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { useNavigate, NavLink } from 'react-router-dom';
import { useAppDispatch, useAppSelector } from '@/redux/hooks/hooks';
import { fetchLeads, deleteLead, importLeads, convertLead, fetchLeadStats } from '@/redux/slices/teleSalesLeadsSlice';
import { fetchAgents } from '@/redux/slices/teleSalesAgentsSlice';
import { fetchTeams } from '@/redux/slices/teleSalesTeamsSlice';
import { fetchIndustrySectors } from '@/redux/slices/industrySectorSlice';
import { bulkDeleteLeads, deleteAllDataLeads, getLeadFilterOptions, getLeadIds } from '@/api/teleSalesApi';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { MultiSelect, type MultiSelectItem } from '@/components/ui/multi-select';
import { PhoneLink } from '@/components/PhoneLink';
import { toast } from 'sonner';
import Swal from 'sweetalert2';
import {
  Plus, Search, Phone, User, Eye, Pencil, Trash2, Send,
  ChevronLeft, ChevronRight, Filter, X, Upload, FileSpreadsheet, CheckCircle2, AlertTriangle,
  ClipboardList, ArrowRightCircle, Layers, UserCheck,
} from 'lucide-react';
import { EmailCampaignDialog } from '@/components/tele-sales/EmailCampaignDialog';
import { BulkEditDialog } from '@/components/tele-sales/BulkEditDialog';
import { useTeamAgents } from '@/hooks/useTeamAgents';
import GmailCompose from '@/components/tele-sales/GmailCompose';
import { StatusRulesModal } from '@/components/tele-sales/StatusRulesModal';
import { LeadFormModal } from '@/components/tele-sales/LeadFormModal';
import { LEAD_STATUSES, STATUS_COLORS, type LeadStatus } from '@/config/leadStatusWorkflow';
import type {
  Lead, LeadPriority, LeadSource, ImportLeadsResponse, SalesType, NeedProductRef, LeadFilterOptions, LeadQueryParams,
} from '@/types/teleSales.types';
import { ENTITY_TYPES, ACCOUNT_TYPES, INDUSTRY_SECTORS, teamName, formatMoney } from '@/types/teleSales.types';
import { STAGE_META, STAGE_ORDER, NEXT_STAGE, recordName, stageOf } from '@/lib/leadStages';
import { parseLeadsFile, FIELD_LABELS, type ParsedImport } from '@/utils/leadImport';
import { isSuperAdmin, isCrossTeamReader, isReadOnly, canManageTeam, ownTeamId, ownTeamNames, ownTeams } from '@/lib/teleSalesRole';

const LEAD_SOURCES: LeadSource[] = ['LinkedIn', 'Website', 'Referral', 'Cold Call', 'Exhibition', 'Partner', 'Other'];

const PAGE_SIZE_OPTIONS = [25, 50, 100, 200, 500, 1000];
/** A local calendar day's start / end as an ISO instant, so ranges follow the user's timezone. */
const dayStart = (d: string) => (d ? new Date(`${d}T00:00:00`).toISOString() : undefined);
const dayEnd = (d: string) => (d ? new Date(`${d}T23:59:59.999`).toISOString() : undefined);
const PRIORITIES: LeadPriority[] = ['High', 'Medium', 'Low'];
const EXISTING_OPTIONS: MultiSelectItem[] = [{ _id: 'yes', name: 'Existing customer' }, { _id: 'no', name: 'New customer' }];
const RECORD_TYPE_OPTIONS: MultiSelectItem[] = [{ _id: 'Lead', name: 'Lead' }, { _id: 'Opportunity', name: 'Opportunity' }];
const NO_FILTER_OPTIONS: LeadFilterOptions = { country: [], businessClassification: [], dataSource: [], tags: [], customerNeedProducts: [] };

const named = (values: readonly string[]): MultiSelectItem[] => values.map((v) => ({ _id: v, name: v }));
/** A multi-select filter as the API's comma list; nothing picked = no filter. */
const csv = (values: string[]) => (values.length ? values.join(',') : undefined);

interface LeadsProps {
  /** When set, the page is locked to this status: the status filter is fixed and
   *  hidden, and the list only shows those leads. */
  lockedStatus?: LeadStatus;
  /**
   * The pipeline stage this tab lists — Data, Leads or Opportunities. Import and
   * "Add Data" live on Data only, "New Lead" on Leads; Opportunities only come
   * from converting a Lead.
   */
  stage?: SalesType;
}

export default function Leads({ lockedStatus, stage = 'Lead' }: LeadsProps = {}) {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { leads, loading, total, pages } = useAppSelector((s) => s.teleSalesLeads);
  const { agents } = useAppSelector((s) => s.teleSalesAgents);
  const { teams } = useAppSelector((s) => s.teleSalesTeams);
  const { industrySectors } = useAppSelector((s) => s.industrySectors);
  const { user } = useAppSelector((s) => s.auth);

  // Admins span every team with write access; marketing spans every team
  // read-only; everyone else sees every lead of the teams ticked on their
  // employee record, and a sales manager also assigns and deletes.
  const superAdmin = isSuperAdmin(user);
  const crossTeam = isCrossTeamReader(user);
  const readOnly = isReadOnly(user);
  // Lead mail goes out from the sales mailbox, not the agent's own address.
  const canManage = canManageTeam(user);
  const myTeams = ownTeams(user);
  // A plain agent sees only the records assigned to them (the API enforces it),
  // so the owner filter would only ever offer themselves.
  const seesOnlyOwn = !crossTeam && !canManage;
  const stats = useAppSelector((s) => s.teleSalesLeads.stats);
  // More than one team on screen: offer the team filter / column / import target.
  const multiTeam = crossTeam || myTeams.length > 1;
  const teamOptions = crossTeam ? teams : myTeams;

  // Admin-managed Industry Sector lookup drives the sector filter. Only active
  // sectors are offered; INDUSTRY_SECTORS is the fallback while the list is
  // still loading (or empty before it's been seeded).
  const sectorOptions = industrySectors.length
    ? industrySectors.filter((s) => s.isActive).map((s) => s.name)
    : [...INDUSTRY_SECTORS];

  // Lead whose compose window is open, if any. `composeOpen` is the toolbar's
  // blank compose, which isn't tied to a lead.
  const [emailLead, setEmailLead] = useState<Lead | null>(null);
  const [composeOpen, setComposeOpen] = useState(false);
  const [statusRulesOpen, setStatusRulesOpen] = useState(false);

  const [search, setSearch] = useState('');
  // Every filter is a multi-select; several values match any of them.
  const [statusFilter, setStatusFilter] = useState<string[]>([]);
  const [priorityFilter, setPriorityFilter] = useState<string[]>([]);
  const [entityTypeFilter, setEntityTypeFilter] = useState<string[]>([]);
  const [accountTypeFilter, setAccountTypeFilter] = useState<string[]>([]);
  const [sectorFilter, setSectorFilter] = useState<string[]>([]);
  // Cross-team readers pick any teams, a multi-team employee some of theirs.
  const [teamFilter, setTeamFilter] = useState<string[]>([]);
  // Narrows the shared team pipeline by owner; 'unassigned' shows the unclaimed pool.
  const [ownerFilter, setOwnerFilter] = useState<string[]>([]);
  const [sourceFilter, setSourceFilter] = useState<string[]>([]);
  const [countryFilter, setCountryFilter] = useState<string[]>([]);
  const [classificationFilter, setClassificationFilter] = useState<string[]>([]);
  const [dataSourceFilter, setDataSourceFilter] = useState<string[]>([]);
  const [needFilter, setNeedFilter] = useState<string[]>([]);
  const [tagFilter, setTagFilter] = useState<string[]>([]);
  const [existingFilter, setExistingFilter] = useState<string[]>([]);
  // Leads tab only: it lists Leads and their converted Opportunities.
  const [recordTypeFilter, setRecordTypeFilter] = useState<string[]>([]);
  // Ranges: 'YYYY-MM-DD' dates and proposal price bounds, '' = open.
  const [createdFrom, setCreatedFrom] = useState('');
  const [createdTo, setCreatedTo] = useState('');
  const [followUpFrom, setFollowUpFrom] = useState('');
  const [followUpTo, setFollowUpTo] = useState('');
  const [priceMin, setPriceMin] = useState('');
  const [priceMax, setPriceMax] = useState('');
  // Values the free-text filters offer, from the records of this tab.
  const [filterOptions, setFilterOptions] = useState<LeadFilterOptions>(NO_FILTER_OPTIONS);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [loadingAllIds, setLoadingAllIds] = useState(false);
  const [page, setPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(PAGE_SIZE_OPTIONS[0]);
  const [showFilters, setShowFilters] = useState(false);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingLead, setEditingLead] = useState<Lead | null>(null);
  // Data record being completed and converted to a Lead.
  const [convertingLead, setConvertingLead] = useState<Lead | null>(null);
  // Grid selection for bulk edit / mass reassignment (current page only).
  const [selected, setSelected] = useState<string[]>([]);
  // The ids the open Bulk Edit dialog works on, frozen when it opens.
  const [bulkIds, setBulkIds] = useState<string[] | null>(null);
  // The same for the Send Email Campaign dialog (Data tab).
  const [campaignIds, setCampaignIds] = useState<string[] | null>(null);

  // Import state
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [parsed, setParsed] = useState<ParsedImport | null>(null);
  const [fileName, setFileName] = useState('');
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<ImportLeadsResponse | null>(null);
  const [importAssignedTo, setImportAssignedTo] = useState('');
  const [importTeam, setImportTeam] = useState('');
  const [importSource, setImportSource] = useState<string>('');
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Team → Agent lookups. With exactly one team picked the owner filter lists that
  // team's agents, otherwise everyone the caller can see; the import's "Assign All
  // To" follows the team the batch lands in.
  const oneTeam = teamFilter.length === 1 ? teamFilter[0] : null;
  const { agents: filterTeamAgents } = useTeamAgents(oneTeam);
  const ownerOptions = oneTeam ? filterTeamAgents : agents.filter((a) => a.status === 'active');
  const importTargetTeam = multiTeam ? importTeam : ownTeamId(user);
  const { agents: importAgents, loading: importAgentsLoading } = useTeamAgents(isImportOpen && canManage ? importTargetTeam : null);

  // Everything that narrows the list (not the page); a change sends you back to page 1.
  const query = useMemo((): LeadQueryParams => {
    const price = (v: string) => (v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : undefined);
    return {
      search: search || undefined,
      status: lockedStatus ?? csv(statusFilter),
      priority: csv(priorityFilter),
      salesType: stage,
      recordType: stage === 'Lead' ? csv(recordTypeFilter) : undefined,
      entityType: csv(entityTypeFilter),
      accountType: csv(accountTypeFilter),
      industrySector: csv(sectorFilter),
      team: multiTeam ? csv(teamFilter) : undefined,
      assignedTo: csv(ownerFilter),
      leadSource: csv(sourceFilter),
      country: csv(countryFilter),
      businessClassification: csv(classificationFilter),
      dataSource: csv(dataSourceFilter),
      customerNeedProducts: csv(needFilter),
      tags: csv(tagFilter),
      isExistingCustomer: csv(existingFilter),
      from: dayStart(createdFrom),
      to: dayEnd(createdTo),
      followUpFrom: dayStart(followUpFrom),
      followUpTo: dayEnd(followUpTo),
      proposalMin: price(priceMin),
      proposalMax: price(priceMax),
    };
  }, [lockedStatus, stage, search, statusFilter, priorityFilter, recordTypeFilter, entityTypeFilter, accountTypeFilter, sectorFilter, teamFilter, ownerFilter, multiTeam,
    sourceFilter, countryFilter, classificationFilter, dataSourceFilter, needFilter, tagFilter, existingFilter,
    createdFrom, createdTo, followUpFrom, followUpTo, priceMin, priceMax]);
  // A new filter set or page size starts again at page 1.
  const listKey = `${JSON.stringify(query)}|${itemsPerPage}`;
  const lastListKey = useRef(listKey);

  const load = useCallback(() => {
    dispatch(fetchLeads({ ...query, page, limit: itemsPerPage }));
  }, [dispatch, query, page, itemsPerPage]);

  useEffect(() => {
    // Reset the page first and fetch once, rather than fetching the old page
    // and then page 1 — the stale response could land last.
    if (lastListKey.current !== listKey) {
      lastListKey.current = listKey;
      if (page !== 1) { setPage(1); return; }
    }
    load();
  }, [load, listKey, page]);
  // Deleting the last page's rows leaves the page past the end — step back.
  useEffect(() => {
    if (!loading && pages >= 1 && page > pages) setPage(pages);
  }, [loading, page, pages]);

  const loadFilterOptions = useCallback(() => {
    getLeadFilterOptions(stage)
      .then((r) => setFilterOptions(r.data))
      .catch(() => setFilterOptions(NO_FILTER_OPTIONS));
  }, [stage]);
  useEffect(() => { loadFilterOptions(); }, [loadFilterOptions]);
  // Stage counts for the tab bar and the filter values; refreshed whenever the
  // list reloads after a change (import, edit, delete).
  const reload = useCallback(() => { load(); dispatch(fetchLeadStats()); loadFilterOptions(); }, [load, dispatch, loadFilterOptions]);
  useEffect(() => { dispatch(fetchLeadStats()); }, [dispatch, stage]);
  // Every member of a team now needs the roster: the table shows assignee names
  // and the owner filter lists colleagues. The API returns only this team's agents.
  //
  // The explicit limit matters — the endpoint defaults to 20, which would silently
  // drop everyone but the 20 newest hires from the owner filter and the assignee
  // picker, with no indication the list was truncated.
  useEffect(() => { dispatch(fetchAgents({ limit: 200 })); }, [dispatch]);
  // Load the sector + team lookups once so the filter dropdowns can render them.
  useEffect(() => { dispatch(fetchIndustrySectors({ limit: 1000 })); }, [dispatch]);
  useEffect(() => { dispatch(fetchTeams(undefined)); }, [dispatch]);

  // A selection only means something for the rows on screen.
  useEffect(() => { setSelected([]); }, [listKey, page]);

  const activeFilters = [
    statusFilter, priorityFilter, recordTypeFilter, entityTypeFilter, accountTypeFilter, sectorFilter, ownerFilter, teamFilter,
    sourceFilter, countryFilter, classificationFilter, dataSourceFilter, needFilter, tagFilter, existingFilter,
  ].filter((f) => f.length).length
    + [createdFrom || createdTo, followUpFrom || followUpTo, priceMin || priceMax].filter(Boolean).length;
  const clearFilters = () => {
    [setStatusFilter, setPriorityFilter, setRecordTypeFilter, setEntityTypeFilter, setAccountTypeFilter, setSectorFilter, setOwnerFilter, setTeamFilter,
      setSourceFilter, setCountryFilter, setClassificationFilter, setDataSourceFilter, setNeedFilter, setTagFilter, setExistingFilter,
    ].forEach((set) => set([]));
    [setCreatedFrom, setCreatedTo, setFollowUpFrom, setFollowUpTo, setPriceMin, setPriceMax].forEach((set) => set(''));
  };

  const pageIds = leads.map((l) => l._id);
  const allOnPage = pageIds.length > 0 && pageIds.every((id) => selected.includes(id));
  const someOnPage = !allOnPage && pageIds.some((id) => selected.includes(id));
  const toggleRow = (id: string) =>
    setSelected((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const toggleAll = () => setSelected(allOnPage ? [] : pageIds);

  const handlePageChange = (newPage: number) => {
    if (newPage < 1 || newPage > pages || newPage === page) return;
    setPage(newPage);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const getPageNumbers = () => {
    const pageNumbers: number[] = [];
    const maxVisible = 5;
    let start = Math.max(1, page - Math.floor(maxVisible / 2));
    const end = Math.min(pages, start + maxVisible - 1);
    start = Math.max(1, end - maxVisible + 1);
    for (let i = start; i <= end; i++) pageNumbers.push(i);
    return pageNumbers;
  };

  const startItem = total === 0 ? 0 : (page - 1) * itemsPerPage + 1;
  const endItem = Math.min(page * itemsPerPage, total);

  const openCreate = () => {
    setEditingLead(null);
    setIsDialogOpen(true);
  };
  const openEdit = (lead: Lead) => {
    setEditingLead(lead);
    setIsDialogOpen(true);
  };

  // Data → Lead needs the form (mandatory fields); Lead → Opportunity is a confirm.
  const handleConvert = async (lead: Lead) => {
    if (stage === 'Data') {
      setConvertingLead(lead);
      return;
    }
    const result = await Swal.fire({
      title: 'Convert to Opportunity?',
      text: `"${recordName(lead)}" moves to Opportunities.`,
      icon: 'question',
      showCancelButton: true,
      confirmButtonColor: '#003A8F',
      cancelButtonColor: '#6b7280',
      confirmButtonText: 'Convert',
    });
    if (result.isConfirmed) {
      const action = await dispatch(convertLead({ id: lead._id, to: 'Opportunity' }));
      if (convertLead.fulfilled.match(action)) dispatch(fetchLeadStats());
    }
  };

  const handleDelete = async (lead: Lead) => {
    const result = await Swal.fire({
      title: `Delete ${STAGE_META[stage].label}?`,
      text: `"${recordName(lead)}" will be permanently deleted.`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#ef4444',
      cancelButtonColor: '#6b7280',
      confirmButtonText: 'Delete',
    });
    if (result.isConfirmed) {
      await dispatch(deleteLead(lead._id));
    }
  };

  const handleBulkDelete = async () => {
    const ids = selected;
    const label = `${ids.length} record${ids.length === 1 ? '' : 's'}`;
    const result = await Swal.fire({
      title: `Delete ${label}?`,
      text: 'The selected records and their calls, follow-ups, files and emails will be permanently deleted. This cannot be undone.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#ef4444',
      cancelButtonColor: '#6b7280',
      confirmButtonText: `Delete ${label}`,
    });
    if (!result.isConfirmed) return;

    setBulkDeleting(true);
    try {
      const res = await bulkDeleteLeads(ids);
      if (res.deleted > 0) {
        toast.success(`${res.deleted} record${res.deleted === 1 ? '' : 's'} deleted successfully`);
      }
      if (res.skipped.length > 0) {
        // Grouped by reason, e.g. "48 — You cannot delete this record. · 2 — Not found".
        const byReason = new Map<string, number>();
        res.skipped.forEach((s) => byReason.set(s.reason, (byReason.get(s.reason) ?? 0) + 1));
        toast.warning(`${res.skipped.length} record${res.skipped.length === 1 ? ' was' : 's were'} not deleted`, {
          description: [...byReason].map(([reason, n]) => `${n} — ${reason}`).join(' · '),
        });
      }
      setSelected([]);
      reload();
    } catch (error) {
      const message = (error as { response?: { data?: { message?: string } } }).response?.data?.message;
      toast.error(message || 'Failed to delete the selected records');
    } finally {
      setBulkDeleting(false);
    }
  };

  // "Edit / Assign All" on the Data tab: the Bulk Edit dialog over every record
  // matching the current filters, on all pages.
  const handleEditAll = async () => {
    setLoadingAllIds(true);
    try {
      const { data } = await getLeadIds(query);
      if (data.length === 0) toast.error('No records match the current filters');
      else setBulkIds(data);
    } catch (error) {
      const message = (error as { response?: { data?: { message?: string } } }).response?.data?.message;
      toast.error(message || 'Failed to load the records');
    } finally {
      setLoadingAllIds(false);
    }
  };

  // "Delete All" on the Data tab: every record matching the current filters (the
  // whole tab with none), not only this page. Typed confirmation, since it can
  // be thousands of records.
  const handleDeleteAll = async () => {
    const count = total;
    const label = `${count.toLocaleString()} Data record${count === 1 ? '' : 's'}`;
    const scope = activeFilters > 0 || search ? 'matching the current filters' : 'in the Data tab';
    const result = await Swal.fire({
      title: `Delete all ${label}?`,
      html: `Every record ${scope} — on all pages, not only this one — and its calls, follow-ups, files and emails will be permanently deleted. This cannot be undone.<br/><br/>Type <b>DELETE</b> to confirm.`,
      icon: 'warning',
      input: 'text',
      inputPlaceholder: 'DELETE',
      showCancelButton: true,
      confirmButtonColor: '#ef4444',
      cancelButtonColor: '#6b7280',
      confirmButtonText: `Delete ${label}`,
      inputValidator: (v) => (v.trim() === 'DELETE' ? null : 'Type DELETE to confirm'),
    });
    if (!result.isConfirmed) return;

    setBulkDeleting(true);
    try {
      const res = await deleteAllDataLeads(query, count);
      toast.success(`${res.deleted.toLocaleString()} record${res.deleted === 1 ? '' : 's'} deleted successfully`);
      if (res.skippedCount > 0) {
        toast.warning(`${res.skippedCount.toLocaleString()} record${res.skippedCount === 1 ? ' was' : 's were'} not deleted`, {
          description: 'You cannot delete records of another team.',
        });
      }
      setSelected([]);
      setPage(1);
      reload();
    } catch (error) {
      const message = (error as { response?: { data?: { message?: string } } }).response?.data?.message;
      toast.error(message || 'Failed to delete the records');
      reload();
    } finally {
      setBulkDeleting(false);
    }
  };

  // ── Import handlers ──────────────────────────────────────────────────────────
  const openImport = () => {
    setParsed(null);
    setFileName('');
    setImportResult(null);
    setImportAssignedTo('');
    setImportTeam(superAdmin ? '' : ownTeamId(user));
    setImportSource('');
    setSkipDuplicates(true);
    setIsImportOpen(true);
  };

  const handleFile = async (file: File) => {
    setFileName(file.name);
    setImportResult(null);
    setParsing(true);
    try {
      const result = await parseLeadsFile(file);
      if (result.rows.length === 0) {
        toast.error('No rows found in the file. Make sure it has a header row (company, contact, phone or email).');
      }
      setParsed(result);
    } catch (err) {
      console.error(err);
      toast.error('Could not read the file. Supported formats: .xlsx, .xls, .csv, .md');
      setParsed(null);
    } finally {
      setParsing(false);
    }
  };

  const onFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) handleFile(file);
    e.target.value = ''; // allow re-selecting the same file
  };

  const handleImport = async () => {
    if (!parsed || parsed.rows.length === 0) return;
    setImporting(true);
    try {
      const action = await dispatch(importLeads({
        leads: parsed.rows,
        assignedTo: canManage && importAssignedTo ? importAssignedTo : undefined,
        // A super admin picks any team, a multi-team employee one of theirs; the
        // API ignores a team the caller is not on and uses their home team.
        team: multiTeam && importTeam ? importTeam : undefined,
        leadSource: (importSource as LeadSource) || undefined,
        skipDuplicates,
      }));
      if (importLeads.fulfilled.match(action)) {
        setImportResult(action.payload);
        if (action.payload.inserted > 0) reload();
      }
    } finally {
      setImporting(false);
    }
  };

  const formatDate = (d?: string) => !d ? '—' : new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });

  const meta = STAGE_META[stage];
  const nextStage = NEXT_STAGE[stage];

  return (
    <div className="p-6 space-y-5">
      {/* Pipeline stage tabs: Data → Leads → Opportunities */}
      <nav aria-label="Pipeline stages" className="flex gap-1 border-b border-outline-variant/20">
        {STAGE_ORDER.map((s) => (
          <NavLink
            key={s}
            to={STAGE_META[s].path}
            className={`flex items-center gap-2 px-5 py-3 text-sm font-medium border-b-2 -mb-px transition-colors ${
              s === stage ? 'border-primary text-primary' : 'border-transparent text-on-surface-variant hover:text-on-surface'
            }`}
          >
            {STAGE_META[s].plural}
            {stats?.byStage && (
              <span className={`text-xs tabular-nums px-2 py-0.5 rounded-full ${s === stage ? 'bg-primary/10 text-primary' : 'bg-surface-container-high text-on-surface-variant'}`}>
                {stats.byStage[s].toLocaleString()}
              </span>
            )}
          </NavLink>
        ))}
      </nav>

      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-on-surface">{meta.plural}</h1>
          <p className="text-sm text-on-surface-variant mt-0.5">
            {total.toLocaleString()} {lockedStatus ? `${lockedStatus.toLowerCase()} ` : ''}record{total === 1 ? '' : 's'}
            {/* Makes it obvious whose pipeline is on screen — the whole point of
                the separation is that this is never "everyone's". */}
            {seesOnlyOwn
              ? <> assigned to <span className="font-medium text-on-surface">you</span></>
              : !crossTeam && <> in <span className="font-medium text-on-surface">{ownTeamNames(user)}</span></>}
            {readOnly && <> · <span className="font-medium text-on-surface">read-only</span></>}
            <span className="hidden md:inline"> · {meta.hint}</span>
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={() => setStatusRulesOpen(true)} className="gap-2">
            <ClipboardList className="w-4 h-4" /> Status Rules
          </Button>
          {/* Marketing reads the pipeline; every control that changes it is hidden
              (and refused by the API regardless). */}
          {!readOnly && (
            <>
              <Button variant="outline" onClick={() => setComposeOpen(true)} className="gap-2">
                <Send className="w-4 h-4" /> Send Email
              </Button>
              {/* Imports land in Data, so they start here and nowhere else. Every role
                  that writes may import; an agent's batch is assigned to them. */}
              {stage === 'Data' && (
                <Button variant="outline" onClick={openImport} className="gap-2">
                  <Upload className="w-4 h-4" /> Import
                </Button>
              )}
              {canManage && stage === 'Data' && total > 0 && (
                <Button variant="outline" onClick={handleEditAll} disabled={loadingAllIds || bulkDeleting} className="gap-2">
                  <UserCheck className="w-4 h-4" /> {loadingAllIds ? 'Loading…' : activeFilters > 0 || search ? 'Edit / Assign All Filtered' : 'Edit / Assign All'}
                </Button>
              )}
              {/* Deleting is for admins and the sales manager, as on a single row. */}
              {canManage && stage === 'Data' && total > 0 && (
                <Button variant="destructive" onClick={handleDeleteAll} disabled={bulkDeleting} className="gap-2">
                  <Trash2 className="w-4 h-4" /> {bulkDeleting ? 'Deleting…' : activeFilters > 0 || search ? 'Delete All Filtered' : 'Delete All Data'}
                </Button>
              )}
              {/* Opportunities only come from converting a Lead. */}
              {stage !== 'Opportunity' && (
                <Button onClick={openCreate} className="gap-2">
                  <Plus className="w-4 h-4" /> {stage === 'Data' ? 'Add Data' : 'New Lead'}
                </Button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="bg-surface-container-lowest rounded-2xl border border-outline-variant/20 p-4 space-y-3">
        <div className="flex gap-3 flex-wrap">
          <div className="relative flex-1 min-w-48">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-on-surface-variant" />
            <Input
              placeholder="Search company, contact, phone, email, customer ID..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9"
            />
          </div>
          <button onClick={() => setShowFilters(!showFilters)}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium border transition-colors ${showFilters ? 'bg-primary text-white border-primary' : 'border-outline-variant text-on-surface-variant hover:bg-surface-container'}`}>
            <Filter className="w-4 h-4" /> Filters
          </button>
        </div>

        {showFilters && (
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
              {!lockedStatus && (
                <FilterField label="Status">
                  <MultiSelect items={named(LEAD_STATUSES)} value={statusFilter} onChange={setStatusFilter}
                    placeholder="All Statuses" searchPlaceholder="Search statuses…" />
                </FilterField>
              )}
              <FilterField label="Priority">
                <MultiSelect items={named(PRIORITIES)} value={priorityFilter} onChange={setPriorityFilter}
                  placeholder="All Priorities" searchPlaceholder="Search priorities…" />
              </FilterField>
              <FilterField label="Entity Type">
                <MultiSelect items={named(ENTITY_TYPES)} value={entityTypeFilter} onChange={setEntityTypeFilter}
                  placeholder="All Entity Types" searchPlaceholder="Search entity types…" />
              </FilterField>
              <FilterField label="Customer / Competitor">
                <MultiSelect items={named(ACCOUNT_TYPES)} value={accountTypeFilter} onChange={setAccountTypeFilter}
                  placeholder="Customers & Competitors" searchPlaceholder="Search…" />
              </FilterField>
              <FilterField label="Sector">
                <MultiSelect items={named(sectorOptions)} value={sectorFilter} onChange={setSectorFilter}
                  placeholder="All Sectors" searchPlaceholder="Search sectors…" />
              </FilterField>
              {/* Narrow the team pipeline by owner, including the unassigned records
                  still waiting to be handed out. An agent only has their own. */}
              {!seesOnlyOwn && (
                <FilterField label="Owner">
                  <MultiSelect
                    items={[
                      { _id: 'unassigned', name: 'Unassigned' },
                      ...ownerOptions.map((a) => ({ _id: a._id, name: `${a.firstName} ${a.lastName}` })),
                    ]}
                    value={ownerFilter}
                    onChange={setOwnerFilter}
                    placeholder="Anyone"
                    searchPlaceholder="Search owners…"
                  />
                </FilterField>
              )}
              {/* Only someone who sees more than one team has one to pick. */}
              {multiTeam && (
                <FilterField label="Team">
                  <MultiSelect
                    items={teamOptions.map((t) => ({ _id: t._id, name: t.name }))}
                    value={teamFilter}
                    // Owners picked for the old teams mean nothing in the new ones.
                    onChange={(v) => { setTeamFilter(v); setOwnerFilter((o) => o.filter((x) => x === 'unassigned')); }}
                    placeholder={crossTeam ? 'All Teams' : 'All My Teams'}
                    searchPlaceholder="Search teams…"
                  />
                </FilterField>
              )}
              {stage === 'Lead' && (
                <FilterField label="Sales Type">
                  <MultiSelect items={RECORD_TYPE_OPTIONS} value={recordTypeFilter} onChange={setRecordTypeFilter}
                    placeholder="Leads & Opportunities" searchPlaceholder="Search sales types…" />
                </FilterField>
              )}
              <FilterField label="Lead Source">
                <MultiSelect items={named(LEAD_SOURCES)} value={sourceFilter} onChange={setSourceFilter}
                  placeholder="All Sources" searchPlaceholder="Search sources…" />
              </FilterField>
              <FilterField label="Country">
                <MultiSelect items={named(filterOptions.country)} value={countryFilter} onChange={setCountryFilter}
                  placeholder="All Countries" searchPlaceholder="Search countries…" />
              </FilterField>
              <FilterField label="Business Classification">
                <MultiSelect items={named(filterOptions.businessClassification)} value={classificationFilter} onChange={setClassificationFilter}
                  placeholder="All Classifications" searchPlaceholder="Search classifications…" />
              </FilterField>
              <FilterField label="Data Source">
                <MultiSelect items={named(filterOptions.dataSource)} value={dataSourceFilter} onChange={setDataSourceFilter}
                  placeholder="All Data Sources" searchPlaceholder="Search data sources…" />
              </FilterField>
              <FilterField label="Customer Need">
                <MultiSelect items={filterOptions.customerNeedProducts} value={needFilter} onChange={setNeedFilter}
                  placeholder="All Products" searchPlaceholder="Search products…" />
              </FilterField>
              <FilterField label="Tags">
                <MultiSelect items={named(filterOptions.tags)} value={tagFilter} onChange={setTagFilter}
                  placeholder="All Tags" searchPlaceholder="Search tags…" />
              </FilterField>
              <FilterField label="Customer">
                <MultiSelect items={EXISTING_OPTIONS} value={existingFilter} onChange={setExistingFilter}
                  placeholder="New & Existing" searchPlaceholder="Search…" />
              </FilterField>
              <FilterField label="Created Date">
                <RangeInputs type="date" from={createdFrom} to={createdTo} onFrom={setCreatedFrom} onTo={setCreatedTo} />
              </FilterField>
              <FilterField label="Next Follow-up">
                <RangeInputs type="date" from={followUpFrom} to={followUpTo} onFrom={setFollowUpFrom} onTo={setFollowUpTo} />
              </FilterField>
              <FilterField label="Proposal Price">
                <RangeInputs type="number" from={priceMin} to={priceMax} onFrom={setPriceMin} onTo={setPriceMax} />
              </FilterField>
            </div>
            {activeFilters > 0 && (
              <button onClick={clearFilters} className="flex items-center gap-1 text-sm text-error hover:text-error/80">
                <X className="w-3.5 h-3.5" /> Clear {activeFilters} filter{activeFilters === 1 ? '' : 's'}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Bulk actions for the selected rows */}
      {!readOnly && selected.length > 0 && (
        <div className="flex items-center gap-3 flex-wrap rounded-2xl border border-primary/30 bg-primary/5 px-4 py-3" role="region" aria-label="Bulk actions">
          <span className="text-sm font-semibold text-on-surface">{selected.length} selected</span>
          <Button size="sm" onClick={() => setBulkIds(selected)} className="gap-2">
            <Layers className="w-4 h-4" /> Bulk Edit
          </Button>
          {canManage && (
            <Button size="sm" variant="outline" onClick={() => setBulkIds(selected)} className="gap-2">
              <UserCheck className="w-4 h-4" /> Reassign
            </Button>
          )}
          {stage === 'Data' && (
            <Button size="sm" variant="outline" onClick={() => setCampaignIds(selected)} className="gap-2">
              <Send className="w-4 h-4" /> Send Email Campaign
            </Button>
          )}
          {/* Deleting is for admins and the sales manager, as on a single row. */}
          {canManage && stage === 'Data' && (
            <Button size="sm" variant="destructive" onClick={handleBulkDelete} disabled={bulkDeleting} className="gap-2">
              <Trash2 className="w-4 h-4" /> {bulkDeleting ? 'Deleting…' : allOnPage ? 'Delete All Selected' : 'Delete Selected'}
            </Button>
          )}
          <button onClick={() => setSelected([])} className="ml-auto text-sm text-on-surface-variant hover:text-on-surface flex items-center gap-1">
            <X className="w-3.5 h-3.5" /> Clear selection
          </button>
        </div>
      )}

      {/* Table */}
      <div className="bg-surface-container-lowest rounded-2xl border border-outline-variant/20 shadow-sm overflow-hidden">
        {loading ? (
          <div className="flex justify-center py-12">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary/20 border-t-primary" />
          </div>
        ) : leads.length === 0 ? (
          <div className="flex flex-col items-center py-16 text-on-surface-variant">
            <Phone className="w-10 h-10 mb-3 opacity-30" />
            <p className="font-medium">No {meta.plural.toLowerCase()} found</p>
            <p className="text-sm mt-1">
              {stage === 'Data' ? 'Import a file or add a record'
                : stage === 'Lead' ? 'Convert a completed Data record, or create a new lead'
                  : 'Convert a Lead to see it here'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-outline-variant/20 bg-surface-container/50">
                  {!readOnly && (
                    <th className="pl-4 pr-1 py-3 w-8">
                      <input
                        type="checkbox"
                        aria-label="Select all on this page"
                        className="w-4 h-4 accent-primary cursor-pointer align-middle"
                        checked={allOnPage}
                        ref={(el) => { if (el) el.indeterminate = someOnPage; }}
                        onChange={toggleAll}
                      />
                    </th>
                  )}
                  {['Customer ID', 'Company Name', 'Contact Person', 'Phone', 'Customer / Competitor', 'Entity Type', 'Sector', 'Customer Need', 'Status', 'Proposal Price',
                    // The Leads tab mixes Leads and their converted Opportunities,
                    // so it gets a Sales Type column; Data/Opportunities are single-value.
                    ...(stage === 'Lead' ? ['Sales Type'] : []),
                    'Source', 'Next Follow-up', 'Assigned To',
                    // With a single team on screen the column would be one
                    // repeated value, so it only shows for multi-team viewers.
                    ...(multiTeam ? ['Team'] : []), ''].map((h) => (
                    <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-on-surface-variant uppercase tracking-wide whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/10">
                {leads.map((lead) => (
                  <tr key={lead._id} className={`transition-colors ${selected.includes(lead._id) ? 'bg-primary/5' : 'hover:bg-surface-container/40'}`}>
                    {!readOnly && (
                      <td className="pl-4 pr-1 py-3 w-8">
                        <input
                          type="checkbox"
                          aria-label={`Select ${recordName(lead)}`}
                          className="w-4 h-4 accent-primary cursor-pointer align-middle"
                          checked={selected.includes(lead._id)}
                          onChange={() => toggleRow(lead._id)}
                        />
                      </td>
                    )}
                    <td className="px-4 py-3 whitespace-nowrap">
                      {lead.customerId ? (
                        <button
                          onClick={() => navigate(`/tele-sales/leads/${lead._id}`)}
                          className="font-mono text-xs text-on-surface-variant hover:text-primary hover:underline underline-offset-2 transition-colors cursor-pointer rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                          title={`View ${recordName(lead)}`}
                        >
                          {lead.customerId}
                        </button>
                      ) : (
                        <span className="font-mono text-xs text-on-surface-variant">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <button
                        onClick={() => navigate(`/tele-sales/leads/${lead._id}`)}
                        className="font-medium text-on-surface hover:text-primary hover:underline underline-offset-2 transition-colors text-left cursor-pointer rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                        title={`View ${recordName(lead)}`}
                      >
                        {lead.companyName || <span className="italic text-on-surface-variant">{recordName(lead)}</span>}
                      </button>
                      {lead.isExistingCustomer && (
                        <span className="ml-2 text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700" title="Existing customer">
                          Existing
                        </span>
                      )}
                      {/* Lead vs converted Opportunity now shows in the dedicated Sales Type column. */}
                    </td>
                    <td className="px-4 py-3 text-on-surface-variant whitespace-nowrap">
                      <div className="flex items-center gap-1">
                        <User className="w-3.5 h-3.5" />
                        {lead.contactPersonName || '—'}
                      </div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <PhoneLink number={lead.phonePrimary || lead.phoneSecondary} leadId={lead._id} />
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {lead.accountType
                        ? <span className={`text-xs font-medium px-2.5 py-1 rounded-full ${lead.accountType === 'Competitor' ? 'bg-error/10 text-error' : 'bg-green-500/10 text-green-700'}`}>{lead.accountType}</span>
                        : <span className="text-on-surface-variant">—</span>}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {lead.entityType
                        ? <span className="text-xs font-medium px-2.5 py-1 rounded-full bg-primary/10 text-primary">{lead.entityType}</span>
                        : <span className="text-on-surface-variant">—</span>}
                    </td>
                    <td className="px-4 py-3 text-on-surface-variant whitespace-nowrap">{lead.industrySector || '—'}</td>
                    <td className="px-4 py-3">
                      {(() => {
                        const needs = (lead.customerNeedProducts ?? []).filter((p): p is NeedProductRef => typeof p !== 'string');
                        if (needs.length === 0) return <span className="text-on-surface-variant">—</span>;
                        // Two chips keep the row short; the rest are counted and listed on hover.
                        return (
                          <div className="flex flex-wrap gap-1 max-w-[220px]" title={needs.map((p) => p.name).join(', ')}>
                            {needs.slice(0, 2).map((p) => (
                              <span key={p._id} className="text-xs font-medium px-2 py-0.5 rounded-full bg-surface-container-high text-on-surface whitespace-nowrap">{p.name}</span>
                            ))}
                            {needs.length > 2 && (
                              <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-primary/10 text-primary">+{needs.length - 2}</span>
                            )}
                          </div>
                        );
                      })()}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`text-xs font-medium px-2.5 py-1 rounded-full whitespace-nowrap ${STATUS_COLORS[lead.status] ?? 'bg-gray-100 text-gray-600'}`}>
                        {lead.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap tabular-nums">
                      {(lead.proposalValue ?? 0) > 0
                        ? <span className="font-medium text-on-surface">{formatMoney(lead.proposalValue!, lead.proposalCurrency)}</span>
                        : <span className="text-on-surface-variant">—</span>}
                    </td>
                    {stage === 'Lead' && (
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className={`text-xs font-medium px-2.5 py-1 rounded-full ${STAGE_META[stageOf(lead)].badge}`} title={STAGE_META[stageOf(lead)].hint}>
                          {STAGE_META[stageOf(lead)].label}
                        </span>
                      </td>
                    )}
                    <td className="px-4 py-3 text-on-surface-variant whitespace-nowrap">{lead.leadSource || '—'}</td>
                    <td className="px-4 py-3 text-on-surface-variant whitespace-nowrap">{formatDate(lead.nextFollowUpDate)}</td>
                    <td className="px-4 py-3 text-on-surface-variant whitespace-nowrap">
                      {(lead.assignedTo as any)?.firstName
                        ? `${(lead.assignedTo as any).firstName} ${(lead.assignedTo as any).lastName}`
                        : <span className="text-xs italic opacity-70">Unassigned</span>}
                    </td>
                    {multiTeam && (
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className="text-xs font-medium px-2.5 py-1 rounded-full bg-surface-container-high text-on-surface-variant">
                          {teamName(lead.team)}
                        </span>
                      </td>
                    )}
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1">
                        <button onClick={() => navigate(`/tele-sales/leads/${lead._id}`)}
                          className="p-1.5 rounded-lg hover:bg-surface-container text-on-surface-variant hover:text-on-surface transition-colors" title="View">
                          <Eye className="w-4 h-4" />
                        </button>
                        <button onClick={() => setEmailLead(lead)}
                          className="p-1.5 rounded-lg hover:bg-surface-container text-on-surface-variant hover:text-brand-500 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                          title={lead.email ? `Send email to ${lead.email}` : 'This lead has no email address'}
                          disabled={!lead.email}>
                          <Send className="w-4 h-4" />
                        </button>
                        {!readOnly && nextStage && stageOf(lead) === stage && !(stage === 'Lead' && lead.status === 'Closed Lost') && (
                          <button onClick={() => handleConvert(lead)}
                            className="p-1.5 rounded-lg hover:bg-primary/10 text-on-surface-variant hover:text-primary transition-colors"
                            title={stage === 'Data' ? 'Complete & convert to Lead' : 'Convert to Opportunity'}>
                            <ArrowRightCircle className="w-4 h-4" />
                          </button>
                        )}
                        {!readOnly && (
                          <button onClick={() => openEdit(lead)}
                            className="p-1.5 rounded-lg hover:bg-surface-container text-on-surface-variant hover:text-brand-500 transition-colors" title="Edit">
                            <Pencil className="w-4 h-4" />
                          </button>
                        )}
                        {/* Deleting is for admins and the sales manager. */}
                        {canManage && (
                          <button onClick={() => handleDelete(lead)}
                            className="p-1.5 rounded-lg hover:bg-error/10 text-on-surface-variant hover:text-error transition-colors" title="Delete">
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {total > 0 && (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 px-4 py-3 border-t border-outline-variant/20">
            <div className="flex items-center gap-3">
              <p className="text-sm text-on-surface-variant">
                Showing <span className="font-semibold text-on-surface">{startItem}-{endItem}</span> of{' '}
                <span className="font-semibold text-on-surface">{total.toLocaleString()}</span> results
              </p>
              <div className="flex items-center gap-1.5">
                <span className="text-xs text-on-surface-variant">Per page:</span>
                <select
                  value={itemsPerPage}
                  onChange={(e) => setItemsPerPage(Number(e.target.value))}
                  className="h-7 px-2 pr-6 rounded-lg text-xs font-semibold bg-surface-container-lowest border border-outline-variant text-on-surface focus:outline-none focus:ring-2 focus:ring-brand-500/30 cursor-pointer"
                >
                  {PAGE_SIZE_OPTIONS.map((size) => (
                    <option key={size} value={size}>{size}</option>
                  ))}
                </select>
              </div>
            </div>

            {pages > 1 && (
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => handlePageChange(page - 1)}
                  disabled={page <= 1}
                  aria-label="Previous page"
                  className="p-2 rounded-xl bg-surface-container-lowest text-on-surface-variant hover:bg-surface-container-high disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>

                {getPageNumbers().map((pageNum) => (
                  <button
                    key={pageNum}
                    onClick={() => handlePageChange(pageNum)}
                    aria-label={`Page ${pageNum}`}
                    aria-current={pageNum === page ? 'page' : undefined}
                    className={`min-w-[36px] h-9 rounded-xl text-sm font-semibold transition-colors ${
                      pageNum === page
                        ? 'bg-primary text-white'
                        : 'bg-surface-container-lowest text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface'
                    }`}
                  >
                    {pageNum}
                  </button>
                ))}

                <button
                  onClick={() => handlePageChange(page + 1)}
                  disabled={page >= pages}
                  aria-label="Next page"
                  className="p-2 rounded-xl bg-surface-container-lowest text-on-surface-variant hover:bg-surface-container-high disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Create/Edit Dialog */}
      <LeadFormModal
        open={isDialogOpen}
        lead={editingLead}
        stage={stage}
        onClose={() => setIsDialogOpen(false)}
        onSaved={reload}
      />

      <BulkEditDialog
        open={!!bulkIds}
        ids={bulkIds ?? []}
        canReassign={canManage}
        stage={stage}
        onClose={() => setBulkIds(null)}
        onDone={() => { setSelected([]); reload(); }}
      />

      {campaignIds && (
        <EmailCampaignDialog ids={campaignIds} onClose={() => setCampaignIds(null)} onStarted={() => setSelected([])} />
      )}

      {/* Data → Lead: complete the mandatory fields, then convert */}
      <LeadFormModal
        open={!!convertingLead}
        lead={convertingLead}
        convert
        onClose={() => setConvertingLead(null)}
        onSaved={reload}
      />

      {/* Import Dialog */}
      {isImportOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-surface rounded-2xl shadow-xl w-full max-w-3xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between px-6 py-5 border-b border-outline-variant/20">
              <h2 className="text-lg font-semibold text-on-surface flex items-center gap-2">
                <FileSpreadsheet className="w-5 h-5 text-brand-500" /> Import into Data
              </h2>
              <button onClick={() => setIsImportOpen(false)} className="p-2 rounded-lg hover:bg-surface-container text-on-surface-variant">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-5">
              {/* Result summary */}
              {importResult ? (
                <div className="space-y-4">
                  <div className="flex flex-col items-center text-center py-4">
                    {importResult.inserted > 0 ? (
                      <CheckCircle2 className="w-12 h-12 text-emerald-500 mb-2" />
                    ) : (
                      <AlertTriangle className="w-12 h-12 text-amber-500 mb-2" />
                    )}
                    <p className="text-lg font-semibold text-on-surface">{importResult.message}</p>
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    <div className="bg-emerald-50 rounded-xl p-4 text-center">
                      <p className="text-2xl font-bold text-emerald-700">{importResult.inserted}</p>
                      <p className="text-xs text-emerald-600 mt-1">Imported</p>
                    </div>
                    <div className="bg-amber-50 rounded-xl p-4 text-center">
                      <p className="text-2xl font-bold text-amber-700">{importResult.duplicates}</p>
                      <p className="text-xs text-amber-600 mt-1">Duplicates</p>
                    </div>
                    <div className="bg-gray-50 rounded-xl p-4 text-center">
                      <p className="text-2xl font-bold text-gray-700">{importResult.skipped}</p>
                      <p className="text-xs text-gray-500 mt-1">Skipped</p>
                    </div>
                  </div>
                  {importResult.errors.length > 0 && (
                    <div className="border border-outline-variant/20 rounded-xl overflow-hidden">
                      <p className="px-4 py-2 text-xs font-semibold text-on-surface-variant uppercase tracking-wide bg-surface-container/50">
                        Issues ({importResult.errors.length})
                      </p>
                      <div className="max-h-48 overflow-y-auto divide-y divide-outline-variant/10">
                        {importResult.errors.slice(0, 100).map((err, i) => (
                          <div key={i} className="px-4 py-2 text-sm flex items-center gap-2">
                            <span className="text-on-surface-variant w-16 flex-shrink-0">Row {err.row ?? '—'}</span>
                            <span className={err.duplicate ? 'text-amber-600' : 'text-error'}>{err.reason}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  <div className="flex justify-end gap-3 pt-2 border-t border-outline-variant/20">
                    <Button variant="outline" onClick={openImport}>Import Another</Button>
                    <Button onClick={() => setIsImportOpen(false)}>Done</Button>
                  </div>
                </div>
              ) : (
                <>
                  {/* File picker */}
                  <div>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".xlsx,.xls,.csv,.md,.markdown,.txt"
                      onChange={onFileInput}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="w-full border-2 border-dashed border-outline-variant rounded-2xl py-8 flex flex-col items-center gap-2 hover:border-brand-400 hover:bg-surface-container/40 transition-colors"
                    >
                      <Upload className="w-8 h-8 text-on-surface-variant" />
                      <p className="text-sm font-medium text-on-surface">{fileName || 'Click to choose a file'}</p>
                      <p className="text-xs text-on-surface-variant">Excel (.xlsx, .xls), CSV, or Markdown table (.md)</p>
                    </button>
                  </div>

                  {parsing && (
                    <div className="flex items-center justify-center gap-2 text-sm text-on-surface-variant py-2">
                      <div className="h-4 w-4 animate-spin rounded-full border-2 border-primary/20 border-t-primary" />
                      Parsing file…
                    </div>
                  )}

                  {parsed && parsed.rows.length > 0 && (
                    <>
                      {/* Detected column mapping */}
                      <div>
                        <p className="text-xs font-semibold text-on-surface-variant uppercase tracking-wide mb-2">Detected Columns</p>
                        <div className="flex flex-wrap gap-2">
                          {parsed.headers.map((h, i) => (
                            <span
                              key={`${h}-${i}`}
                              className={`text-xs px-2.5 py-1 rounded-full border ${parsed.mapping[i] ? 'bg-brand-50 text-brand-700 border-brand-200' : 'bg-gray-50 text-gray-400 border-gray-200 line-through'}`}
                              title={parsed.mapping[i] ? `Mapped to ${FIELD_LABELS[parsed.mapping[i]!]}` : 'Ignored'}
                            >
                              {h || '(blank)'}{parsed.mapping[i] ? ` → ${FIELD_LABELS[parsed.mapping[i]!]}` : ''}
                            </span>
                          ))}
                        </div>
                      </div>

                      {/* Preview */}
                      <div>
                        <p className="text-xs font-semibold text-on-surface-variant uppercase tracking-wide mb-2">
                          Preview — {parsed.rows.length} record{parsed.rows.length === 1 ? '' : 's'} ready (they land in Data; nothing is mandatory)
                          {parsed.skippedEmpty > 0 && `, ${parsed.skippedEmpty} empty row(s) skipped`}
                        </p>
                        <div className="border border-outline-variant/20 rounded-xl overflow-x-auto max-h-56 overflow-y-auto">
                          <table className="w-full text-sm">
                            <thead className="sticky top-0 bg-surface-container">
                              <tr className="border-b border-outline-variant/20">
                                {['Contact', 'Company', 'Phone', 'Email', 'Job Title'].map((h) => (
                                  <th key={h} className="px-3 py-2 text-left text-xs font-semibold text-on-surface-variant whitespace-nowrap">{h}</th>
                                ))}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-outline-variant/10">
                              {parsed.rows.slice(0, 50).map((r, i) => (
                                <tr key={i}>
                                  <td className="px-3 py-1.5 text-on-surface whitespace-nowrap">{r.contactPersonName || '—'}</td>
                                  <td className="px-3 py-1.5 text-on-surface-variant whitespace-nowrap">{r.companyName || (r.contactPersonName ? <span className="italic opacity-50">= contact</span> : '—')}</td>
                                  <td className="px-3 py-1.5 text-on-surface-variant whitespace-nowrap">{[r.phonePrimary, r.phoneSecondary, r.phoneOther].filter(Boolean).join(', ') || '—'}</td>
                                  <td className="px-3 py-1.5 text-on-surface-variant whitespace-nowrap">{r.email || '—'}</td>
                                  <td className="px-3 py-1.5 text-on-surface-variant whitespace-nowrap">{r.jobTitle || '—'}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                        {parsed.rows.length > 50 && (
                          <p className="text-xs text-on-surface-variant mt-1">Showing first 50 of {parsed.rows.length} rows.</p>
                        )}
                      </div>

                      {/* Options */}
                      <div className="grid grid-cols-2 gap-3">
                        {/* Imported rows are raw Data: they always start in "No
                            Action" (the API enforces it), so there is no status to pick. */}
                        <div>
                          <label className="text-sm font-medium text-on-surface mb-1 block">Lead Source</label>
                          <select value={importSource} onChange={(e) => setImportSource(e.target.value)}
                            className="w-full px-3 py-2 rounded-xl border border-outline-variant bg-surface text-sm text-on-surface focus:outline-none focus:ring-2 focus:ring-primary/30">
                            <option value="">None</option>
                            {LEAD_SOURCES.map((s) => <option key={s} value={s}>{s}</option>)}
                          </select>
                        </div>
                        {/* Super admins import into any team and must say which; a
                            multi-team employee picks one of theirs (home team
                            preselected); everyone else's batch lands in their own. */}
                        {multiTeam && (
                          <div className="col-span-2">
                            <label className="text-sm font-medium text-on-surface mb-1 block">Import Into Team *</label>
                            <select value={importTeam} onChange={(e) => { setImportTeam(e.target.value); setImportAssignedTo(''); }}
                              className="w-full px-3 py-2 rounded-xl border border-outline-variant bg-surface text-sm text-on-surface focus:outline-none focus:ring-2 focus:ring-primary/30">
                              <option value="">Select a team</option>
                              {(crossTeam ? teams.filter((t) => t.isActive) : myTeams).map((t) => (
                                <option key={t._id} value={t._id}>{t.name}</option>
                              ))}
                            </select>
                            <p className="text-xs text-on-surface-variant mt-1">
                              Only this team will see the imported leads.
                            </p>
                          </div>
                        )}
                        {canManage && (
                          <div className="col-span-2">
                            <label className="text-sm font-medium text-on-surface mb-1 block">Assign All To</label>
                            <select value={importAssignedTo} onChange={(e) => setImportAssignedTo(e.target.value)}
                              disabled={!importTargetTeam}
                              className="w-full px-3 py-2 rounded-xl border border-outline-variant bg-surface text-sm text-on-surface focus:outline-none focus:ring-2 focus:ring-primary/30 disabled:opacity-60">
                              <option value="">
                                {!importTargetTeam ? 'Choose the team first' : importAgentsLoading ? 'Loading…' : 'Unassigned — leave in the team pool'}
                              </option>
                              {importAgents.map((a) => (
                                <option key={a._id} value={a._id}>{a.firstName} {a.lastName}</option>
                              ))}
                            </select>
                            <p className="text-xs text-on-surface-variant mt-1">Only employees of the team the records land in.</p>
                          </div>
                        )}
                        {!canManage && (
                          <p className="col-span-2 text-xs text-on-surface-variant">
                            The imported leads are assigned to you.
                          </p>
                        )}
                        <div className="col-span-2 flex items-start gap-3">
                          <input type="checkbox" id="skipDup" checked={skipDuplicates} onChange={(e) => setSkipDuplicates(e.target.checked)} className="w-4 h-4 mt-0.5" />
                          <label htmlFor="skipDup" className="text-sm text-on-surface">
                            Skip duplicates (by phone number)
                            <span className="block text-xs text-on-surface-variant mt-0.5">
                              Checked within this team only — another team holding the same number will not block the import.
                            </span>
                          </label>
                        </div>
                      </div>
                    </>
                  )}

                  {/* Actions */}
                  <div className="flex justify-end gap-3 pt-2 border-t border-outline-variant/20">
                    <Button variant="outline" onClick={() => setIsImportOpen(false)}>Cancel</Button>
                    <Button
                      onClick={handleImport}
                      // A super admin has no home team to fall back on, so the
                      // batch would have nowhere to land.
                      disabled={!parsed || parsed.rows.length === 0 || importing || (multiTeam && !importTeam)}
                      title={multiTeam && !importTeam ? 'Choose which team these leads belong to' : undefined}
                    >
                      {importing ? 'Importing…' : parsed?.rows.length ? `Import ${parsed.rows.length} Record${parsed.rows.length === 1 ? '' : 's'}` : 'Import'}
                    </Button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Gmail-style compose window, opened from a row's send action */}
      {emailLead && (
        <GmailCompose
          key={emailLead._id}
          leadId={emailLead._id}
          open
          onClose={() => setEmailLead(null)}
          defaultTo={emailLead.email ? [emailLead.email] : []}
          contextLabel={emailLead.contactPersonName || recordName(emailLead)}
        />
      )}

      {/* Blank compose, opened from the toolbar — not tied to any lead */}
      {composeOpen && (
        <GmailCompose
          open
          onClose={() => setComposeOpen(false)}
        />
      )}

      <StatusRulesModal open={statusRulesOpen} onClose={() => setStatusRulesOpen(false)} />
    </div>
  );
}

function FilterField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0 space-y-1">
      <span className="text-xs font-medium text-on-surface-variant">{label}</span>
      {children}
    </div>
  );
}

/** A from–to pair (dates or numbers); an empty side leaves that end open. */
function RangeInputs({ type, from, to, onFrom, onTo }: {
  type: 'date' | 'number';
  from: string;
  to: string;
  onFrom: (v: string) => void;
  onTo: (v: string) => void;
}) {
  const extra = type === 'number' ? { min: 0, inputMode: 'decimal' as const } : {};
  return (
    <div className="flex items-center gap-1.5">
      <Input type={type} value={from} onChange={(e) => onFrom(e.target.value)} placeholder="From" aria-label="From" className="h-9 min-w-0 px-2 text-xs" {...extra} />
      <span className="text-xs text-on-surface-variant">–</span>
      <Input type={type} value={to} onChange={(e) => onTo(e.target.value)} placeholder="To" aria-label="To" className="h-9 min-w-0 px-2 text-xs" {...extra} />
    </div>
  );
}
