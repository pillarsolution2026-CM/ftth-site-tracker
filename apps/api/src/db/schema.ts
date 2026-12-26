import { sql } from 'drizzle-orm';
import {
  bigint,
  bigserial,
  boolean,
  char,
  check,
  customType,
  date,
  doublePrecision,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import type {
  CadWarning,
  CrsDetection,
  DesignRevisionCounts,
  DiffChange,
  DiffCounts,
  DrawingCorrectionInput,
  DrawingKind,
  DrawingProblemCode,
  DrawingUnit,
  ElementKey,
  FeatureType,
  FrozenDrawingCorrection,
  BoxShapeGallery,
  BoxShapePreview,
  FrozenBoxTypes,
  FrozenInstallation,
  InstallationAnswer,
  MappingRule,
  Placement,
  TextLinkCounts,
  TextLinkKind,
  TextLinkStatus,
} from '@ftth/shared';

/** PostGIS geometry in the project CRS. Spatial queries use `sql` templates in repositories only. */
const multiPolygon = customType<{ data: string }>({
  dataType: () => 'geometry(MultiPolygon)',
});

export const users = pgTable('users', {
  id: uuid('id')
    .primaryKey()
    .default(sql`gen_random_uuid()`),
  email: text('email').notNull().unique(),
  displayName: text('display_name').notNull(),
  passwordHash: text('password_hash').notNull(),
  locale: text('locale').notNull().default('ar'),
  isAdmin: boolean('is_admin').notNull().default(false),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    familyId: uuid('family_id').notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    rotatedAt: timestamp('rotated_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('refresh_tokens_family_idx').on(table.familyId)],
);

export const projects = pgTable('projects', {
  id: uuid('id')
    .primaryKey()
    .default(sql`gen_random_uuid()`),
  name: text('name').notNull(),
  client: text('client').notNull(),
  crsEpsg: integer('crs_epsg').notNull(),
  currency: char('currency', { length: 3 }).notNull(),
  locale: text('locale').notNull().default('ar'),
  /** FK to contracts (migration 0007, ADR-027); null only for projects created before Phase 2. */
  contractId: uuid('contract_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const zones = pgTable(
  'zones',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    parentId: uuid('parent_id'),
    name: text('name').notNull(),
    geom: multiPolygon('geom'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique('zones_project_id_id_key').on(table.projectId, table.id)],
);

export const assignments = pgTable(
  'assignments',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    role: text('role').notNull(),
    zoneId: uuid('zone_id'),
    contractorId: uuid('contractor_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // A zone must belong to the same project as the assignment (migration 0002).
    foreignKey({
      name: 'assignments_project_zone_fkey',
      columns: [table.projectId, table.zoneId],
      foreignColumns: [zones.projectId, zones.id],
    }).onDelete('cascade'),
  ],
);

export const events = pgTable('events', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  projectId: uuid('project_id').references(() => projects.id),
  entity: text('entity').notNull(),
  entityId: text('entity_id').notNull(),
  type: text('type').notNull(),
  payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
  actorId: uuid('actor_id').references(() => users.id),
  at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
});

// ---------------------------------------------------------------------------------------------
// Phase 1a (migration 0003). `updated_at` is maintained by the set_updated_at() trigger; generated
// columns (amount, length, vertex_count) are read-only: never insert them.
// ---------------------------------------------------------------------------------------------

/** Drawing-coordinate geometries (SRID 0) of the raw CAD extraction; read through ST_* in repositories. */
const pointZ = customType<{ data: string }>({ dataType: () => 'geometry(PointZ, 0)' });
const lineStringZ = customType<{ data: string }>({ dataType: () => 'geometry(LineStringZ, 0)' });
const polygon0 = customType<{ data: string }>({ dataType: () => 'geometry(Polygon, 0)' });

export const workOrders = pgTable(
  'work_orders',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    number: text('number').notNull(),
    title: text('title'),
    issuedOn: date('issued_on', { mode: 'string' }),
    notes: text('notes'),
    /** The work order's central (ADR-049). */
    central: text('central'),
    /** The work order's governorate (ADR-063, migration 0033). */
    governorate: text('governorate'),
    /** The work order's علاوة % (ADR-063 part 5-A, migration 0035); null = none. */
    allowancePercent: numeric('allowance_percent', { precision: 7, scale: 4 }),
    currency: char('currency', { length: 3 }).notNull(),
    source: text('source').$type<'manual' | 'import'>().notNull().default('manual'),
    version: integer('version').notNull().default(1),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('work_orders_project_number_key').on(table.projectId, table.number),
    unique('work_orders_project_id_id_key').on(table.projectId, table.id),
    // One work order per project (migration 0008, ADR-028).
    unique('work_orders_one_per_project').on(table.projectId),
  ],
);

export const workOrderItems = pgTable(
  'work_order_items',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    projectId: uuid('project_id').notNull(),
    workOrderId: uuid('work_order_id').notNull(),
    lineNo: integer('line_no').notNull(),
    code: text('code').notNull(),
    description: text('description').notNull(),
    unit: text('unit').notNull(),
    quantity: numeric('quantity', { precision: 18, scale: 4 }).notNull(),
    unitPrice: numeric('unit_price', { precision: 20, scale: 6 }).notNull(),
    amount: numeric('amount', { precision: 38, scale: 10 }).generatedAlwaysAs(
      sql`quantity * unit_price`,
    ),
    /** null only for items saved before migration 0004 (ADR-016). */
    workType: text('work_type').$type<'civil' | 'installation' | 'planning'>(),
    source: text('source').$type<'manual' | 'import'>().notNull().default('manual'),
    sourceRow: integer('source_row'),
    /** Contract line this item comes from (migration 0008, ADR-028); null only for old lines. */
    contractId: uuid('contract_id'),
    contractItemId: uuid('contract_item_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: 'work_order_items_contract_item_fkey',
      columns: [table.contractId, table.contractItemId],
      foreignColumns: [contractItems.contractId, contractItems.id],
    }).onDelete('restrict'),
    check(
      'work_order_items_contract_link_both',
      sql`(${table.contractId} IS NULL) = (${table.contractItemId} IS NULL)`,
    ),
    uniqueIndex('work_order_items_order_contract_item_key')
      .on(table.workOrderId, table.contractItemId)
      .where(sql`${table.contractItemId} IS NOT NULL`),
    index('work_order_items_contract_item_idx')
      .on(table.contractItemId)
      .where(sql`${table.contractItemId} IS NOT NULL`),
    foreignKey({
      name: 'work_order_items_order_fkey',
      columns: [table.projectId, table.workOrderId],
      foreignColumns: [workOrders.projectId, workOrders.id],
    }).onDelete('cascade'),
    unique('work_order_items_line_no_key').on(table.workOrderId, table.lineNo),
    unique('work_order_items_project_id_id_key').on(table.projectId, table.id),
    index('work_order_items_order_code_idx').on(table.workOrderId, table.code),
    index('work_order_items_order_work_type_idx').on(table.workOrderId, table.workType),
  ],
);

/** Sites of a work order (migration 0025, ADR-049). A site keeps its id when renamed. */
export const workOrderSites = pgTable(
  'work_order_sites',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id').notNull(),
    workOrderId: uuid('work_order_id').notNull(),
    name: text('name').notNull(),
    nameKey: text('name_key').notNull(),
    position: integer('position').notNull(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: 'work_order_sites_order_fkey',
      columns: [table.projectId, table.workOrderId],
      foreignColumns: [workOrders.projectId, workOrders.id],
    }).onDelete('cascade'),
    unique('work_order_sites_project_id_id_key').on(table.projectId, table.id),
  ],
);

