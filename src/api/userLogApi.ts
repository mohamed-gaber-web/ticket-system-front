import api from './axiosConfig';

export interface UserLogChange {
  field: string;
  from: string;
  to: string;
}

export type UserLogAction = 'create' | 'update' | 'delete' | 'login' | 'logout' | 'visit';

export interface UserLogEntry {
  _id: string;
  user: string;
  userName: string;
  userEmail: string;
  module: string;
  action: UserLogAction;
  summary: string;
  changes: UserLogChange[];
  ticket: string | null;
  ticketNumber: string;
  /** The ticket's total logged hours after this change */
  durationHours: number | null;
  /** Hours added by this action (Log time) */
  hoursLogged: number | null;
  method: string;
  path: string;
  createdAt: string;
}

export interface UserLogQuery {
  page?: number;
  limit?: number;
  user?: string[];
  module?: string[];
  action?: string[];
  ticket?: string;
  search?: string;
  from?: string;
  to?: string;
}

export interface UserLogPage {
  data: UserLogEntry[];
  pagination: { page: number; limit: number; total: number; pages: number };
}

export interface UserLogFilters {
  /** Every employee (plus former ones still in the log) */
  users: { _id: string; name: string; email: string; active?: boolean; lastActivity?: string | null }[];
  modules: string[];
}

const toParams = (q: UserLogQuery) => {
  const p: Record<string, string | number> = {};
  if (q.page) p.page = q.page;
  if (q.limit) p.limit = q.limit;
  if (q.user?.length) p.user = q.user.join(',');
  if (q.module?.length) p.module = q.module.join(',');
  if (q.action?.length) p.action = q.action.join(',');
  if (q.ticket?.trim()) p.ticket = q.ticket.trim();
  if (q.search?.trim()) p.search = q.search.trim();
  if (q.from) p.from = q.from;
  if (q.to) p.to = q.to;
  return p;
};

/** Employees only — the API refuses customers. */
export const getUserLogs = async (q: UserLogQuery): Promise<UserLogPage> => {
  const { data } = await api.get('/user-logs', { params: toParams(q), headers: { 'Cache-Control': 'no-cache' } });
  return { data: data.data ?? [], pagination: data.pagination };
};

export const getUserLogFilters = async (): Promise<UserLogFilters> => {
  const { data } = await api.get('/user-logs/filters');
  return data.data ?? { users: [], modules: [] };
};
