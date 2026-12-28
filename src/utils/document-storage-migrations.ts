import { isValidDocument } from '../types/document';
import type { IncompatibleEntry, StoredDocumentEntry } from './document-storage';
import { upgradeNumbers } from './numbers';

export const SCHEMA_VERSION = 4;

const V1_TO_V2_TYPE_RENAMES: Record<string, string> = {
  document: 'DOCUMENT',
  heading: 'HEADING',
  content: 'CONTENT',
  list: 'LIST',
  list_item: 'LIST_ITEM',
  image: 'IMAGE',
  footnote: 'FOOTNOTE',
};

/**
 * Run the version-dispatch chain on a raw record, then validate the migrated
 * tree against `isValidDocument`. Returns either a usable {@link StoredDocumentEntry}
 * or an {@link IncompatibleEntry} carrying just enough metadata for the picker
 * to render a disabled row.
 */
export function migrateEntry(raw: unknown): StoredDocumentEntry | IncompatibleEntry {
  const fallback = (): IncompatibleEntry => extractIncompatible(raw);

  if (!isObject(raw)) return fallback();

  const version = typeof raw.schemaVersion === 'number' ? raw.schemaVersion : null;
  if (version === null || version > SCHEMA_VERSION) return fallback();

  let working: Record<string, unknown> = raw;
  if (version < 2) working = migrateV1ToV2(working);
  if (version < 3) working = migrateV2ToV3(working);
  if (version < 4) working = migrateV3ToV4(working);

  if (!hasStoredEntryShape(working)) return fallback();
  if (!isValidDocument(working.tree)) return fallback();

  return working as unknown as StoredDocumentEntry;
}

// Issue #103: node `type` values switched from lowercase to SCREAMING_SNAKE_CASE.
// Walk the tree and uppercase known type literals so v1 documents survive the bump.
// Only `tree` needs walking; other entry fields (source, name, language, …) are
// unaffected by the node-type rename.
function migrateV1ToV2(raw: Record<string, unknown>): Record<string, unknown> {
  return { ...raw, tree: upgradeNodeTypes(raw.tree), schemaVersion: 2 };
}

function upgradeNodeTypes(node: unknown): unknown {
  if (!isObject(node)) return node;
  const next: Record<string, unknown> = { ...node };
  if (typeof next.type === 'string' && V1_TO_V2_TYPE_RENAMES[next.type]) {
    next.type = V1_TO_V2_TYPE_RENAMES[next.type];
  }
  if (Array.isArray(next.children)) {
    next.children = next.children.map(upgradeNodeTypes);
  }
  return next;
}

// The DocNode type rules: a node carries only the fields its type has, in a format its type
// allows. This rewrites what can be carried over one-to-one — fields and formats — and leaves
// the text alone. A tree whose *structure* breaks the rules (a footnote directly under the
// document, a heading inside a list item, …) is not rearranged here: it fails validation and
// shows up as incompatible.
const V3_NO_NUMBER_TYPES = new Set(['LIST', 'IMAGE', 'TABLE', 'DEFINITION_LIST']);
const V3_FOOTNOTE_PARENTS_WITHOUT_CHILDREN = new Set(['TABLE', 'DEFINITION_LIST']);
const V3_ALLOWED_FORMATS: Record<string, readonly string[]> = {
  HEADING: ['TEXT', 'MARKDOWN_MINIMAL'],
  CONTENT: ['TEXT', 'NEWLINES', 'MARKDOWN_MINIMAL'],
  FOOTNOTE: ['TEXT', 'MARKDOWN_MINIMAL'],
  IMAGE: ['TEXT'],
  TABLE: ['MARKDOWN'],
  DEFINITION_LIST: ['MARKDOWN'],
};

function migrateV2ToV3(raw: Record<string, unknown>): Record<string, unknown> {
  return { ...raw, tree: applyTypeRules(raw.tree), schemaVersion: 3 };
}

function applyTypeRules(node: unknown): unknown {
  if (!isObject(node)) return node;
  const next: Record<string, unknown> = { ...node };
  const type = typeof next.type === 'string' ? next.type : '';

  if (type === 'CONTENT_GROUP') {
    delete next.contents;
    delete next.format;
  }
  if (V3_NO_NUMBER_TYPES.has(type)) next.number = null;
  if (V3_FOOTNOTE_PARENTS_WITHOUT_CHILDREN.has(type) && next.children === undefined) {
    next.children = [];
  }

  const allowed = V3_ALLOWED_FORMATS[type];
  if (allowed && typeof next.format === 'string' && !allowed.includes(next.format)) {
    // Markdown the type cannot hold keeps its inline marks as MARKDOWN_MINIMAL; anything else
    // (line breaks on a single-line type) falls back to the type's first format.
    const isMarkdown = next.format === 'MARKDOWN' || next.format === 'MARKDOWN_INLINE';
    next.format =
      isMarkdown && allowed.includes('MARKDOWN_MINIMAL') ? 'MARKDOWN_MINIMAL' : allowed[0];
  }

  if (Array.isArray(next.children)) {
    next.children = next.children.map(applyTypeRules);
  }
  return next;
}

// A node's one `number` became `numbers`, keyed by language. Shares its rules with reading an
// older DocTree file.
function migrateV3ToV4(raw: Record<string, unknown>): Record<string, unknown> {
  return { ...raw, tree: upgradeNumbers(raw.tree), schemaVersion: 4 };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function hasStoredEntryShape(raw: Record<string, unknown>): boolean {
  return (
    typeof raw.id === 'string' &&
    typeof raw.name === 'string' &&
    typeof raw.updatedAt === 'number' &&
    typeof raw.createdAt === 'number' &&
    isObject(raw.source) &&
    isObject(raw.tree)
  );
}

function extractIncompatible(raw: unknown): IncompatibleEntry {
  const r = isObject(raw) ? raw : {};
  return {
    status: 'incompatible',
    id: typeof r.id === 'string' ? r.id : 'unknown',
    name: typeof r.name === 'string' ? r.name : 'unknown',
    updatedAt: typeof r.updatedAt === 'number' ? r.updatedAt : 0,
  };
}