/** Sites a supervisor works on (migration 0029, ADR-054); a site may have several supervisors. */
export const supervisorSites = pgTable(
  'supervisor_sites',
  {
    projectId: uuid('project_id').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    siteId: uuid('site_id').notNull(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.siteId] }),
    foreignKey({
      name: 'supervisor_sites_site_fkey',
      columns: [table.projectId, table.siteId],
      foreignColumns: [workOrderSites.projectId, workOrderSites.id],
    }).onDelete('cascade'),
    index('supervisor_sites_project_site_idx').on(table.projectId, table.siteId),
  ],
);

export const workOrderAttachments = pgTable(
  'work_order_attachments',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    projectId: uuid('project_id').notNull(),
    workOrderId: uuid('work_order_id').notNull(),
    kind: text('kind').$type<'document' | 'import_source'>().notNull(),
    fileName: text('file_name').notNull(),
    contentType: text('content_type').notNull(),
    sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
    sha256: char('sha256', { length: 64 }).notNull(),
    storageKey: text('storage_key').notNull().unique(),
    uploadedBy: uuid('uploaded_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: 'work_order_attachments_order_fkey',
      columns: [table.projectId, table.workOrderId],
      foreignColumns: [workOrders.projectId, workOrders.id],
    }).onDelete('cascade'),
    index('work_order_attachments_order_idx').on(table.workOrderId, table.createdAt),
  ],
);

/**
 * Drawings of a site (migration 0026, ADR-049 part B): a line of file versions of one kind.
 * `siteId` is NULL only for drawings from before sites that are not linked yet.
 */
export const siteDrawings = pgTable(
  'site_drawings',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    siteId: uuid('site_id'),
    drawingKind: text('drawing_kind').$type<DrawingKind>().notNull(),
    ordinal: integer('ordinal').notNull(),
    withdrawnAt: timestamp('withdrawn_at', { withTimezone: true }),
    withdrawnBy: uuid('withdrawn_by').references(() => users.id, { onDelete: 'set null' }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('site_drawings_project_id_id_key').on(table.projectId, table.id),
    foreignKey({
      name: 'site_drawings_site_fkey',
      columns: [table.projectId, table.siteId],
      foreignColumns: [workOrderSites.projectId, workOrderSites.id],
    }).onDelete('restrict'),
  ],
);

