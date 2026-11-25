/** What a person last did to a ticket. Keep in step with TICKET_ACTIVITY_TYPES in the backend's Ticket model. */
export type TicketActivityType =
  | 'created'
  | 'edited'
  | 'status_change'
  | 'assignment'
  | 'accepted'
  | 'feedback'
  | 'sub_ticket'
  | 'comment'
  | 'attachment';

// Import reference types for new properties
import type { Environment } from './environment.types';
import type { CustomizedSolution } from './customizedSolution.types';
import type { Department } from './department.types';
import type { ProductType } from './productType.types';
import type { ServiceType } from './serviceType.types';
import type { Module } from './module.types';
import type { Source } from './source.types';

export interface Customer {
  _id: string;
  companyName: string;
  email: string;
  contactPerson?: string;
  /** Populated on the single-ticket view. */
  phone?: string;
}

export interface Category {
  _id: string;
  name: string;
  description: string;
}

export interface SLA {
  _id: string;
  name: string;
  responseTime: number;
  resolutionTime: number;
}

export interface Team {
  _id: string;
  teamName: string;
  department: string;
  specialization: string;
}

export interface Consultant {
  _id: string;
  firstName: string;
  lastName: string;
  email: string;
}

export interface TicketComment {
  _id: string;
  ticket: string;
  user: string;
  userType: 'customer' | 'consultant' | 'team_member';
  content: string;
  createdAt: string;
}

export interface TicketAttachment {
  _id: string;
  ticket: string;
  fileName: string;
  fileType: string;
  fileSize: number;
  url: string;
  uploadedAt: string;
}

export interface TicketStatusHistory {
  _id: string;
  ticket: string;
  status: 'new' | 'assigned' | 'in_progress' | 'resolved' | 'closed' | 'customer_pending' | 'reopened' | 'delivered' | 'tested' | 'not_related' | 'on_hold' | 'cancelled';
  changedAt: string;
  changedBy: string | Consultant;
}

export interface TicketAssignment {
  _id: string;
  ticket: string;
  assignedTo: string;
  assignedAt: string;
  assignedBy: string;
}

/** Kind of ticket. Missing on older documents = "customer". Keep in step with the backend's TICKET_TYPES. */
export type TicketType = 'customer' | 'internal' | 'rnd';

/** The employee who asked for an Internal / R&D ticket (populated like assignedBy). */
export interface TicketRequester {
  _id: string;
  firstName: string;
  lastName: string;
  email?: string;
  fullName?: string;
}

export interface Ticket {
  _id: string;
  ticketNumber: string;
  /** Absent for Internal / R&D tickets. */
  customer?: string | Customer | null;
  ticketType?: TicketType;
  requestedBy?: string | TicketRequester | null;
  subject: string;
  description: string;
  category: string | Category;
  priority: 'low' | 'medium' | 'high' | 'critical';
  priorityNumber?: number | null;
  status: 'new' | 'assigned' | 'in_progress' | 'resolved' | 'closed' | 'customer_pending' | 'reopened' | 'delivered' | 'tested' | 'not_related' | 'on_hold' | 'cancelled';
  notifyEmails?: string[];
  sla?: string | SLA;
  assignedTeam?: string | Team;
  assignedBy?: string | Consultant;

  // NEW PROPERTIES - Reference fields for better categorization
  environment?: string | Environment;
  feature?: string | CustomizedSolution;
  department?: string | Department;
  productType?: string | ProductType;
  serviceType?: string | ServiceType;
  scope?: string[] | Module[];
  source?: string | Source;
  // END NEW PROPERTIES

  createdByType?: 'customer' | 'consultant';
  createdByConsultant?: string | Consultant;
  acceptedBy?: string | Consultant; // Consultant who accepted the ticket
  acceptedAt?: string; // When the ticket was accepted
  firstResponseAt?: string;
  resolvedAt?: string;
  closedAt?: string;
  deliveredAt?: string; // When the ticket was delivered
  /** When a person last acted on the ticket, and how (older tickets: absent — see lastActivityOf). */
  lastActivityAt?: string;
  lastActivityType?: TicketActivityType;
  // Actor tracking — who last updated / resolved / closed the ticket
  updatedBy?: string | Consultant;
  /** While status is customer_pending: the customer user the ticket waits on. */
  pendingOn?: string | Customer | null;
  pendingSince?: string | null;
  pendingBy?: string | Consultant | null;
  resolvedBy?: string | Consultant;
  closedBy?: string | Consultant;
  slaDueDate?: string;
  isSlaBreached: boolean;
  customerRating?: number;
  customerFeedback?: string;
  // Time tracking fields
  startDate?: string;
  estimationStartDate?: string;
  deliveryEstimationDate?: string;
  estimationDays?: number;
  // Consultant-only planning fields
  internalDeliveryDate?: string;
  scheduledWeek?: number;
  durationHours?: number;
  adminPoints?: number | null;
  // Sub-ticket fields
  parentTicket?: string | Ticket;
  isSubTicket: boolean;
  subTickets?: Ticket[];
  createdAt: string;
  updatedAt: string;
  comments?: TicketComment[];
  attachments?: TicketAttachment[];
  statusHistory?: TicketStatusHistory[];
  assignments?: TicketAssignment[];
}

