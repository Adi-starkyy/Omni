export { defineTable } from './schema/define.js';
export type { Field, FieldType, ForeignKey, OnDelete, Relation, Table } from './schema/table.js';
export { connect } from './client/connect.js';
export type { ConnectSettings } from './client/connect.js';
export { toSnakeCase } from './sql/index.js';

// Reading a database, and comparing it with your tables. Pass `db.sql` as the first argument.
export { introspect, readConstraintNames } from './migrate/introspect.js';
export type { QueryFn } from './migrate/introspect.js';
export { modelFromTables } from './migrate/from-tables.js';
export { diff } from './migrate/diff.js';
export type { Change } from './migrate/diff.js';
export { buildChangeSql } from './migrate/change-sql.js';
export { typeParts } from './migrate/defaults.js';
export type { TypeParts } from './migrate/defaults.js';
export type { ColumnModel, ForeignKeyModel, ReferentialAction, SchemaModel, TableModel } from './migrate/model.js';
export {
  describeDatabase,
  listDatabases,
  listSchemas,
  readChecks,
  readComments,
  readEnums,
  readIndexes,
  readPartitionedTables,
  readTableStats,
  readViews,
} from './migrate/inspect-extras.js';
export type {
  CheckInfo,
  CommentInfo,
  DatabaseDescription,
  DatabaseInfo,
  EnumInfo,
  IndexInfo,
  PartitionedTableInfo,
  TableStats,
  ViewInfo,
} from './migrate/inspect-extras.js';
export {
  SafeORMError,
  ValidationError,
  UnsafeOperationError,
  UniqueError,
  ForeignKeyError,
  NotNullError,
  CheckError,
  QueryError,
} from './errors/index.js';
export type {
  Db,
  Tx,
  TableApi,
  RowOf,
  NewRowOf,
  Where,
  Sort,
  Operator,
  ListOptions,
  ChangeOptions,
  RemoveOptions,
  CountOptions,
  UpsertOptions,
  AggregateOptions,
  AggregateRow,
  Delta,
} from './types/index.js';