export const cadFiles = pgTable(
  'cad_files',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    originalName: text('original_name').notNull(),
    format: text('format').$type<'dwg' | 'dxf'>().notNull(),
    sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
    sha256: char('sha256', { length: 64 }).notNull(),
    storageKey: text('storage_key').notNull().unique(),
    convertedStorageKey: text('converted_storage_key'),
    status: text('status')
      .$type<'uploaded' | 'queued' | 'processing' | 'processed' | 'failed'>()
      .notNull()
      .default('uploaded'),
    currentJobId: uuid('current_job_id'),
    converter: text('converter').$type<'oda' | 'libredwg' | 'none'>(),
    converterVersion: text('converter_version'),
    dxfVersion: text('dxf_version'),
    insUnits: integer('ins_units'),
    extentsMinX: doublePrecision('extents_min_x'),
    extentsMinY: doublePrecision('extents_min_y'),
    extentsMaxX: doublePrecision('extents_max_x'),
    extentsMaxY: doublePrecision('extents_max_y'),
    layerCount: integer('layer_count'),
    insertCount: integer('insert_count'),
    textCount: integer('text_count'),
    curveCount: integer('curve_count'),
    warnings: jsonb('warnings').$type<CadWarning[]>().notNull().default([]),
    log: text('log'),
    errorCode: text('error_code'),
    errorMessage: text('error_message'),
    /** Written by the worker (migration 0005); NULL for files processed before Phase 1b. */
    crsDetection: jsonb('crs_detection').$type<CrsDetection>(),
    uploadedBy: uuid('uploaded_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    queuedAt: timestamp('queued_at', { withTimezone: true }),
    processingStartedAt: timestamp('processing_started_at', { withTimezone: true }),
    processedAt: timestamp('processed_at', { withTimezone: true }),
    /** «عارض الرسومات» (migration 0016, ADR-039): written by the API (queue) and the worker. */
    viewStatus: text('view_status')
      .$type<'none' | 'queued' | 'ready' | 'failed'>()
      .notNull()
      .default('none'),
    viewJobId: uuid('view_job_id'),
    viewStorageKey: text('view_storage_key'),
    viewSizeBytes: integer('view_size_bytes'),
    viewErrorCode: text('view_error_code'),
    viewRenderedAt: timestamp('view_rendered_at', { withTimezone: true }),
    /** Migration 0017: set when queued; a queued view older than the stale limit may be requeued. */
    viewQueuedAt: timestamp('view_queued_at', { withTimezone: true }),
    /** Migration 0018 (ADR-040): General or Secondary, chosen at upload, never changes. */
    drawingKind: text('drawing_kind').$type<DrawingKind>().notNull().default('general'),
    /** Set together when a newer version of the same kind is uploaded; never reset. */
    supersededAt: timestamp('superseded_at', { withTimezone: true }),
    supersededBy: uuid('superseded_by'),
    /** Migration 0026 (ADR-049 part B): the drawing this file is a version of; never changes. */
    drawingId: uuid('drawing_id').notNull(),
  },
  (table) => [
    unique('cad_files_project_id_id_key').on(table.projectId, table.id),
    index('cad_files_project_created_idx').on(table.projectId, table.createdAt),
  ],
);

export const cadLayers = pgTable(
  'cad_layers',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    projectId: uuid('project_id').notNull(),
    cadFileId: uuid('cad_file_id').notNull(),
    name: text('name').notNull(),
    aciColor: smallint('aci_color').notNull(),
    trueColor: integer('true_color'),
    linetype: text('linetype'),
    isOn: boolean('is_on').notNull(),
    isFrozen: boolean('is_frozen').notNull(),
    isLocked: boolean('is_locked').notNull(),
    entityCounts: jsonb('entity_counts').$type<Record<string, number>>().notNull().default({}),
    entityTotal: integer('entity_total').notNull().default(0),
  },
  (table) => [
    foreignKey({
      name: 'cad_layers_file_fkey',
      columns: [table.projectId, table.cadFileId],
      foreignColumns: [cadFiles.projectId, cadFiles.id],
    }).onDelete('cascade'),
    unique('cad_layers_file_name_key').on(table.cadFileId, table.name),
  ],
);

export const cadInserts = pgTable(
  'cad_inserts',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    projectId: uuid('project_id').notNull(),
    cadFileId: uuid('cad_file_id').notNull(),
    handle: text('handle').notNull(),
    layer: text('layer').notNull(),
    blockName: text('block_name').notNull(),
    position: pointZ('position').notNull(),
    /** Centre of the drawn block (ADR-032); NULL on files processed before migration 0010. */
    centre: pointZ('centre'),
    rotation: doublePrecision('rotation').notNull().default(0),
    scaleX: doublePrecision('scale_x').notNull().default(1),
    scaleY: doublePrecision('scale_y').notNull().default(1),
    scaleZ: doublePrecision('scale_z').notNull().default(1),
    aciColor: smallint('aci_color').notNull().default(256),
    /** Migration 0023 (ADR-043): drawn-shape signature; NULL before reprocessing. */
    shapeSignature: text('shape_signature'),
    /** Migration 0044 (ADR-082): the rectangle the block draws; NULL before reprocessing. */
    drawnArea: polygon0('drawn_area'),
    attributes: jsonb('attributes')
      .$type<{ tag: string; rawValue: string; value: string; readable: boolean }[]>()
      .notNull()
      .default([]),
  },
  (table) => [
    foreignKey({
      name: 'cad_inserts_file_fkey',
      columns: [table.projectId, table.cadFileId],
      foreignColumns: [cadFiles.projectId, cadFiles.id],
    }).onDelete('cascade'),
    unique('cad_inserts_file_handle_key').on(table.cadFileId, table.handle),
    index('cad_inserts_file_layer_idx').on(table.cadFileId, table.layer),
  ],
);

