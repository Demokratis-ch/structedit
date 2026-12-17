/**
 * ============================================================================================
 * DocTree — the tree-structured document format
 * ============================================================================================
 *
 * This module is the canonical reference for the DocTree data model. It is organised as:
 *   1. Type definitions  — the node interfaces and supporting type aliases.
 *   2. Constants         — format allow-lists, defaults, and validation tables.
 *   3. Functions         — `canHaveFormat`, `canBeChildOf`, and the runtime validators.
 *   4. Example           — a small, valid document used in tests and as living documentation.
 *
 * A DocTree is a tree of `DocumentNode`s rooted at a single `DocumentRootNode` (`type:
 * 'DOCUMENT'`). Only `id` and `type` are present on every node type; all other fields differ
 * per type (see the individual interfaces below).
 *
 * The rules here — which types carry content, which carry a number, the formats a type allows
 * and the child types it may hold — are the Demokratis platform's DocNode type rules
 * (`DocNodeType` in the Demokratis repo), for the types StructEdit knows. The platform's JSON
 * importer and exporter (`JsonEnvelopeV1Parser`, `JsonEnvelopeV1Serializer`) apply the same
 * table with no translation in between, so a tree that is valid here is valid there and the
 * other way round. Change a rule on both sides or on neither.
 */

/**
 * ================================ 1. Type definitions ================================
 */

/**
 * Languages a node's `contents` (and a document's `title`) may be keyed by. The runtime list is
 * the single source of truth; the `Language` type is derived from it so the two never drift.
 */
export const LANGUAGES = ['en', 'de', 'fr', 'it', 'rm'] as const;
export type Language = (typeof LANGUAGES)[number];

/** Language-keyed text. Each present language holds the same content in that language. */
export type LocalizedText = Partial<{ [K in Language]: string }>;

/**
 * Per-node formatting mode. Values match the Demokratis platform spec
 * (`SCREAMING_SNAKE_CASE`) so JSON crossing the boundary needs no translation.
 *
 * Each level has a deterministic rendering contract (see `renderContent` and the spec at
 * `openspec/changes/add-per-node-formatting-mode/specs/node-formatting/spec.md`):
 *
 * - `TEXT`             — plain text. Newlines are collapsed to a space and all HTML is escaped.
 * - `NEWLINES`         — plain text where `\n` becomes `<br>`; all other HTML is escaped.
 * - `MARKDOWN_MINIMAL` — single-line inline Markdown supporting only bold/italic/strike/sup/sub
 *                        and links (inline and reference style). Newlines are collapsed to a
 *                        space (never preserved as `<br>`).
 * - `MARKDOWN`         — full CommonMark + GFM (paragraphs, lists, tables, …) with bare HTML
 *                        disabled (raw `<tag>` in the source is dropped, not rendered). A single
 *                        `\n` renders as a `<br>` line break (`breaks: true`).
 *
 * Which levels a node may use depends on its type — see {@link ALLOWED_FORMATS}.
 */
export type NodeFormat = 'TEXT' | 'NEWLINES' | 'MARKDOWN_MINIMAL' | 'MARKDOWN';

/** Node types that carry `contents` and a `format` (i.e. anything that can hold text/an image). */
export type ContentBearingNodeType =
  | 'HEADING'
  | 'CONTENT'
  | 'FOOTNOTE'
  | 'IMAGE'
  | 'TABLE'
  | 'DEFINITION_LIST'
  | 'READONLY';

/**
 * The tree root. There is exactly one per document, and — unlike every other node type — it
 * carries no `number` field at all (it is not a numbered element of the document) and no
 * `contents`/`format`.
 */
export interface DocumentRootNode {
  id: string;
  type: 'DOCUMENT';
  children: DocumentChildNode[];
}

/**
 * An ordered or unordered list. Its children are exclusively `LIST_ITEM` nodes. A list has no
 * number of its own (its items do), so `number` is always `null`.
 */
export interface ListDocumentNode {
  id: string;
  number: null;
  type: 'LIST';
  children: ListItemDocumentNode[];
}

