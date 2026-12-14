import { describe, expect, it } from 'vitest';
import { ForeignKeyError, UniqueError, defineTable } from '../../src/index.js';
import { buildCreateTable } from '../../src/sql/ddl.js';
import { db, seedUsers, useDatabase } from './helpers.js';

useDatabase();

async function seedTeamWithUsers() {
  const team = await db.teams.add({ name: 'Core' });
  const [asha, bo] = await seedUsers();
  return { team, asha, bo };
}

describe('composite primary key', () => {
  it('saves a member and lets the database fill in defaults and defaultSql', async () => {
    const { team, asha } = await seedTeamWithUsers();
    const member = await db.teamMembers.add({ teamId: team.id, userId: asha.id });
    expect(member.role).toBe('member'); // plain default
    expect(member.joinedAt).toBeInstanceOf(Date); // defaultSql: clock_timestamp()
    expect(Math.abs(Date.now() - member.joinedAt.getTime())).toBeLessThan(60_000);
  });

  it('get() finds a record by the whole key', async () => {
    const { team, asha, bo } = await seedTeamWithUsers();
    const member = await db.teamMembers.add({ teamId: team.id, userId: asha.id });
    expect(await db.teamMembers.get({ teamId: team.id, userId: asha.id })).toEqual(member);
    expect(await db.teamMembers.get({ teamId: team.id, userId: bo.id })).toBeNull();
  });

  it('refuses the same pair twice and names both fields', async () => {
    const { team, asha } = await seedTeamWithUsers();
    await db.teamMembers.add({ teamId: team.id, userId: asha.id });
    const attempt = db.teamMembers.add({ teamId: team.id, userId: asha.id });
    await expect(attempt).rejects.toThrow(UniqueError);
    await expect(attempt).rejects.toThrow(/"teamId", "userId"/);
  });

  it('allows the same user in another team', async () => {
    const { team, asha } = await seedTeamWithUsers();
    const other = await db.teams.add({ name: 'Other' });
    await db.teamMembers.add({ teamId: team.id, userId: asha.id });
    await db.teamMembers.add({ teamId: other.id, userId: asha.id });
    expect(await db.teamMembers.count()).toBe(2);
  });

  it('change() and remove() work with both key fields', async () => {
    const { team, asha, bo } = await seedTeamWithUsers();
    await db.teamMembers.addMany([
      { teamId: team.id, userId: asha.id },
      { teamId: team.id, userId: bo.id },
    ]);
    const [changed] = await db.teamMembers.change({ where: { teamId: team.id, userId: asha.id }, set: { role: 'admin' } });
    expect(changed.role).toBe('admin');
    expect(await db.teamMembers.remove({ where: { teamId: team.id, userId: bo.id } })).toBe(1);
    expect(await db.teamMembers.count()).toBe(1);
  });

  it('upsert can match on the whole key', async () => {
    const { team, asha } = await seedTeamWithUsers();
    await db.teamMembers.upsert({ teamId: team.id, userId: asha.id }, { on: ['teamId', 'userId'] });
    const again = await db.teamMembers.upsert({ teamId: team.id, userId: asha.id, role: 'admin' }, { on: ['teamId', 'userId'] });
    expect(again.role).toBe('admin');
    expect(await db.teamMembers.count()).toBe(1);
  });

  it('the generated CREATE TABLE makes every key field NOT NULL, even without "required"', async () => {
    const pairs = defineTable({ name: 'pairs_it', fields: { a: { type: 'integer' }, b: { type: 'integer' } }, primaryKey: ['a', 'b'] });
    await db.sql('DROP TABLE IF EXISTS "pairs_it"');
    try {
      await db.sql(buildCreateTable(pairs).sql);
      await expect(db.sql('INSERT INTO "pairs_it" ("a", "b") VALUES (NULL, 1)')).rejects.toThrow();
      await expect(db.sql('INSERT INTO "pairs_it" ("a", "b") VALUES (1, NULL)')).rejects.toThrow();
      await db.sql('INSERT INTO "pairs_it" ("a", "b") VALUES (1, 1)');
    } finally {
      await db.sql('DROP TABLE IF EXISTS "pairs_it"');
    }
  });
});