export const cadTexts = pgTable(
  'cad_texts',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    projectId: uuid('project_id').notNull(),
    cadFileId: uuid('cad_file_id').notNull(),
    handle: text('handle').notNull(),
    kind: text('kind').$type<'text' | 'mtext'>().notNull(),
    layer: text('layer').notNull(),
    position: pointZ('position').notNull(),
    height: doublePrecision('height').notNull(),
    rotation: doublePrecision('rotation').notNull().default(0),
    rawText: text('raw_text').notNull(),
    text: text('text').notNull(),
    readable: boolean('readable').notNull(),
    style: text('style'),
    font: text('font'),
    aciColor: smallint('aci_color').notNull().default(256),
  },
  (table) => [
    foreignKey({
      name: 'cad_texts_file_fkey',
      columns: [table.projectId, table.cadFileId],
      foreignColumns: [cadFiles.projectId, cadFiles.id],
    }).onDelete('cascade'),
    unique('cad_texts_file_handle_key').on(table.cadFileId, table.handle),
    index('cad_texts_file_layer_idx').on(table.cadFileId, table.layer),
  ],
);

export const cadCurves = pgTable(
  'cad_curves',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    projectId: uuid('project_id').notNull(),
    cadFileId: uuid('cad_file_id').notNull(),
    handle: text('handle').notNull(),
    entityType: text('entity_type').notNull(),
    layer: text('layer').notNull(),
    geom: lineStringZ('geom').notNull(),
    isClosed: boolean('is_closed').notNull().default(false),
    flattenTolerance: doublePrecision('flatten_tolerance'),
    aciColor: smallint('aci_color').notNull().default(256),
    length: doublePrecision('length').generatedAlwaysAs(sql`ST_Length(geom)`),
    vertexCount: integer('vertex_count').generatedAlwaysAs(sql`ST_NPoints(geom)`),
  },
  (table) => [
    foreignKey({
      name: 'cad_curves_file_fkey',
      columns: [table.projectId, table.cadFileId],
      foreignColumns: [cadFiles.projectId, cadFiles.id],
    }).onDelete('cascade'),
    unique('cad_curves_file_handle_key').on(table.cadFileId, table.handle),
    index('cad_curves_file_layer_idx').on(table.cadFileId, table.layer),
  ],
);

// ---------------------------------------------------------------------------------------------
// Phase 1b (migration 0005): mapping, design revisions, stable features, text links, diff.
// The CAD worker writes features, design_features, text_links and revision_diff_items; the API
// reads them and only changes text-link reviews, box codes and the revision's workflow columns.
// `length_m` is generated: never insert or update it.
// ---------------------------------------------------------------------------------------------

/** Geometry in the revision CRS (WGS 84 / UTM, metres). Spatial work uses `sql` in repositories. */
const geometry = customType<{ data: string }>({ dataType: () => 'geometry' });
const geometryPoint = customType<{ data: string }>({ dataType: () => 'geometry(Point)' });

export const cadMappings = pgTable(
  'cad_mappings',
  {
    cadFileId: uuid('cad_file_id').primaryKey(),
    projectId: uuid('project_id').notNull(),
    rules: jsonb('rules').$type<MappingRule[]>().notNull(),
    crsEpsg: integer('crs_epsg').notNull(),
    drawingUnit: text('drawing_unit').$type<DrawingUnit>().notNull(),
    metresPerUnit: numeric('metres_per_unit', { precision: 12, scale: 6 }).notNull(),
    placement: jsonb('placement').$type<Placement>(),
    version: integer('version').notNull().default(1),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: 'cad_mappings_file_fkey',
      columns: [table.projectId, table.cadFileId],
      foreignColumns: [cadFiles.projectId, cadFiles.id],
    }).onDelete('cascade'),
  ],
);

