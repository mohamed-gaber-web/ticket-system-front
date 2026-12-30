import type { EmailAttachment, EmailSendAs } from './teleSales.types';

export type CampaignStatus = 'sending' | 'completed' | 'stopped';
export type CampaignRecipientStatus = 'pending' | 'sending' | 'sent' | 'failed' | 'skipped' | 'cancelled';

/** The message and the ticked records — sent to the preview and to the start call. */
export interface CampaignInput {
  ids: string[];
  /** May hold placeholders ({{lead.firstName}}), filled in per record by the API. */
  subject: string;
  message: string;
  templateId?: string;
  /** Sales document to attach; also fills the {{document.…}} placeholders. */
  documentId?: string;
  attachments?: EmailAttachment[];
  sendAs: EmailSendAs;
}

export interface CampaignPreview {
  total: number;
  ready: number;
  skipped: { key: string; reason: string; count: number }[];
  /** Placeholders with no value, and on how many recipients. */
  missing: { key: string; count: number }[];
  /** Recipients who already got the same template. */
  alreadySent: number;
  minutes: number;
  /** The message as the first recipient sees it; null when nobody can be emailed. */
  sample: { name: string; email: string; subject: string; body: string } | null;
}

export interface LeadCampaign {
  _id: string;
  subject: string;
  templateName?: string;
  sendAs: EmailSendAs;
  status: CampaignStatus;
  stopReason?: string;
  createdByName?: string;
  createdAt: string;
  finishedAt?: string | null;
  counts: Record<CampaignRecipientStatus, number>;
}

export interface CampaignRecipient {
  _id: string;
  lead: string;
  name?: string;
  email?: string;
  status: CampaignRecipientStatus;
  reason?: string;
  sentAt?: string;
}

export interface LeadCampaignDetail extends LeadCampaign {
  recipients: CampaignRecipient[];
}
