import { describe, expect, it } from 'vitest';
import { UniqueError } from '../../src/index.js';
import { db, log, useDatabase } from './helpers.js';

useDatabase();

describe('big addMany', () => {
  it('saves 70,000 parameters in several INSERTs inside one transaction', async () => {
    const rows = Array.from({ length: 35_000 }, (_, i) => ({ label: `row-${i}`, n: i })); // 2 columns each
    log.length = 0;

    const saved = await db.bulk.addMany(rows);

    const sent = [...log]; // look at the log before count() adds to it
    expect(saved).toHaveLength(35_000);
    expect(saved[0]).toMatchObject({ label: 'row-0', n: 0 });
    expect(saved[34_999]).toMatchObject({ label: 'row-34999', n: 34_999 });
    expect(await db.bulk.count()).toBe(35_000);

    expect(sent.map((l) => l.sql.split(' ')[0])).toEqual(['BEGIN', 'INSERT', 'INSERT', 'COMMIT']);
    for (const entry of sent) expect(entry.params.length).toBeLessThanOrEqual(65_535);
    expect(sent.reduce((sum, e) => sum + e.params.length, 0)).toBe(70_000);
  }, 60_000);

  it('saves nothing if a later batch fails', async () => {
    const rows = Array.from({ length: 35_000 }, (_, i) => ({ label: `row-${i}`, n: i }));
    rows[34_999].label = 'row-0'; // duplicate, and it sits in the second batch
    await expect(db.bulk.addMany(rows)).rejects.toBeInstanceOf(UniqueError);
    expect(await db.bulk.count()).toBe(0);
  }, 60_000);
});