export interface CreateTicketData {
  ticketNumber: string;
  /** Required for Customer tickets only. */
  customer?: string;
  ticketType?: TicketType;
  /** Employee id — Internal / R&D tickets. */
  requestedBy?: string;
  subject: string;
  description: string;
  category: string;
  priority: 'low' | 'medium' | 'high' | 'critical';
  priorityNumber?: number | null;
  startDate?: string;
  deliveryEstimationDate?: string;
  notifyEmails?: string[];
  // New optional properties
  environment?: string;
  feature?: string;
  department?: string;
  productType?: string;
  serviceType?: string;
  scope?: string[];
  source?: string;
  // Consultant-only planning fields
  internalDeliveryDate?: string;
  scheduledWeek?: number;
  durationHours?: number;
  // Manual date overrides
  createdAt?: string;
  resolvedAt?: string;
  closedAt?: string;
  deliveredAt?: string;
}

export interface CreateSubTicketData {
  subject: string;
  description: string;
  priority: 'low' | 'medium' | 'high' | 'critical';
  category?: string;
  assignedTeam?: string;
  assignedBy?: string;
  createdByConsultant?: string;
  notifyEmails?: string[];
  scope?: string[];
  department?: string;
  // Consultant-only planning fields (mirrors the main ticket form)
  deliveryEstimationDate?: string;
  internalDeliveryDate?: string;
  scheduledWeek?: number;
  durationHours?: number;
}

export interface SubTicketsQueryParams {
  page?: number;
  limit?: number;
  status?: string;
  priority?: string;
}

export interface SubTicketsResponse {
  success: boolean;
  count: number;
  total: number;
  page: number;
  pages: number;
  parentTicket: {
    id: string;
    ticketNumber: string;
    subject: string;
  };
  data: Ticket[];
}

export interface UpdateTicketData {
  /** With status customer_pending: which customer user the ticket waits on. */
  pendingOn?: string | null;
  subject?: string;
  description?: string;
  customer?: string | null;
  ticketType?: TicketType;
  requestedBy?: string | null;
  category?: string;
  priority?: 'low' | 'medium' | 'high' | 'critical';
  priorityNumber?: number | null;
  status?: 'new' | 'assigned' | 'in_progress' | 'resolved' | 'closed' | 'customer_pending' | 'reopened' | 'delivered' | 'tested' | 'not_related' | 'on_hold' | 'cancelled';
  sla?: string;
  assignedTeam?: string;
  assignedBy?: string;
  customerRating?: number;
  customerFeedback?: string;
  startDate?: string;
  deliveryEstimationDate?: string;
  // New optional properties
  environment?: string;
  feature?: string;
  department?: string;
  productType?: string;
  serviceType?: string;
  scope?: string[];
  source?: string;
  // Consultant-only planning fields
  internalDeliveryDate?: string;
  scheduledWeek?: number;
  durationHours?: number;
  // Manual date overrides
  createdAt?: string;
  resolvedAt?: string;
  closedAt?: string;
  deliveredAt?: string;
}

export interface TicketQueryParams {
  status?: string;
  priority?: string;
  customer?: string;
  assignedTeam?: string;
  page?: number;
  limit?: number;
  search?: string;
  // New filter parameters
  environment?: string;
  feature?: string;
  department?: string;
  productType?: string;
  serviceType?: string;
  scope?: string;
  source?: string;
  // Advanced search filters
  startDate?: string;
  createdDateFrom?: string;
  createdDateTo?: string;
  closedDateFrom?: string;
  closedDateTo?: string;
  acceptedBy?: string;
  assignedConsultant?: string;
  customerName?: string;
  companyName?: string;
  /** customer | internal | rnd — the per-type list/dashboard split. */
  ticketType?: TicketType;
  includeSubTickets?: boolean;
  excludeServiceType?: string;
  excludeCategory?: string;
  category?: string;
  resolvedDateFrom?: string;
  resolvedDateTo?: string;
  deliveryDateFrom?: string;
  deliveryDateTo?: string;
  acceptedDateFrom?: string;
  acceptedDateTo?: string;
  updatedDateFrom?: string;
  updatedDateTo?: string;
  scheduledWeek?: string | number;
}

/** GET/PUT /api/ticket-settings — who may see R&D tickets. Employees only. */
export interface TicketSettings {
  rndDepartment: { _id: string; name: string } | null;
  /** Whether the caller may see R&D tickets (admin, or in the R&D department). */
  canSeeRnd: boolean;
  /** Ticketing Setup › Status Flow (null = every move allowed, no form). */
  statusFlow?: import('@/lib/ticketStatusFlow').StatusFlow | null;
  /** Admins may move a ticket to any status. */
  bypassStatusOrder?: boolean;
}

export interface UpdateTicketSettingsData {
  rndDepartment: string | null;
}

export interface TicketResponse {
  success: boolean;
  message?: string;
  data: Ticket;
}

export interface TicketsResponse {
  success: boolean;
  count: number;
  total: number;
  page: number;
  pages: number;
  data: Ticket[];
}