/** A single item within a `LIST`. Its own text lives in a child `CONTENT` node. */
export interface ListItemDocumentNode {
  id: string;
  number: string | null;
  type: 'LIST_ITEM';
  children: DefaultSetNode[];
}

/** A heading. Has both content and children because headings define the document's structure. */
export interface HeadingDocumentNode {
  id: string;
  number: string | null;
  type: 'HEADING';
  contents: LocalizedText;
  format: NodeFormat;
  children: BlockDocumentNode[];
}

/**
 * A block of content (e.g. a paragraph). Has text and may carry `FOOTNOTE` children only,
 * making it a hybrid of a content node and a container.
 */
export interface ContentDocumentNode {
  id: string;
  number: string | null;
  type: 'CONTENT';
  contents: LocalizedText;
  format: NodeFormat;
  children: FootnoteDocumentNode[];
}

/** A footnote. A leaf: it has text but no children. */
export interface FootnoteDocumentNode {
  id: string;
  number: string | null;
  type: 'FOOTNOTE';
  contents: LocalizedText;
  format: NodeFormat;
}

/** An image. A leaf: `contents` holds the source/alt text, keyed by language. No number. */
export interface ImageDocumentNode {
  id: string;
  number: null;
  type: 'IMAGE';
  contents: LocalizedText;
  format: NodeFormat;
}

/**
 * A read-only block: text that is part of the document but takes no contributions on the
 * platform (no remarks, no proposals) — a cross-reference, an explanatory note. Here it is
 * edited like any other text. A leaf without a number; the one type besides tables and
 * definition lists that may hold full Markdown.
 */
export interface ReadonlyDocumentNode {
  id: string;
  number: null;
  type: 'READONLY';
  contents: LocalizedText;
  format: NodeFormat;
}

/** A table. `contents` is a Markdown pipe table; its children are its footnotes. No number. */
export interface TableDocumentNode {
  id: string;
  number: null;
  type: 'TABLE';
  contents: LocalizedText;
  format: NodeFormat;
  children: FootnoteDocumentNode[];
}

/**
 * A definition list. `contents` holds one `Term :: Value` pair per line, in Markdown; its
 * children are its footnotes. No number.
 */
export interface DefinitionListDocumentNode {
  id: string;
  number: null;
  type: 'DEFINITION_LIST';
  contents: LocalizedText;
  format: NodeFormat;
  children: FootnoteDocumentNode[];
}

/**
 * A numbered paragraph (Absatz) made of several blocks, e.g. an intro `CONTENT` followed by a
 * lettered `LIST`, a `TABLE` or a `DEFINITION_LIST`. It has a number and children, and no text
 * of its own: no `contents`, no `format`.
 */
export interface ContentGroupDocumentNode {
  id: string;
  number: string | null;
  type: 'CONTENT_GROUP';
  children: DefaultSetNode[];
}

/** Any node in a DocTree, including the tree root. */
export type DocumentNode =
  | DocumentRootNode
  | ListDocumentNode
  | ListItemDocumentNode
  | HeadingDocumentNode
  | ContentDocumentNode
  | FootnoteDocumentNode
  | ImageDocumentNode
  | TableDocumentNode
  | DefinitionListDocumentNode
  | ReadonlyDocumentNode
  | ContentGroupDocumentNode;

/**
 * The *default set*: the blocks every body container may hold. It is the whole `children`
 * element type of `LIST_ITEM` and `CONTENT_GROUP`, and part of that of `DOCUMENT` and `HEADING`.
 * (On the platform the set also has MAP, which StructEdit does not know.)
 */
export type DefaultSetNode =
  | ListDocumentNode
  | ContentDocumentNode
  | ImageDocumentNode
  | TableDocumentNode
  | DefinitionListDocumentNode
  | ReadonlyDocumentNode;

/** The nodes allowed directly under `DOCUMENT`: the default set plus the structural blocks. */
export type DocumentChildNode = HeadingDocumentNode | ContentGroupDocumentNode | DefaultSetNode;

/**
 * The nodes allowed directly under `HEADING`: what a `DOCUMENT` holds, plus `FOOTNOTE` — a
 * heading takes footnotes, the document root does not. These are the typed counterparts of the
 * `ALLOWED_CHILDREN` rows; a compile-time guard keeps the two in sync (see below).
 */
