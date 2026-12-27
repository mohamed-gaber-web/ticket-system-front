import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runInBatches } from './bulkBatches.ts';

const ids = (n: number) => Array.from({ length: n }, (_, i) => String(i));

test('splits a large selection into batches of 200 and adds the results up', async () => {
  const sent: string[][] = [];
  const progress: number[] = [];
  const r = await runInBatches(ids(450), async (b) => {
    sent.push(b);
    return { updated: b.length - 1, skipped: [b[0]] };
  }, (n) => progress.push(n));
  assert.deepEqual(sent.map((b) => b.length), [200, 200, 50]);
  assert.deepEqual(sent.flat(), ids(450));
  assert.deepEqual(r, { updated: 447, skipped: ['0', '200', '400'], processed: 450 });
  assert.deepEqual(progress, [200, 400, 450]);
});

test('a failed batch stops the run but keeps what was saved', async () => {
  let calls = 0;
  const r = await runInBatches(ids(500), async (b) => {
    calls += 1;
    if (calls === 2) throw new Error('down');
    return { updated: b.length, skipped: [] };
  });
  assert.equal(calls, 2);
  assert.equal(r.updated, 200);
  assert.equal(r.processed, 200);
  assert.equal((r.error as Error).message, 'down');
});
