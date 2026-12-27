/** Records one bulk-update request may carry (BULK_MAX in the API). */
export const BULK_BATCH_SIZE = 200;

export interface BatchOutcome<S> {
  updated: number;
  skipped: S[];
  /** Records whose batch was answered; less than the total when a batch failed. */
  processed: number;
  /** What stopped the run, when a batch failed. */
  error?: unknown;
}

/**
 * Send a selection of any size through the bulk endpoint, one batch after
 * another, and add the results up. A failed batch stops the run: what was
 * already saved is still reported, next to the error.
 */
export async function runInBatches<S>(
  ids: string[],
  send: (batch: string[]) => Promise<{ updated: number; skipped: S[] }>,
  onProgress?: (processed: number) => void,
  size = BULK_BATCH_SIZE,
): Promise<BatchOutcome<S>> {
  const out: BatchOutcome<S> = { updated: 0, skipped: [], processed: 0 };
  for (let i = 0; i < ids.length; i += size) {
    const batch = ids.slice(i, i + size);
    try {
      const r = await send(batch);
      out.updated += r.updated;
      out.skipped.push(...r.skipped);
    } catch (error) {
      return { ...out, error };
    }
    out.processed += batch.length;
    onProgress?.(out.processed);
  }
  return out;
}
