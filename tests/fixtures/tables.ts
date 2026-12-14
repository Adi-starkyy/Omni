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

export const allTables = { users, posts, notes, bulk, teams, members, orders };