export const designRevisions = pgTable(
  'design_revisions',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id),
    cadFileId: uuid('cad_file_id').notNull(),
    /** Migration 0018: equals the source file's kind (trigger); one open revision per kind. */
    drawingKind: text('drawing_kind').$type<DrawingKind>().notNull().default('general'),
    /** Migration 0026: the drawing of the source file (set by a trigger when omitted). */
    drawingId: uuid('drawing_id').notNull(),
    revNo: integer('rev_no'),
    status: text('status')
      .$type<'queued' | 'building' | 'draft' | 'failed' | 'published' | 'discarded'>()
      .notNull()
      .default('queued'),
    currentJobId: uuid('current_job_id').notNull(),
    baseRevisionId: uuid('base_revision_id'),
    rules: jsonb('rules').$type<MappingRule[]>().notNull(),
    mappingVersion: integer('mapping_version').notNull(),
    crsEpsg: integer('crs_epsg').notNull(),
    drawingUnit: text('drawing_unit').$type<DrawingUnit>().notNull(),
    metresPerUnit: numeric('metres_per_unit', { precision: 12, scale: 6 }).notNull(),
    placement: jsonb('placement').$type<Placement>(),
    /** Corrections in force at creation, in order (ADR-038); read by the worker. */
    corrections: jsonb('corrections').$type<FrozenDrawingCorrection[]>().notNull().default([]),
    /** Migration 0022: the General's installation answer and trench marks frozen (ADR-042). */
    installation: jsonb('installation').$type<FrozenInstallation>(),
    /** Migration 0023: the Secondary's box-type choices frozen (ADR-043). */
    boxTypes: jsonb('box_types').$type<FrozenBoxTypes>(),
    /** Migration 0023: the shape gallery the worker wrote when it built the Secondary. */
    boxShapes: jsonb('box_shapes').$type<BoxShapeGallery>(),
    insUnits: integer('ins_units'),
    unitsConflict: boolean('units_conflict').notNull().default(false),
    counts: jsonb('counts').$type<DesignRevisionCounts>(),
    textLinkCounts: jsonb('text_link_counts').$type<TextLinkCounts>(),
    diffCounts: jsonb('diff_counts').$type<DiffCounts>(),
    tilesStorageKey: text('tiles_storage_key'),
    warnings: jsonb('warnings').$type<CadWarning[]>().notNull().default([]),
    log: text('log'),
    errorCode: text('error_code'),
    errorMessage: text('error_message'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    queuedAt: timestamp('queued_at', { withTimezone: true }).notNull().defaultNow(),
    buildStartedAt: timestamp('build_started_at', { withTimezone: true }),
    builtAt: timestamp('built_at', { withTimezone: true }),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    publishedBy: uuid('published_by').references(() => users.id, { onDelete: 'set null' }),
  },
  (table) => [
    unique('design_revisions_project_id_id_key').on(table.projectId, table.id),
    unique('design_revisions_rev_no_key').on(table.drawingId, table.revNo),
    foreignKey({
      name: 'design_revisions_file_fkey',
      columns: [table.projectId, table.cadFileId],
      foreignColumns: [cadFiles.projectId, cadFiles.id],
    }).onDelete('restrict'),
    index('design_revisions_project_created_idx').on(table.projectId, table.createdAt),
  ],
);

/** Drawing corrections (migration 0015, ADR-038): append-only; only the withdrawal changes. */
export const cadFileCorrections = pgTable(
  'cad_file_corrections',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id').notNull(),
    cadFileId: uuid('cad_file_id').notNull(),
    correction: jsonb('correction').$type<DrawingCorrectionInput>().notNull(),
    problemCode: text('problem_code').$type<DrawingProblemCode>(),
    problemHandle: text('problem_handle'),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    withdrawnBy: uuid('withdrawn_by').references(() => users.id),
    withdrawnAt: timestamp('withdrawn_at', { withTimezone: true }),
  },
  (table) => [
    foreignKey({
      name: 'cad_file_corrections_file_fkey',
      columns: [table.projectId, table.cadFileId],
      foreignColumns: [cadFiles.projectId, cadFiles.id],
    }),
    index('cad_file_corrections_file_idx').on(
      table.projectId,
      table.cadFileId,
      table.createdAt,
      table.id,
    ),
  ],
);

/** Installation answers (migration 0022, ADR-042): append-only; the latest row is in force. */
export const cadFileInstallationAnswers = pgTable(
  'cad_file_installation_answers',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id').notNull(),
    cadFileId: uuid('cad_file_id').notNull(),
    answer: text('answer').$type<InstallationAnswer>().notNull(),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    /** Order of the rows of a file, independent of clocks and ids (L4). */
    seq: bigserial('seq', { mode: 'number' }).notNull(),
  },
  (table) => [
    foreignKey({
      name: 'cad_file_installation_answers_file_fkey',
      columns: [table.projectId, table.cadFileId],
      foreignColumns: [cadFiles.projectId, cadFiles.id],
    }),
    index('cad_file_installation_answers_file_idx').on(table.projectId, table.cadFileId, table.seq),
  ],
);

/** Trench marks (migration 0022, ADR-042): append-only; only the withdrawal changes, once. */
export const cadFileTrenchMarks = pgTable(
  'cad_file_trench_marks',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id').notNull(),
    cadFileId: uuid('cad_file_id').notNull(),
    routeHandle: text('route_handle').notNull(),
    lengthM: numeric('length_m', { precision: 9, scale: 3 }).notNull(),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    /** Order of the rows of a file, independent of clocks and ids (L4). */
    seq: bigserial('seq', { mode: 'number' }).notNull(),
    withdrawnBy: uuid('withdrawn_by').references(() => users.id),
    withdrawnAt: timestamp('withdrawn_at', { withTimezone: true }),
  },
  (table) => [
    foreignKey({
      name: 'cad_file_trench_marks_file_fkey',
      columns: [table.projectId, table.cadFileId],
      foreignColumns: [cadFiles.projectId, cadFiles.id],
    }),
    index('cad_file_trench_marks_file_idx').on(table.projectId, table.cadFileId, table.seq),
  ],
);

/** Box-type choices (migration 0023, ADR-043): append-only; the latest row per shape is in force. */
export const cadFileBoxTypeChoices = pgTable(
  'cad_file_box_type_choices',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id').notNull(),
    cadFileId: uuid('cad_file_id').notNull(),
    shapeSignature: text('shape_signature').notNull(),
    /** `work_order_items.id` (no FK, a trigger checks the project); null = cleared. */
    workOrderItemId: uuid('work_order_item_id'),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    /** Order of the rows of a file, independent of clocks and ids. */
    seq: bigserial('seq', { mode: 'number' }).notNull(),
  },
  (table) => [
    foreignKey({
      name: 'cad_file_box_type_choices_file_fkey',
      columns: [table.projectId, table.cadFileId],
      foreignColumns: [cadFiles.projectId, cadFiles.id],
    }),
    index('cad_file_box_type_choices_file_idx').on(table.projectId, table.cadFileId, table.seq),
  ],
);

