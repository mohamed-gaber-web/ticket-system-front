import { Fragment, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, ChevronRight, History, Loader2, RotateCw, Search, X } from 'lucide-react';
import { MultiSelect } from '@/components/ui/multi-select';
import { Button } from '@/components/ui/button';
import {
  getUserLogFilters,
  getUserLogs,
  type UserLogEntry,
  type UserLogFilters,
  type UserLogPage,
} from '@/api/userLogApi';

const PAGE_SIZE = 50;

const ACTIONS = [
  { _id: 'create', name: 'Created' },
  { _id: 'update', name: 'Updated' },
  { _id: 'delete', name: 'Deleted' },
  { _id: 'login', name: 'Sign in' },
  { _id: 'logout', name: 'Sign out' },
  { _id: 'visit', name: 'Opened the system' },
];

const ACTION_STYLE: Record<string, string> = {
  create: 'bg-green-100 text-green-700',
  update: 'bg-blue-100 text-blue-700',
  delete: 'bg-red-100 text-red-700',
  login: 'bg-surface-container text-on-surface-variant',
  logout: 'bg-surface-container text-on-surface-variant',
  visit: 'bg-surface-container text-on-surface-variant',
};

const dayFmt = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
const timeFmt = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });

const hours = (h: number | null | undefined) =>
  h == null ? null : `${Number.isInteger(h) ? h : h.toFixed(2).replace(/0+$/, '')}h`;

/**
 * User Log — every change an employee made (who, when, what, which ticket and
 * the ticket's duration). Admins and managers only; customers never see it.
 */
