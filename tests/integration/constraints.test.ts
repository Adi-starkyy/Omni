import { describe, expect, it } from 'vitest';
import { CheckError, ForeignKeyError } from '../../src/index.js';
import { db, useDatabase } from './helpers.js';

useDatabase();

async function teamWithMember() {
  const team = await db.teams.add({ name: 'Rockets' });
  const other = await db.teams.add({ name: 'Comets' });
  const member = await db.members.add({ teamId: team.id, formerTeamId: other.id, age: 30 });
  return { team, other, member };
}

describe('onDelete', () => {
  it('cascade: deleting the parent deletes the children', async () => {
    const { team } = await teamWithMember();
    expect(await db.teams.remove({ where: { id: team.id } })).toBe(1);
    expect(await db.members.count()).toBe(0);
  });

  it('setNull: the child stays and the link is cleared', async () => {
    const { other, member } = await teamWithMember();
    await db.teams.remove({ where: { id: other.id } });
    const after = await db.members.get(member.id);
    expect(after).not.toBeNull();
    expect(after?.formerTeamId).toBeNull();
  });

  it('with no onDelete the delete is refused', async () => {
    const user = await db.users.add({ email: 'a@x.com', name: 'A' });
    await db.posts.add({ userId: user.id, title: 'P' });
    await expect(db.users.remove({ where: { id: user.id } })).rejects.toBeInstanceOf(ForeignKeyError);
  });
});

describe('CHECK rules (min, max, oneOf)', () => {
  it('accepts values inside the rules and applies the default', async () => {
    const team = await db.teams.add({ name: 'T' });
    const member = await db.members.add({ teamId: team.id, age: 150 });
    expect(member).toMatchObject({ age: 150, role: 'member' });
    expect(await db.members.add({ teamId: team.id, age: 0, role: 'admin' })).toMatchObject({ role: 'admin' });
  });

  it('rejects values outside min and max with CheckError', async () => {
    const team = await db.teams.add({ name: 'T' });
    const tooYoung = await db.members.add({ teamId: team.id, age: -1 }).catch((e) => e);
    expect(tooYoung).toBeInstanceOf(CheckError);
    expect(tooYoung.message).toBe('Cannot save to "members": "age" must be at least 0 and at most 150.');
    expect(tooYoung.fields).toEqual(['age']);
    expect(tooYoung.cause.code).toBe('23514');
    await expect(db.members.add({ teamId: team.id, age: 151 })).rejects.toBeInstanceOf(CheckError);
  });

  it('rejects a value that is not in oneOf, also on change', async () => {
    const team = await db.teams.add({ name: 'T' });
    const error = await db.members.add({ teamId: team.id, role: 'boss' as never }).catch((e) => e);
    expect(error).toBeInstanceOf(CheckError);
    expect(error.message).toBe('Cannot save to "members": "role" must be one of: admin, member.');

    const member = await db.members.add({ teamId: team.id });
    await expect(db.members.change({ where: { id: member.id }, set: { role: 'boss' as never } })).rejects.toBeInstanceOf(CheckError);
  });
});