/** Distinct insert shapes of a file with their previews (migration 0023); the worker writes it. */
export const cadFileShapes = pgTable(
  'cad_file_shapes',
  {
    projectId: uuid('project_id').notNull(),
    cadFileId: uuid('cad_file_id').notNull(),
    shapeSignature: text('shape_signature').notNull(),
    insertCount: integer('insert_count').notNull(),
    blockNames: jsonb('block_names').$type<string[]>().notNull().default([]),
    preview: jsonb('preview').$type<BoxShapePreview>(),
  },
  (table) => [
    primaryKey({ columns: [table.cadFileId, table.shapeSignature] }),
    foreignKey({
      name: 'cad_file_shapes_file_fkey',
      columns: [table.projectId, table.cadFileId],
      foreignColumns: [cadFiles.projectId, cadFiles.id],
    }).onDelete('cascade'),
  ],
);

export const features = pgTable(
  'features',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id),
    featureType: text('feature_type').$type<FeatureType>().notNull(),
    firstRevisionId: uuid('first_revision_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    /** ADR-097: `asbuilt` = added by a supervisor in the As-Built. */
    origin: text('origin').$type<'design' | 'asbuilt'>().notNull().default('design'),
  },
  (table) => [unique('features_project_id_id_key').on(table.projectId, table.id)],
);

export const designFeatures = pgTable(
  'design_features',
  {
    revisionId: uuid('revision_id').notNull(),
    featureId: uuid('feature_id').notNull(),
    projectId: uuid('project_id').notNull(),
    featureType: text('feature_type').$type<FeatureType>().notNull(),
    code: text('code'),
    layer: text('layer').notNull(),
    blockName: text('block_name'),
    sourceKind: text('source_kind').$type<'curve' | 'insert' | 'text'>().notNull(),
    sourceHandle: text('source_handle').notNull(),
    geom: geometry('geom').notNull(),
    /** Generated: metres, routes only. Read-only. */
    lengthM: numeric('length_m', { precision: 14, scale: 3 }).generatedAlwaysAs(
      sql`CASE WHEN feature_type = 'route' THEN round(ST_Length(geom)::numeric, 3) END`,
    ),
    attrs: jsonb('attrs').$type<Record<string, unknown>>().notNull().default({}),
    /** ADR-082: a point item's drawn rectangle (project CRS); NULL without one. */
    drawnArea: geometry('drawn_area'),
  },
  (table) => [
    primaryKey({ columns: [table.revisionId, table.featureId] }),
    index('design_features_revision_type_idx').on(table.revisionId, table.featureType),
  ],
);

export const textLinks = pgTable(
  'text_links',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    projectId: uuid('project_id').notNull(),
    revisionId: uuid('revision_id').notNull(),
    textHandle: text('text_handle').notNull(),
    layer: text('layer').notNull(),
    text: text('text'),
    rawText: text('raw_text').notNull(),
    readable: boolean('readable').notNull(),
    position: geometryPoint('position').notNull(),
    heightM: doublePrecision('height_m').notNull(),
    kind: text('kind').$type<TextLinkKind>().notNull(),
    status: text('status').$type<TextLinkStatus>().notNull(),
    featureId: uuid('feature_id'),
    distanceM: numeric('distance_m', { precision: 12, scale: 3 }),
    confidence: numeric('confidence', { precision: 4, scale: 3 }).notNull().default('0'),
    reviewedBy: uuid('reviewed_by').references(() => users.id, { onDelete: 'set null' }),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
  },
  (table) => [
    unique('text_links_handle_key').on(table.revisionId, table.textHandle),
    index('text_links_review_idx').on(
      table.revisionId,
      table.status,
      table.confidence,
      table.textHandle,
    ),
  ],
);

/** Drawing problems ignored on the user's own responsibility (ADR-034, migration 0011). */
export const drawingProblemIgnores = pgTable(
  'drawing_problem_ignores',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    projectId: uuid('project_id').notNull(),
    revisionId: uuid('revision_id').notNull(),
    code: text('code').$type<DrawingProblemCode>().notNull(),
    handle: text('handle').notNull(),
    ignoredBy: uuid('ignored_by').references(() => users.id, { onDelete: 'set null' }),
    ignoredAt: timestamp('ignored_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('drawing_problem_ignores_place_key').on(table.revisionId, table.code, table.handle),
  ],
);

export const revisionDiffItems = pgTable(
  'revision_diff_items',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    projectId: uuid('project_id').notNull(),
    revisionId: uuid('revision_id').notNull(),
    featureId: uuid('feature_id').notNull(),
    featureType: text('feature_type').$type<FeatureType>().notNull(),
    change: text('change').$type<DiffChange>().notNull(),
    code: text('code'),
    previousCode: text('previous_code'),
    distanceM: numeric('distance_m', { precision: 14, scale: 3 }),
    lengthDeltaM: numeric('length_delta_m', { precision: 14, scale: 3 }),
    candidateFeatureIds: uuid('candidate_feature_ids')
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
  },
  (table) => [
    unique('revision_diff_items_feature_key').on(table.revisionId, table.featureId),
    index('revision_diff_items_change_idx').on(table.revisionId, table.change),
  ],
);

