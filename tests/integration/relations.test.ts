import { describe, expect, it } from 'vitest';
import { db, log, useDatabase } from './helpers.js';

useDatabase();

describe('related records', () => {
  async function seedBlog() {
    const [asha, bo, cy] = await db.users.addMany([
      { email: 'asha@x.com', name: 'Asha' },
      { email: 'bo@x.com', name: 'Bo' },
      { email: 'cy@x.com', name: 'Cy' },
    ]);
    await db.posts.addMany([
      { userId: asha.id, title: 'A1' },
      { userId: asha.id, title: 'A2', body: 'text' },
      { userId: bo.id, title: 'B1' },
    ]);
    return { asha, bo, cy };
  }

  it('with: ["posts"] uses exactly 2 queries', async () => {
    await seedBlog();
    log.length = 0;

    const users = await db.users.list({ with: ['posts'], sort: ['name', 'asc'] });

    expect(log).toHaveLength(2); // one for users, one for ALL their posts
    expect(log[1].sql).toContain('FROM "posts" WHERE "user_id" = ANY($1)');
    expect(users.map((u) => u.posts.map((p) => p.title).sort())).toEqual([['A1', 'A2'], ['B1'], []]);
    expect(users[0].posts[1]).toMatchObject({ body: 'text' }); // posts are full records
  });

  it('does not run one query per user (no N+1)', async () => {
    const many = await db.users.addMany(Array.from({ length: 30 }, (_, i) => ({ email: `u${i}@x.com`, name: `U${i}` })));
    await db.posts.addMany(many.map((u) => ({ userId: u.id, title: `post of ${u.name}` })));
    log.length = 0;
    const users = await db.users.list({ with: ['posts'] });
    expect(users).toHaveLength(30);
    expect(log).toHaveLength(2);
  });

  it('with: ["author"] attaches a single record', async () => {
    const { asha } = await seedBlog();
    log.length = 0;
    const posts = await db.posts.list({ with: ['author'], sort: ['title', 'asc'] });
    expect(log).toHaveLength(2);
    expect(log[1].params).toHaveLength(1);
    expect(log[1].params[0]).toHaveLength(2); // two different authors, each asked for once
    expect(posts.map((p) => p.author?.name)).toEqual(['Asha', 'Asha', 'Bo']);
    expect(posts[0].author?.id).toBe(asha.id);
  });

  it('works with first, and skips the extra query when there are no records', async () => {
    await seedBlog();
    const first = await db.users.first({ where: { email: 'asha@x.com' }, with: ['posts'] });
    expect(first?.posts).toHaveLength(2);

    log.length = 0;
    expect(await db.users.list({ where: { email: 'nobody@x.com' }, with: ['posts'] })).toEqual([]);
    expect(log).toHaveLength(1);
  });

  it('only adds the relations you asked for, and rejects unknown ones', async () => {
    await seedBlog();
    const plain = await db.users.first();
    expect(plain).not.toHaveProperty('posts');
    await expect(db.users.list({ with: ['nope'] as never })).rejects.toThrow(/no relation called "nope"/);
  });
});