export type BlockDocumentNode = DocumentChildNode | FootnoteDocumentNode;

/**
 * Every node that carries a `children` array — i.e. the nodes a tree path can descend through.
 * Used by the generic immutable tree helpers (see `withMappedChildren` in `tree-utils.ts`).
 */
export type ParentDocumentNode =
  | DocumentRootNode
  | ListDocumentNode
  | ListItemDocumentNode
  | HeadingDocumentNode
  | ContentDocumentNode
  | TableDocumentNode
  | DefinitionListDocumentNode
  | ContentGroupDocumentNode;

/**
 * Any node that carries a `number` field — i.e. every node type except the tree root, so this is
 * exactly the set of nodes one can read `.number` from. On the types without a number
 * (see {@link HAS_NUMBER}) the field is always `null`.
 */
export type NumberedDocumentNode = Exclude<DocumentNode, DocumentRootNode>;

/** A node type that may legally contain children, plus `null` for the document's root level. */
export type ParentType =
  | 'DOCUMENT'
  | 'LIST'
  | 'LIST_ITEM'
  | 'HEADING'
  | 'CONTENT'
  | 'TABLE'
  | 'DEFINITION_LIST'
  | 'CONTENT_GROUP'
  | null;

/**
 * Versioned wrapper around an exported document tree. Lets the export format evolve (and later
 * carry attachments or other metadata) without breaking downstream consumers.
 */
export interface DocTreeMetadata {
  title: LocalizedText;
}

export interface DocTreeEnvelope {
  DocTreeVersion: typeof DOC_TREE_VERSION;
  metadata: DocTreeMetadata;
  document: DocumentRootNode;
}

/**
 * ================================ 2. Constants ================================
 */

/**
 * Allowed formats per content-bearing node type, the default first — the single source of truth
 * used by validation, the renderer, and the UI. A type that is not listed has no content, and so
 * neither `contents` nor `format`.
 *
 * `NEWLINES` on `CONTENT` exists on the platform for remarks and answers; primary documents are
 * not meant to use it.
 */
export const ALLOWED_FORMATS: Record<ContentBearingNodeType, NodeFormat[]> = {
  HEADING: ['TEXT', 'MARKDOWN_MINIMAL'],
  CONTENT: ['TEXT', 'NEWLINES', 'MARKDOWN_MINIMAL'],
  FOOTNOTE: ['TEXT', 'MARKDOWN_MINIMAL'],
  IMAGE: ['TEXT'],
  TABLE: ['MARKDOWN'],
  DEFINITION_LIST: ['MARKDOWN'],
  READONLY: ['MARKDOWN', 'MARKDOWN_MINIMAL', 'TEXT', 'NEWLINES'],
};

/** Default format assigned to each content-bearing node type at creation/import. */
export const DEFAULT_FORMAT: Record<ContentBearingNodeType, NodeFormat> = {
  HEADING: 'TEXT',
  CONTENT: 'TEXT',
  FOOTNOTE: 'TEXT',
  IMAGE: 'TEXT',
  TABLE: 'MARKDOWN',
  DEFINITION_LIST: 'MARKDOWN',
  READONLY: 'MARKDOWN',
};

/**
 * The node types that carry a number label (`Art. 5`, `1`, `a.`). Every other type keeps the
 * `number` field at `null` (and the tree root has no such field).
 */
export const HAS_NUMBER: readonly DocumentNode['type'][] = [
  'HEADING',
  'CONTENT_GROUP',
  'CONTENT',
  'LIST_ITEM',
  'FOOTNOTE',
];

export const DOC_TREE_VERSION = 1 as const;

/** The default set of child types, see {@link DefaultSetNode}. */
const DEFAULT_SET = ['LIST', 'CONTENT', 'TABLE', 'DEFINITION_LIST', 'IMAGE', 'READONLY'] as const;

/**
 * Mapping of parent types to their allowed child types; a type that is not listed is a leaf and
 * has no `children`. `as const` preserves each row's literal element types so the drift guard
 * below can compare them against the typed `children` unions.
 *
 * `FOOTNOTE` goes exactly under the types that take proposals on the platform: `HEADING`,
 * `CONTENT`, `TABLE` and `DEFINITION_LIST`.
 */