/**
 * Supervisor GPS point proposals (migration 0014, ADR-037). The row is a fact: only the one
 * decision pending -> accepted | rejected may change it (trigger). `fix` is read with PostGIS.
 */
export const gpsPointProposals = pgTable(
  'gps_point_proposals',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id').notNull(),
    clientOpId: uuid('client_op_id').notNull().unique(),
    designRevisionId: uuid('design_revision_id').notNull(),
    featureId: uuid('feature_id').notNull(),
    cadFileId: uuid('cad_file_id').notNull(),
    handle: text('handle').notNull(),
    featureType: text('feature_type').notNull(),
    code: text('code'),
    fix: customType<{ data: string }>({ dataType: () => 'geometry(Point, 4326)' })('fix').notNull(),
    accuracyM: doublePrecision('accuracy_m').notNull(),
    fixAt: timestamp('fix_at', { withTimezone: true }).notNull(),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
    proposedBy: uuid('proposed_by').notNull(),
    deviceId: uuid('device_id').notNull(),
    note: text('note'),
    status: text('status')
      .$type<'pending' | 'accepted' | 'rejected'>()
      .notNull()
      .default('pending'),
    decidedBy: uuid('decided_by'),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    rejectReason: text('reject_reason'),
    acceptedMappingVersion: integer('accepted_mapping_version'),
  },
  (table) => [unique('gps_point_proposals_project_id_id_key').on(table.projectId, table.id)],
);

// ---------------------------------------------------------------------------------------------
// Phase 2 (migration 0007, ADR-027). Triggers lock the BOQ of an approved contract and keep the
// currency immutable; `amount` is generated (never insert it).
// ---------------------------------------------------------------------------------------------

export const contracts = pgTable(
  'contracts',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    number: text('number').notNull(),
    name: text('name').notNull(),
    client: text('client').notNull(),
    currency: char('currency', { length: 3 }).notNull(),
    startsOn: date('starts_on', { mode: 'string' }),
    durationDays: integer('duration_days'),
    notes: text('notes'),
    /** VAT % of its certificates (ADR-063, migration 0033). */
    vatPercent: numeric('vat_percent', { precision: 7, scale: 4 }),
    status: text('status').$type<'draft' | 'approved'>().notNull().default('draft'),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    approvedBy: uuid('approved_by').references(() => users.id, { onDelete: 'set null' }),
    version: integer('version').notNull().default(1),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique('contracts_number_key').on(table.number)],
);

export const contractItems = pgTable(
  'contract_items',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    contractId: uuid('contract_id')
      .notNull()
      .references(() => contracts.id, { onDelete: 'cascade' }),
    lineNo: integer('line_no').notNull(),
    kind: text('kind').$type<'item' | 'heading'>().notNull(),
    code: text('code').notNull(),
    description: text('description'),
    unit: text('unit'),
    quantity: numeric('quantity', { precision: 18, scale: 4 }),
    unitPrice: numeric('unit_price', { precision: 20, scale: 6 }),
    amount: numeric('amount', { precision: 38, scale: 10 }).generatedAlwaysAs(
      sql`quantity * unit_price`,
    ),
    workType: text('work_type').$type<'civil' | 'installation' | 'planning'>(),
    source: text('source').$type<'manual' | 'import'>().notNull().default('manual'),
    sourceRow: integer('source_row'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('contract_items_line_no_key').on(table.contractId, table.lineNo),
    index('contract_items_contract_code_idx').on(table.contractId, table.code),
  ],
);