describe('composite unique rule', () => {
  it('refuses the same team and slug twice, but allows the slug in another team', async () => {
    const { team, asha, bo } = await seedTeamWithUsers();
    const other = await db.teams.add({ name: 'Other' });
    await db.teamMembers.addMany([
      { teamId: team.id, userId: asha.id },
      { teamId: team.id, userId: bo.id },
      { teamId: other.id, userId: asha.id },
    ]);
    await db.memberNotes.add({ teamId: team.id, userId: asha.id, slug: 'intro' });

    const duplicate = db.memberNotes.add({ teamId: team.id, userId: bo.id, slug: 'intro' });
    await expect(duplicate).rejects.toThrow(UniqueError);
    await expect(duplicate).rejects.toThrow(/"teamId", "slug"/);

    await db.memberNotes.add({ teamId: other.id, userId: asha.id, slug: 'intro' }); // other team: fine
    expect(await db.memberNotes.count()).toBe(2);
  });

  it('upsert can match on it', async () => {
    const { team, asha } = await seedTeamWithUsers();
    await db.teamMembers.add({ teamId: team.id, userId: asha.id });
    const note = { teamId: team.id, userId: asha.id, slug: 'intro' };
    const first = await db.memberNotes.upsert({ ...note, body: 'one' }, { on: ['teamId', 'slug'] });
    const second = await db.memberNotes.upsert({ ...note, body: 'two' }, { on: ['teamId', 'slug'] });
    expect(second.id).toBe(first.id);
    expect(second.body).toBe('two');
  });
});

describe('foreign key over two fields', () => {
  it('refuses a note for a pair that is not a member', async () => {
    const { team, bo } = await seedTeamWithUsers();
    const attempt = db.memberNotes.add({ teamId: team.id, userId: bo.id, slug: 'x' });
    await expect(attempt).rejects.toThrow(ForeignKeyError);
    await expect(attempt).rejects.toThrow(/"team_members"/);
  });

  it('needs the two fields to match together, not one by one', async () => {
    const { team, asha, bo } = await seedTeamWithUsers();
    const other = await db.teams.add({ name: 'Other' });
    // asha is in "team" and bo is in "other", so both ids exist in team_members, but never as this pair.
    await db.teamMembers.add({ teamId: team.id, userId: asha.id });
    await db.teamMembers.add({ teamId: other.id, userId: bo.id });
    await expect(db.memberNotes.add({ teamId: team.id, userId: bo.id, slug: 'x' })).rejects.toThrow(ForeignKeyError);
  });

  it('cascades: removing the membership removes its notes', async () => {
    const { team, asha } = await seedTeamWithUsers();
    await db.teamMembers.add({ teamId: team.id, userId: asha.id });
    await db.memberNotes.add({ teamId: team.id, userId: asha.id, slug: 'a' });
    await db.memberNotes.add({ teamId: team.id, userId: asha.id, slug: 'b' });

    await db.teamMembers.remove({ where: { teamId: team.id, userId: asha.id } });
    expect(await db.memberNotes.count()).toBe(0);
  });

  it('cascades through two levels: removing the user removes the membership and the notes', async () => {
    const { team, asha, bo } = await seedTeamWithUsers();
    await db.teamMembers.addMany([
      { teamId: team.id, userId: asha.id },
      { teamId: team.id, userId: bo.id },
    ]);
    await db.memberNotes.addMany([
      { teamId: team.id, userId: asha.id, slug: 'a' },
      { teamId: team.id, userId: bo.id, slug: 'b' },
    ]);

    await db.users.remove({ where: { id: asha.id } });
    expect(await db.teamMembers.count()).toBe(1);
    expect((await db.memberNotes.list()).map((n) => n.slug)).toEqual(['b']);
  });
});

describe('defaultSql', () => {
  it('is evaluated by the database for every new row', async () => {
    const { team, asha, bo } = await seedTeamWithUsers();
    const [first, second] = await db.teamMembers.addMany([
      { teamId: team.id, userId: asha.id },
      { teamId: team.id, userId: bo.id },
    ]);
    // clock_timestamp() moves on between rows, so the two values need not be equal.
    expect(first.joinedAt).toBeInstanceOf(Date);
    expect(second.joinedAt.getTime()).toBeGreaterThanOrEqual(first.joinedAt.getTime());
  });

  it('can still be overridden by giving a value', async () => {
    const { team, asha } = await seedTeamWithUsers();
    const when = new Date('2020-01-01T00:00:00Z');
    const member = await db.teamMembers.add({ teamId: team.id, userId: asha.id, joinedAt: when });
    expect(member.joinedAt.toISOString()).toBe(when.toISOString());
  });
});