const ALLOWED_CHILDREN = {
  DOCUMENT: ['CONTENT_GROUP', 'HEADING', ...DEFAULT_SET],
  HEADING: ['CONTENT_GROUP', 'HEADING', 'FOOTNOTE', ...DEFAULT_SET],
  LIST_ITEM: DEFAULT_SET,
  CONTENT_GROUP: DEFAULT_SET,
  LIST: ['LIST_ITEM'],
  CONTENT: ['FOOTNOTE'],
  TABLE: ['FOOTNOTE'],
  DEFINITION_LIST: ['FOOTNOTE'],
} as const satisfies Record<NonNullable<ParentType>, readonly DocumentNode['type'][]>;

/**
 * Compile-time guard: the runtime `ALLOWED_CHILDREN` table and the typed `children` unions encode
 * the same parent→child rules, so they cannot silently drift. If a child type is added to one but
 * not the other, the corresponding `SameSet` resolves to `false` and this alias fails to compile.
 * Type-only — erased at runtime.
 */
type AllowedChildType<P extends keyof typeof ALLOWED_CHILDREN> =
  (typeof ALLOWED_CHILDREN)[P][number];
type TypedChildType<P extends ParentDocumentNode> = P['children'][number]['type'];
type SameSet<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type AssertTrue<T extends true> = T;
export type _AllowedChildrenMatchesTypes = AssertTrue<
  SameSet<AllowedChildType<'DOCUMENT'>, TypedChildType<DocumentRootNode>>
> &
  AssertTrue<SameSet<AllowedChildType<'HEADING'>, TypedChildType<HeadingDocumentNode>>> &
  AssertTrue<SameSet<AllowedChildType<'LIST_ITEM'>, TypedChildType<ListItemDocumentNode>>> &
  AssertTrue<SameSet<AllowedChildType<'LIST'>, TypedChildType<ListDocumentNode>>> &
  AssertTrue<SameSet<AllowedChildType<'CONTENT'>, TypedChildType<ContentDocumentNode>>> &
  AssertTrue<SameSet<AllowedChildType<'TABLE'>, TypedChildType<TableDocumentNode>>> &
  AssertTrue<
    SameSet<AllowedChildType<'DEFINITION_LIST'>, TypedChildType<DefinitionListDocumentNode>>
  > &
  AssertTrue<SameSet<AllowedChildType<'CONTENT_GROUP'>, TypedChildType<ContentGroupDocumentNode>>>;

/**
 * ================================ 3. Functions ================================
 */

/** Whether a content-bearing node type may use a given format (see {@link ALLOWED_FORMATS}). */
export const canHaveFormat = (nodeType: ContentBearingNodeType, format: NodeFormat): boolean => {
  const allowed = ALLOWED_FORMATS[nodeType];
  return Array.isArray(allowed) && allowed.includes(format);
};

/** Whether a node type carries `contents` and a `format` (see {@link ALLOWED_FORMATS}). */
export const hasContent = (nodeType: DocumentNode['type']): nodeType is ContentBearingNodeType =>
  Object.hasOwn(ALLOWED_FORMATS, nodeType);

/** Whether a node type carries a number label (see {@link HAS_NUMBER}). */
export const hasNumber = (nodeType: DocumentNode['type']): boolean => HAS_NUMBER.includes(nodeType);

/** Whether a node type may hold children at all, i.e. carries a `children` array. */
export const canHaveChildren = (
  nodeType: DocumentNode['type']
): nodeType is NonNullable<ParentType> => Object.hasOwn(ALLOWED_CHILDREN, nodeType);

/** Whether the user edits this node's text in the tree: exactly the nodes with content. */
export const hasEditableText = (
  node: DocumentNode
): node is Extract<DocumentNode, { contents: LocalizedText }> => 'contents' in node;

