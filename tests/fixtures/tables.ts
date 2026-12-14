// Tables shared by both test files.
import { defineTable } from '../../src/index.js';

export const users = defineTable({
  name: 'users',
  fields: {
    id: { type: 'uuid', primary: true, auto: true },
    email: { type: 'text', required: true, unique: true },
    name: { type: 'text', required: true },
    age: { type: 'integer' },
    isActive: { type: 'boolean', required: true, default: true },
    createdAt: { type: 'timestamp', required: true, auto: true },
  },
  hasMany: {
    posts: { table: 'posts', key: 'userId' },
  },
});

export const posts = defineTable({
  name: 'posts',
  fields: {
    id: { type: 'uuid', primary: true, auto: true },
    userId: { type: 'uuid', required: true, refersTo: 'users.id' },
    title: { type: 'text', required: true },
    body: { type: 'text' },
  },
  belongsTo: {
    author: { table: 'users', key: 'userId' },
  },
});

// Uses requiredOnCreate and the less common types.
export const notes = defineTable({
  name: 'notes',
  fields: {
    id: { type: 'uuid', primary: true, auto: true },
    title: { type: 'text', required: true },
    summary: { type: 'text', requiredOnCreate: true }, // nullable column, but add() insists
    data: { type: 'json' },
    price: { type: 'decimal' },
    views: { type: 'bigint' },
    day: { type: 'date' },
    // `column` overrides the default snake_case name
    shortCode: { type: 'text', column: 'code' },
  },
});

// For the big addMany test: 2 columns per row.
export const bulk = defineTable({
  name: 'bulk',
  fields: {
    id: { type: 'integer', primary: true, auto: true },
    label: { type: 'text', required: true, unique: true },
    n: { type: 'integer', required: true },
  },
});

// For onDelete and CHECK rules.
export const teams = defineTable({
  name: 'teams',
  fields: {
    id: { type: 'uuid', primary: true, auto: true },
    name: { type: 'text', required: true },
  },
});

export const members = defineTable({
  name: 'members',
  fields: {
    id: { type: 'uuid', primary: true, auto: true },
    teamId: { type: 'uuid', required: true, refersTo: 'teams.id', onDelete: 'cascade' },
    formerTeamId: { type: 'uuid', refersTo: 'teams.id', onDelete: 'setNull' },
    age: { type: 'integer', min: 0, max: 150 },
    role: { type: 'text', required: true, default: 'member', oneOf: ['admin', 'member'] },
  },
});

// For aggregates and increment: a text field to group by and number fields to add up.
export const orders = defineTable({
  name: 'orders',
  fields: {
    id: { type: 'integer', primary: true, auto: true },
    status: { type: 'text', required: true },
    total: { type: 'decimal', required: true },
    qty: { type: 'integer', required: true, default: 1 },
    placedOn: { type: 'date' },
  },
});

// A primary key made of two fields, and a default written as a SQL expression.
export const teamMembers = defineTable({
  name: 'team_members',
  fields: {
    teamId: { type: 'uuid', required: true, refersTo: 'teams.id', onDelete: 'cascade' },
    userId: { type: 'uuid', required: true, refersTo: 'users.id', onDelete: 'cascade' },
    role: { type: 'text', required: true, default: 'member' },
    joinedAt: { type: 'timestamp', required: true, defaultSql: 'clock_timestamp()' },
  },
  primaryKey: ['teamId', 'userId'],
});

// A unique rule over two fields, and a foreign key over two fields.
export const memberNotes = defineTable({
  name: 'member_notes',
  fields: {
    id: { type: 'integer', primary: true, auto: true },
    teamId: { type: 'uuid', required: true },
    userId: { type: 'uuid', required: true },
    slug: { type: 'text', required: true },
    body: { type: 'text' },
  },
  unique: [['teamId', 'slug']],
  foreignKeys: [{ fields: ['teamId', 'userId'], refTable: 'team_members', refFields: ['teamId', 'userId'], onDelete: 'cascade' }],
});

// One field of every newer type: lengths, precision, number sizes, time types, bytes, lists and an enum.
export const gadgets = defineTable({
  name: 'gadgets',
  fields: {
    id: { type: 'integer', primary: true, auto: true },
    code: { type: 'text', length: 8, required: true, unique: true }, // VARCHAR(8)
    country: { type: 'text', length: 2, fixed: true }, // CHAR(2)
    price: { type: 'decimal', precision: 10, scale: 2 }, // NUMERIC(10, 2)
    stock: { type: 'smallint', required: true, default: 0, min: 0 },
    weight: { type: 'real' },
    ratio: { type: 'double' },
    opensAt: { type: 'time' },
    seenAt: { type: 'datetime' }, // TIMESTAMP, no time zone
    warranty: { type: 'interval' },
    photo: { type: 'bytea' },
    ip: { type: 'inet' },
    tags: { type: 'text', array: true },
    scores: { type: 'integer', array: true },
    status: { type: 'enum', values: ['draft', 'live', 'retired'], required: true, default: 'draft' },
  },
});

export const allTables = { users, posts, notes, bulk, teams, members, orders, teamMembers, memberNotes, gadgets };