/** Admin choices of item groups (migration 0024, ADR-048): append-only, latest row per item wins. */
export const contractItemGroupChoices = pgTable(
  'contract_item_group_choices',
  {
    id: uuid('id').primaryKey(),
    contractId: uuid('contract_id')
      .notNull()
      .references(() => contracts.id, { onDelete: 'cascade' }),
    contractItemId: uuid('contract_item_id')
      .notNull()
      .references(() => contractItems.id, { onDelete: 'cascade' }),
    /** Null = back to the rule. */
    mainGroup: text('main_group'),
    subGroup: text('sub_group'),
    chosenBy: uuid('chosen_by').references(() => users.id),
    chosenAt: timestamp('chosen_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('contract_item_group_choices_item_idx').on(table.contractItemId, table.chosenAt.desc()),
    index('contract_item_group_choices_contract_idx').on(table.contractId),
  ],
);

export const contractAttachments = pgTable(
  'contract_attachments',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    contractId: uuid('contract_id')
      .notNull()
      .references(() => contracts.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<'document' | 'import_source'>().notNull(),
    fileName: text('file_name').notNull(),
    contentType: text('content_type').notNull(),
    sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
    sha256: char('sha256', { length: 64 }).notNull(),
    storageKey: text('storage_key').notNull().unique(),
    uploadedBy: uuid('uploaded_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('contract_attachments_contract_idx').on(table.contractId, table.createdAt)],
);

// ---------------------------------------------------------------------------------------------
// Phase 2 subcontractors (migration 0013, ADR-036). The triggers of the migration enforce the
// quantity cap, the price ceiling, the price dates and the append-only price history.
// ---------------------------------------------------------------------------------------------

export const contractors = pgTable(
  'contractors',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    name: text('name').notNull(),
    contactName: text('contact_name').notNull(),
    contactPhone: text('contact_phone').notNull(),
    commercialRegister: text('commercial_register'),
    taxCard: text('tax_card'),
    version: integer('version').notNull().default(1),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  // contractors_name_key is a unique index on lower(btrim(name)); created by the migration.
  () => [],
);

export const contractorRegistrations = pgTable(
  'contractor_registrations',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    projectId: uuid('project_id').notNull(),
    workOrderId: uuid('work_order_id').notNull(),
    contractorId: uuid('contractor_id')
      .notNull()
      .references(() => contractors.id, { onDelete: 'restrict' }),
    registeredOn: date('registered_on', { mode: 'string' }).notNull(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: 'contractor_registrations_order_fkey',
      columns: [table.projectId, table.workOrderId],
      foreignColumns: [workOrders.projectId, workOrders.id],
    }).onDelete('restrict'),
    unique('contractor_registrations_order_contractor_key').on(
      table.workOrderId,
      table.contractorId,
    ),
    unique('contractor_registrations_project_id_id_key').on(table.projectId, table.id),
    index('contractor_registrations_project_idx').on(table.projectId),
    index('contractor_registrations_contractor_idx').on(table.contractorId),
  ],
);

export const contractorLines = pgTable(
  'contractor_lines',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    projectId: uuid('project_id').notNull(),
    registrationId: uuid('registration_id').notNull(),
    workOrderItemId: uuid('work_order_item_id').notNull(),
    /** Scope of work as typed; null = the whole line. */
    scope: text('scope'),
    /** `scopeKeyOf(scope)` from @ftth/shared; scopes are compared only by this. */
    scopeKey: text('scope_key'),
    quantity: numeric('quantity', { precision: 18, scale: 4 }).notNull(),
    sourceRow: integer('source_row'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: 'contractor_lines_registration_fkey',
      columns: [table.projectId, table.registrationId],
      foreignColumns: [contractorRegistrations.projectId, contractorRegistrations.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'contractor_lines_item_fkey',
      columns: [table.projectId, table.workOrderItemId],
      foreignColumns: [workOrderItems.projectId, workOrderItems.id],
    }).onDelete('restrict'),
    unique('contractor_lines_project_id_id_key').on(table.projectId, table.id),
    // contractor_lines_registration_item_scope_key: unique (registration, line, COALESCE(scope_key, '')).
    index('contractor_lines_item_idx').on(table.workOrderItemId),
  ],
);

export const contractorLinePrices = pgTable(
  'contractor_line_prices',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    contractorLineId: uuid('contractor_line_id')
      .notNull()
      .references(() => contractorLines.id, { onDelete: 'cascade' }),
    effectiveFrom: date('effective_from', { mode: 'string' }).notNull(),
    unitPrice: numeric('unit_price', { precision: 20, scale: 6 }).notNull(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('contractor_line_prices_line_date_key').on(table.contractorLineId, table.effectiveFrom),
  ],
);

export const contractorImportFiles = pgTable(
  'contractor_import_files',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    projectId: uuid('project_id').notNull(),
    registrationId: uuid('registration_id').notNull(),
    fileName: text('file_name').notNull(),
    sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
    sha256: char('sha256', { length: 64 }).notNull(),
    storageKey: text('storage_key').notNull().unique(),
    uploadedBy: uuid('uploaded_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: 'contractor_import_files_registration_fkey',
      columns: [table.projectId, table.registrationId],
      foreignColumns: [contractorRegistrations.projectId, contractorRegistrations.id],
    }).onDelete('cascade'),
    index('contractor_import_files_registration_idx').on(table.registrationId, table.createdAt),
  ],
);

export const contractorAccounts = pgTable(
  'contractor_accounts',
  {
    userId: uuid('user_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    contractorId: uuid('contractor_id')
      .notNull()
      .references(() => contractors.id, { onDelete: 'restrict' }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  // Migration 0028 (ADR-053): triggers keep an account out of admin and out of assignments.
  (table) => [index('contractor_accounts_contractor_idx').on(table.contractorId)],
);

/**
 * Element -> main group names the supervisor sees under it (migration 0030, ADR-056). One system
 * map, seeded by the migration; the admin replaces a row (version + 1, an event).
 */
export const elementGroupMap = pgTable('element_group_map', {
  element: text('element').$type<ElementKey>().primaryKey(),
  mains: text('mains').array().notNull(),
  version: integer('version').notNull().default(1),
  updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const schema = {
  users,
  refreshTokens,
  projects,
  zones,
  assignments,
  events,
  workOrders,
  workOrderItems,
  workOrderAttachments,
  contracts,
  contractItems,
  contractItemGroupChoices,
  contractAttachments,
  contractors,
  contractorRegistrations,
  contractorLines,
  contractorLinePrices,
  contractorImportFiles,
  contractorAccounts,
  elementGroupMap,
  cadFiles,
  cadLayers,
  cadInserts,
  cadTexts,
  cadCurves,
  cadMappings,
  designRevisions,
  features,
  designFeatures,
  textLinks,
  revisionDiffItems,
  gpsPointProposals,
};