/** Check if a node type can be a valid child of a parent type. */
export const canBeChildOf = (childType: DocumentNode['type'], parentType: ParentType): boolean => {
  // Root level (null parent) uses DOCUMENT rules
  const effectiveParentType = parentType ?? 'DOCUMENT';
  // Widen the `as const` row to a plain type[] so `.includes` accepts any node type.
  const allowedChildren: readonly DocumentNode['type'][] = ALLOWED_CHILDREN[effectiveParentType];
  return allowedChildren?.includes(childType) ?? false;
};

const isValidContents = (contents: unknown): contents is LocalizedText => {
  if (typeof contents !== 'object' || contents === null) return false;
  const c = contents as Record<string, unknown>;
  return Object.keys(c).every(
    (key) => LANGUAGES.includes(key as Language) && typeof c[key] === 'string'
  );
};

/** One way a tree breaks the type rules: where, and what is wrong there. */
export interface DocumentViolation {
  /** The node, by its ancestors: `HEADING Art. 3 › CONTENT "Der Risotto wird…"`. */
  path: string;
  message: string;
}

/** The nodes from the document's child down to the one being checked (the root is left out). */
type Trail = { parent: Trail | null; node: Record<string, unknown> } | null;

const TEXT_LABEL_LENGTH = 30;

/** A node as a reader would find it in the editor: its type, then its number or its text. */
const labelOf = (node: Record<string, unknown>): string => {
  const type = typeof node.type === 'string' ? node.type : 'node';
  if (typeof node.number === 'string' && node.number !== '') return `${type} ${node.number}`;
  const contents = node.contents;
  const text =
    typeof contents === 'object' && contents !== null
      ? Object.values(contents).find((value) => typeof value === 'string' && value !== '')
      : undefined;
  if (typeof text === 'string') {
    const short =
      text.length > TEXT_LABEL_LENGTH ? `${text.slice(0, TEXT_LABEL_LENGTH).trimEnd()}…` : text;
    return `${type} "${short}"`;
  }
  return typeof node.id === 'string' ? `${type} (id ${node.id})` : type;
};

const pathOf = (trail: Trail): string => {
  const labels: string[] = [];
  for (let step = trail; step !== null; step = step.parent) labels.unshift(labelOf(step.node));
  return labels.length > 0 ? labels.join(' › ') : 'document';
};

/**
 * Check one node and everything below it, adding each broken rule to `found`. A valid tree
 * costs no more than the walk: paths and messages are only built for a violation.
 */
const collectViolations = (
  obj: unknown,
  parentType: ParentType,
  trail: Trail,
  seenIds: Set<string>,
  found: DocumentViolation[]
): void => {
  if (typeof obj !== 'object' || obj === null || Array.isArray(obj)) {
    found.push({ path: pathOf(trail), message: 'a child that is not a node' });
    return;
  }
  const node = obj as Record<string, unknown>;
  // The document root is not part of the path: every node is below it.
  const here: Trail = node.type === 'DOCUMENT' && trail === null ? null : { parent: trail, node };
  const report = (message: string) => found.push({ path: pathOf(here), message });

  if (typeof node.type !== 'string') {
    report('missing type');
    return;
  }
  const type = node.type as DocumentNode['type'];
  if (!hasContent(type) && !canHaveChildren(type)) {
    report(`unknown node type "${node.type}"`);
    return;
  }

  if (typeof node.id !== 'string') {
    report('missing id');
  } else if (seenIds.has(node.id)) {
    report(`duplicate id "${node.id}"`);
  } else {
    seenIds.add(node.id);
  }

  // The document root is the one node that may leave the number out (an explicit null is
  // tolerated). Every other node has the field: a string label or null on the types with a
  // number, always null on the others.
  if (type === 'DOCUMENT') {
    if ('number' in node && node.number !== null) report('a DOCUMENT has no number');
  } else if (node.number !== null) {
    if (node.number === undefined) {
      report('missing number (a string or null)');
    } else if (!hasNumber(type)) {
      report(`a ${type} has no number, expected null`);
    } else if (typeof node.number !== 'string') {
      report('number must be a string or null');
    }
  }

  if (parentType !== null && !canBeChildOf(type, parentType)) {
    report(`a ${type} cannot be a child of ${parentType}`);
  }

  // Contents and format: both on a type with content, neither on a type without.
  if (hasContent(type)) {
    if (!isValidContents(node.contents)) {
      report(`contents must be an object of texts by language (${LANGUAGES.join(', ')})`);
    }
    if (typeof node.format !== 'string') {
      report('missing format');
    } else if (!canHaveFormat(type, node.format as NodeFormat)) {
      report(
        `format ${node.format} is not allowed on ${type} (allowed: ${ALLOWED_FORMATS[type].join(', ')})`
      );
    }
  } else {
    if ('contents' in node) report(`a ${type} has no content, so it must not have contents`);
    if ('format' in node) report(`a ${type} has no content, so it must not have a format`);
  }

  // Children: an array on a type that may hold some, no field at all on a leaf.
  if (!canHaveChildren(type)) {
    if ('children' in node) report(`a ${type} is a leaf, so it must not have children`);
    return;
  }
  if (!Array.isArray(node.children)) {
    report(`a ${type} needs a children array`);
    return;
  }
  for (const child of node.children) collectViolations(child, type, here, seenIds, found);
};

