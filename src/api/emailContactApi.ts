import api from './axiosConfig';

/** One recipient suggestion for the composer's To / Cc / Bcc boxes. */
export interface EmailContactSuggestion {
  email: string;
  name: string;
  source: 'recent' | 'employee' | 'customer' | 'lead';
}

// Answers are cached per signed-in user and query for two minutes — typing
// back and forth should not refetch, a different user on the same tab must
// never see someone else's list, and newly emailed addresses show up soon.
const CACHE_MS = 2 * 60 * 1000;
const cache = new Map<string, { at: number; data: EmailContactSuggestion[] }>();

/** GET /api/email-contacts?q= — addresses you emailed before, employees, customers, your leads. */
export const suggestEmailContacts = async (
  q: string,
  userId: string,
  signal?: AbortSignal,
): Promise<EmailContactSuggestion[]> => {
  const query = q.trim().toLowerCase();
  if (!query || !userId) return [];
  const key = `${userId}:${query}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.data;
  const r = await api.get('/email-contacts', { params: { q: query }, signal });
  const data: EmailContactSuggestion[] = r.data?.data ?? [];
  if (cache.size > 300) cache.clear();
  cache.set(key, { at: Date.now(), data });
  return data;
};
