import api from './axiosConfig';
import type { CampaignInput, CampaignPreview, LeadCampaign, LeadCampaignDetail } from '@/types/leadCampaign.types';

/** Who a campaign would reach and how it reads. Sends nothing. */
export const previewCampaign = (data: CampaignInput): Promise<{ success: boolean; data: CampaignPreview }> =>
  api.post('/lead-campaigns/preview', data).then((r) => r.data);

/** Start sending in the background. The same `requestKey` never starts a second campaign. */
export const startCampaign = (data: CampaignInput & { requestKey: string }): Promise<{ success: boolean; message: string }> =>
  api.post('/lead-campaigns', data).then((r) => r.data);

export const getCampaigns = (page = 1): Promise<{ success: boolean; total: number; pages: number; data: LeadCampaign[] }> =>
  api.get('/lead-campaigns', { params: { page } }).then((r) => r.data);

export const getCampaign = (id: string): Promise<{ success: boolean; data: LeadCampaignDetail }> =>
  api.get(`/lead-campaigns/${id}`).then((r) => r.data);

export const stopCampaign = (id: string): Promise<{ success: boolean; message: string }> =>
  api.post(`/lead-campaigns/${id}/stop`).then((r) => r.data);