/** Every rule a node and its subtree break; empty when the node is valid. */
export const findNodeViolations = (obj: unknown): DocumentViolation[] => {
  const found: DocumentViolation[] = [];
  collectViolations(obj, null, null, new Set(), found);
  return found;
};

/**
 * Every type rule a document breaks, in document order; empty when it is valid. This is what
 * {@link isValidDocument} decides by, so the two never disagree.
 */
export const findDocumentViolations = (obj: unknown): DocumentViolation[] => {
  if ((obj as { type?: unknown } | null)?.type !== 'DOCUMENT') {
    return [{ path: 'document', message: 'the root must be a DOCUMENT' }];
  }
  return findNodeViolations(obj);
};

export const isValidNode = (obj: unknown): obj is DocumentNode => {
  return findNodeViolations(obj).length === 0;
};

export const isValidDocument = (obj: unknown): obj is DocumentRootNode => {
  return findDocumentViolations(obj).length === 0;
};

/**
 * What is wrong with a DocTree envelope: its own fields first, then the document's type rules.
 * A version other than {@link DOC_TREE_VERSION} is reported alone — the rest would be guesswork.
 */
export const findDocTreeEnvelopeViolations = (obj: unknown): DocumentViolation[] => {
  if (typeof obj !== 'object' || obj === null) {
    return [{ path: 'envelope', message: 'not a JSON object' }];
  }
  const env = obj as Record<string, unknown>;
  if (env.DocTreeVersion !== DOC_TREE_VERSION) {
    return [{ path: 'DocTreeVersion', message: `expected ${DOC_TREE_VERSION}` }];
  }
  const found: DocumentViolation[] = [];
  if (typeof env.metadata !== 'object' || env.metadata === null) {
    found.push({ path: 'metadata', message: 'missing' });
  } else if (!isValidContents((env.metadata as Record<string, unknown>).title)) {
    // Title shares the language-keyed shape of node `contents`, so we reuse the same validator.
    found.push({ path: 'metadata.title', message: 'must be an object of titles by language' });
  }
  return [...found, ...findDocumentViolations(env.document)];
};

export const isValidDocTreeEnvelope = (obj: unknown): obj is DocTreeEnvelope => {
  return findDocTreeEnvelopeViolations(obj).length === 0;
};

/**
 * ================================ 4. Example ================================
 */

export const exampleDocument: DocumentRootNode = {
  id: '001',
  type: 'DOCUMENT',
  children: [
    {
      id: '002',
      number: '1',
      type: 'HEADING',
      contents: { en: 'Introduction' },
      format: 'TEXT',
      children: [
        {
          id: '003',
          number: null,
          type: 'CONTENT',
          contents: { en: 'Lorem ipsum dolor sit amet, consectetur adipiscing elit.' },
          format: 'TEXT',
          children: [
            {
              id: '004',
              number: 'i.',
              type: 'FOOTNOTE',
              contents: { en: 'This is a footnote.', de: 'Dies ist eine Fussnote.' },
              format: 'TEXT',
            },
          ],
        },
      ],
    },
  ],
};