export default function UserLogPage() {
  const [filters, setFilters] = useState<UserLogFilters>({ users: [], modules: [] });
  const [users, setUsers] = useState<string[]>([]);
  const [modules, setModules] = useState<string[]>([]);
  const [actions, setActions] = useState<string[]>([]);
  const [ticket, setTicket] = useState('');
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<UserLogPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [reload, setReload] = useState(0);

  // Typed filters wait a moment so every keystroke isn't a request
  const [typed, setTyped] = useState({ ticket: '', search: '' });
  useEffect(() => {
    const t = setTimeout(() => setTyped({ ticket, search }), 350);
    return () => clearTimeout(t);
  }, [ticket, search]);

  useEffect(() => {
    getUserLogFilters().then(setFilters).catch(() => undefined);
  }, []);

  useEffect(() => setPage(1), [users, modules, actions, typed, from, to]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    getUserLogs({ page, limit: PAGE_SIZE, user: users, module: modules, action: actions, ticket: typed.ticket, search: typed.search, from, to })
      .then((r) => alive && setResult(r))
      .catch((e) => alive && setError(e?.response?.data?.message || 'Could not load the user log'))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [page, users, modules, actions, typed, from, to, reload]);

  // Every employee is listed; the hint says who has no activity yet or is inactive
  const userItems = useMemo(
    () =>
      filters.users.map((u) => {
        const hint = u.active === false ? ' (inactive)' : u.lastActivity === null ? ' (no activity yet)' : '';
        return { _id: u._id, name: `${u.name || u.email}${hint}` };
      }),
    [filters.users],
  );
  const moduleItems = useMemo(() => filters.modules.map((m) => ({ _id: m, name: m })), [filters.modules]);

  const hasFilters = users.length || modules.length || actions.length || ticket || search || from || to;
  const clear = () => {
    setUsers([]);
    setModules([]);
    setActions([]);
    setTicket('');
    setSearch('');
    setFrom('');
    setTo('');
  };

  const toggle = (id: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const rows = result?.data ?? [];
  const pagination = result?.pagination;

  return (
    <div className="p-4 md:p-8 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="display-sm text-on-surface flex items-center gap-2">
            <History className="w-6 h-6" /> User Log
          </h1>
          <p className="text-on-surface-variant mt-1">Every change made by employees — who, when, what changed, the ticket and its duration — plus sign-ins and the first time each day they open the system</p>
        </div>
        <Button variant="outline" onClick={() => setReload((n) => n + 1)} disabled={loading}>
          <RotateCw className={`w-4 h-4 mr-2 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </Button>
      </div>

      {/* Filters */}
      <div className="rounded-2xl bg-surface-container-lowest border border-outline-variant/30 p-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <FilterBox label="User">
          <MultiSelect items={userItems} value={users} onChange={setUsers} placeholder="All users" searchPlaceholder="Search users…" />
        </FilterBox>
        <FilterBox label="Module">
          <MultiSelect items={moduleItems} value={modules} onChange={setModules} placeholder="All modules" />
        </FilterBox>
        <FilterBox label="Action">
          <MultiSelect items={ACTIONS} value={actions} onChange={setActions} placeholder="All actions" />
        </FilterBox>
        <FilterBox label="Ticket number">
          <input
            value={ticket}
            onChange={(e) => setTicket(e.target.value)}
            placeholder="e.g. MIN-2026-00202"
            className="w-full h-10 px-3 rounded-lg border border-outline-variant bg-surface text-sm text-on-surface focus:outline-none focus:ring-2 focus:ring-primary/30"
          />
        </FilterBox>
        <FilterBox label="From">
          <input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)}
            className="w-full h-10 px-3 rounded-lg border border-outline-variant bg-surface text-sm text-on-surface focus:outline-none focus:ring-2 focus:ring-primary/30" />
        </FilterBox>
        <FilterBox label="To">
          <input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)}
            className="w-full h-10 px-3 rounded-lg border border-outline-variant bg-surface text-sm text-on-surface focus:outline-none focus:ring-2 focus:ring-primary/30" />
        </FilterBox>
        <FilterBox label="Search" className="sm:col-span-2">
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-variant" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search what changed, user or ticket…"
              className="w-full h-10 pl-9 pr-3 rounded-lg border border-outline-variant bg-surface text-sm text-on-surface focus:outline-none focus:ring-2 focus:ring-primary/30"
            />
          </div>
        </FilterBox>
        {hasFilters ? (
          <div className="sm:col-span-2 lg:col-span-4 flex justify-end">
            <button onClick={clear} className="inline-flex items-center gap-1 text-sm text-primary hover:underline">
              <X className="w-3.5 h-3.5" /> Clear filters
            </button>
          </div>
        ) : null}
      </div>

      {/* Table */}
      <div className="rounded-2xl bg-surface-container-lowest border border-outline-variant/30 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-surface-container-low text-left text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant">
              <tr>
                <th className="px-2 py-3 w-8" />
                <th className="px-4 py-3">User</th>
                <th className="px-4 py-3">Day</th>
                <th className="px-4 py-3">Module</th>
                <th className="px-4 py-3">What changed</th>
                <th className="px-4 py-3">Ticket</th>
                <th className="px-4 py-3 text-right">Duration</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant/20">
              {loading && !rows.length ? (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center text-on-surface-variant">
                    <Loader2 className="w-5 h-5 animate-spin inline mr-2" /> Loading…
                  </td>
                </tr>
              ) : error ? (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center text-red-600">{error}</td>
                </tr>
              ) : !rows.length ? (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center text-on-surface-variant">No changes logged{hasFilters ? ' for these filters' : ' yet'}.</td>
                </tr>
              ) : (
                rows.map((r) => <LogRow key={r._id} row={r} open={open.has(r._id)} onToggle={() => toggle(r._id)} />)
              )}
            </tbody>
          </table>
        </div>

        {pagination && pagination.total > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-t border-outline-variant/20 text-sm text-on-surface-variant">
            <span>
              {(pagination.page - 1) * pagination.limit + 1}–{Math.min(pagination.page * pagination.limit, pagination.total)} of {pagination.total}
            </span>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" disabled={page <= 1 || loading} onClick={() => setPage((p) => p - 1)}>Previous</Button>
              <Button variant="outline" size="sm" disabled={page >= pagination.pages || loading} onClick={() => setPage((p) => p + 1)}>Next</Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function FilterBox({ label, className = '', children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={`min-w-0 ${className}`}>
      <span className="block text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant mb-1">{label}</span>
      {children}
    </div>
  );
}

function LogRow({ row, open, onToggle }: { row: UserLogEntry; open: boolean; onToggle: () => void }) {
  const at = new Date(row.createdAt);
  const hasDetails = row.changes.length > 0;
  const preview = row.changes
    .slice(0, 2)
    .map((c) => (c.from ? `${c.field}: ${c.from} → ${c.to || '—'}` : c.to ? `${c.field}: ${c.to}` : c.field))
    .join(' · ');

  return (
    <Fragment>
      <tr className={`align-top hover:bg-surface-container-low/50 ${hasDetails ? 'cursor-pointer' : ''}`} onClick={hasDetails ? onToggle : undefined}>
        <td className="px-2 py-3 w-8 text-on-surface-variant">
          {hasDetails ? open ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" /> : null}
        </td>
        <td className="px-4 py-3">
          <p className="font-medium text-on-surface whitespace-nowrap">{row.userName || row.userEmail}</p>
          {row.userName && row.userEmail ? <p className="text-xs text-on-surface-variant">{row.userEmail}</p> : null}
        </td>
        <td className="px-4 py-3 whitespace-nowrap">
          <p className="text-on-surface">{dayFmt.format(at)}</p>
          <p className="text-xs text-on-surface-variant">{timeFmt.format(at)}</p>
        </td>
        <td className="px-4 py-3">
          <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-surface-container text-on-surface-variant text-xs font-medium whitespace-nowrap">{row.module}</span>
        </td>
        <td className="px-4 py-3 min-w-[260px]">
          <div className="flex items-center gap-2">
            <span className={`inline-flex px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${ACTION_STYLE[row.action] ?? ACTION_STYLE.update}`}>{row.action}</span>
            <span className="text-on-surface">{row.summary}</span>
          </div>
          {preview && !open ? <p className="text-xs text-on-surface-variant mt-1 line-clamp-1">{preview}{row.changes.length > 2 ? ` · +${row.changes.length - 2} more` : ''}</p> : null}
        </td>
        <td className="px-4 py-3 whitespace-nowrap">
          {row.ticketNumber ? (
            row.ticket ? (
              <Link to={`/tickets/view/${row.ticket}`} onClick={(e) => e.stopPropagation()} className="font-mono text-xs font-semibold text-primary hover:underline">
                {row.ticketNumber}
              </Link>
            ) : (
              <span className="font-mono text-xs font-semibold text-on-surface">{row.ticketNumber}</span>
            )
          ) : (
            <span className="text-on-surface-variant/40">&mdash;</span>
          )}
        </td>
        <td className="px-4 py-3 text-right whitespace-nowrap">
          {row.durationHours != null || row.hoursLogged != null ? (
            <>
              {row.hoursLogged != null ? <p className="text-xs font-semibold text-green-700">+{hours(row.hoursLogged)}</p> : null}
              {row.durationHours != null ? <p className="text-on-surface" title="Ticket total duration">{hours(row.durationHours)}</p> : null}
            </>
          ) : (
            <span className="text-on-surface-variant/40">&mdash;</span>
          )}
        </td>
      </tr>
      {open && hasDetails ? (
        <tr className="bg-surface-container-low/40">
          <td />
          <td colSpan={6} className="px-4 pb-4 pt-1">
            <table className="w-full text-xs">
              <thead className="text-on-surface-variant">
                <tr>
                  <th className="text-left font-semibold py-1 pr-4 w-48">Field</th>
                  <th className="text-left font-semibold py-1 pr-4">Before</th>
                  <th className="text-left font-semibold py-1">After</th>
                </tr>
              </thead>
              <tbody>
                {row.changes.map((c, i) => (
                  <tr key={i} className="border-t border-outline-variant/20">
                    <td className="py-1.5 pr-4 font-medium text-on-surface">{c.field}</td>
                    <td className="py-1.5 pr-4 text-red-700 break-words">{c.from || <span className="text-on-surface-variant/40">—</span>}</td>
                    <td className="py-1.5 text-green-700 break-words">{c.to || <span className="text-on-surface-variant/40">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </td>
        </tr>
      ) : null}
    </Fragment>
  );
}
