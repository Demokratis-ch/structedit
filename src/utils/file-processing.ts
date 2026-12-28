import * as mammoth from 'mammoth';
import type { DocumentRootNode, DocumentViolation, LocalizedText } from '../types/document';
import {
  DOC_TREE_VERSION,
  findDocTreeEnvelopeViolations,
  isValidDocTreeEnvelope,
} from '../types/document';
import type { StoredEntrySource } from './document-storage';
import { generateId, parseHtmlLegalToTree, stripFileExtension } from './document-utils';
import { upgradeNumbers } from './numbers';

export interface ProcessedDocument {
  doc: DocumentRootNode;
  sourceUrl: string | null;
  html?: string;
  /** Bytes + metadata needed to persist the entry and rebuild the preview later. */
  source: StoredEntrySource;
  /** Display name: filename for uploads, generated "Untitled (...)" for pasted text. */
  name: string;
  /** First ~40 chars of the source for pasted text; null for files. */
  subtitle: string | null;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function generateUntitledName(at: Date = new Date()): string {
  return `Untitled (${at.getFullYear()}-${pad2(at.getMonth() + 1)}-${pad2(at.getDate())} ${pad2(at.getHours())}:${pad2(at.getMinutes())})`;
}

export function makePastedSubtitle(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length <= 40) return trimmed;
  // Take the first 40 chars then extend to the next word boundary so we don't
  // truncate mid-word. Append " ..." to signal the truncation.
  let cut = 40;
  while (cut < trimmed.length && /\S/.test(trimmed[cut])) cut++;
  return `${trimmed.slice(0, cut)} ...`;
}

export function createPlainTextDocument(text: string): DocumentRootNode {
  const lines = text.split('\n').filter((line) => line.trim().length > 0);
  return {
    id: generateId(),
    type: 'DOCUMENT',
    children:
      lines.length > 0
        ? lines.map((line) => ({
            id: generateId(),
            numbers: {},
            type: 'CONTENT' as const,
            format: 'TEXT' as const,
            contents: { de: line.trim() },
            children: [],
          }))
        : [
            {
              id: generateId(),
              numbers: {},
              type: 'CONTENT' as const,
              format: 'TEXT' as const,
              contents: { de: '' },
              children: [],
            },
          ],
  };
}

const HTML_DETECT_REGEX = /<(?=.*? .*?\/?>|br|hr|input|!--|!DOCTYPE)[a-z]+.*?>|<([a-z]+).*?<\/\1>/i;

export function processTextInput(text: string): ProcessedDocument {
  const isHtml = HTML_DETECT_REGEX.test(text);
  const name = generateUntitledName();
  const subtitle = makePastedSubtitle(text);

  if (isHtml) {
    try {
      const doc = parseHtmlLegalToTree(text);
      const blob = new Blob([text], { type: 'text/html' });
      const sourceUrl = URL.createObjectURL(blob);
      return {
        doc,
        sourceUrl,
        html: text,
        source: { kind: 'pasted-text', mime: 'text/html', bytes: text, originalFilename: null },
        name,
        subtitle,
      };
    } catch (e) {
      console.error('Failed to parse HTML', e);
      // Fallback to plain text if HTML parsing fails
      return {
        doc: createPlainTextDocument(text),
        sourceUrl: null,
        source: { kind: 'pasted-text', mime: 'text/plain', bytes: text, originalFilename: null },
        name,
        subtitle,
      };
    }
  }

  return {
    doc: createPlainTextDocument(text),
    sourceUrl: null,
    source: { kind: 'pasted-text', mime: 'text/plain', bytes: text, originalFilename: null },
    name,
    subtitle,
  };
}

/**
 * Build a {@link ProcessedDocument} from an HTML string. Shared by the file-upload path
 * ({@link processHtmlFile}) and the `loadFile` URL path, so fetched HTML goes through the
 * identical parse + source-blob pipeline. The caller supplies the display name, original
 * filename (null for fetched documents), and source kind.
 */
export function processHtmlString(
  html: string,
  options: { name: string; originalFilename: string | null; kind?: StoredEntrySource['kind'] }
): ProcessedDocument {
  const blob = new Blob([html], { type: 'text/html' });
  const sourceUrl = URL.createObjectURL(blob);
  const doc = parseHtmlLegalToTree(html);
  return {
    doc,
    sourceUrl,
    html,
    source: {
      kind: options.kind ?? 'html',
      mime: 'text/html',
      bytes: html,
      originalFilename: options.originalFilename,
    },
    name: options.name,
    subtitle: null,
  };
}

export async function processHtmlFile(file: File): Promise<ProcessedDocument> {
  const html = await file.text();
  return processHtmlString(html, { name: file.name, originalFilename: file.name });
}

/** Prefer the German title, then any other localized title value, then the filename. */
function pickEnvelopeName(title: LocalizedText, filename: string): string {
  const candidates = [title.de, ...Object.values(title)];
  const named = candidates.find((v): v is string => typeof v === 'string' && v.trim().length > 0);
  return named?.trim() ?? stripFileExtension(filename);
}

/**
 * Build a {@link ProcessedDocument} from a DocTree envelope JSON string. Shared by the
 * `.json` file-upload path ({@link processJsonEnvelopeFile}) and the `loadFile` URL path.
 * `name` is the fallback display name (the envelope's localized title wins) and the label
 * used in error messages; `originalFilename` is null for fetched documents.
 *
 * A DocTree JSON *is* the document tree — there is no separate "original" document — so
 * `sourceUrl` is null and `html` is omitted, which makes the editor show only the rendered
 * Preview (no Original tab). The raw JSON text is kept as the persisted source bytes so the
 * entry still round-trips through IndexedDB.
 *
 * Throws on malformed JSON, a structurally invalid envelope, or a `DocTreeVersion` mismatch.
 */
/** How many violations an error message spells out; the rest are counted. */
export const VIOLATIONS_SHOWN = 5;

/** The first few violations as lines, then how many more there are. */
export function describeViolations(violations: DocumentViolation[]): string[] {
  const lines = violations.slice(0, VIOLATIONS_SHOWN).map((v) => `${v.path}: ${v.message}`);
  const rest = violations.length - VIOLATIONS_SHOWN;
  return rest > 0 ? [...lines, `… and ${rest} more`] : lines;
}

/**
 * A DocTree envelope that breaks the type rules. The message says what is wrong (the upload
 * screen shows it as it is); `violations` holds all of it for a surface that lays it out itself.
 */
export class InvalidDocTreeError extends Error {
  constructor(
    name: string,
    readonly violations: DocumentViolation[]
  ) {
    super(
      [
        `"${name}" is not a valid StructEdit document (DocTree envelope).`,
        ...describeViolations(violations),
      ].join('\n')
    );
    this.name = 'InvalidDocTreeError';
  }
}

const upgradeV1Envelope = (envelope: Record<string, unknown>): Record<string, unknown> => ({
  ...envelope,
  DocTreeVersion: DOC_TREE_VERSION,
  document: upgradeNumbers(envelope.document),
});

export function processJsonEnvelopeString(
  raw: string,
  options: { name: string; originalFilename: string | null }
): ProcessedDocument {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`"${options.name}" is not valid JSON.`);
  }

  // v1 is upgraded. Another *numeric* version gets a targeted message rather than the
  // generic "not a valid document" below (which `isValidDocTreeEnvelope` would also reject
  // on). A non-numeric DocTreeVersion is malformed, not a real version, so it intentionally
  // falls through to the generic envelope error.
  const version = (parsed as { DocTreeVersion?: unknown } | null)?.DocTreeVersion;
  if (version === 1) {
    parsed = upgradeV1Envelope(parsed as Record<string, unknown>);
  } else if (typeof version === 'number' && version !== DOC_TREE_VERSION) {
    throw new Error(
      `"${options.name}" was created by an incompatible version of StructEdit ` +
        `(DocTree v${version}; this version reads v1 and v${DOC_TREE_VERSION}).`
    );
  }

  const violations = findDocTreeEnvelopeViolations(parsed);
  if (violations.length > 0 || !isValidDocTreeEnvelope(parsed)) {
    throw new InvalidDocTreeError(options.name, violations);
  }

  return {
    doc: parsed.document,
    sourceUrl: null,
    source: {
      kind: 'json-envelope',
      mime: 'application/json',
      bytes: raw,
      originalFilename: options.originalFilename,
    },
    name: pickEnvelopeName(parsed.metadata.title, options.name),
    subtitle: null,
  };
}

/** Re-import a DocTree envelope JSON previously produced by StructEdit's "Download JSON". */
export async function processJsonEnvelopeFile(file: File): Promise<ProcessedDocument> {
  const raw = await file.text();
  return processJsonEnvelopeString(raw, { name: file.name, originalFilename: file.name });
}

/**
 * Derive a display name for a document fetched from a signed URL. Uses the last path
 * segment (the `<uuid>` from `/file/<uuid>`), ignoring the query string, and falls back
 * to a generic name when there is no usable segment or the URL doesn't parse.
 */
export function deriveNameFromUrl(url: string): string {
  try {
    const { pathname } = new URL(url);
    const last = pathname.split('/').filter(Boolean).pop();
    return last ? decodeURIComponent(last) : 'Demokratis document';
  } catch {
    return 'Demokratis document';
  }
}

const MAMMOTH_STYLE_MAP = [
  "p[style-name='Erlasstitel'] => h1:fresh",
  "p[style-name='Titel Arbeitsversion'] => h1:fresh",
  "p[style-name='Abschnittstitel'] => h2:fresh",
  "p[style-name='Artikeltitel'] => h3:fresh",
  "p[style-name='Artikeltitel-Änderung'] => h3:fresh",
  "p[style-name='Ingress'] => p.ingress",
  "r[style-name='Fett'] => strong",
];

export async function processDocxFile(file: File): Promise<ProcessedDocument> {
  const arrayBuffer = await file.arrayBuffer();
  // Browser mammoth uses `arrayBuffer`, Node mammoth uses `buffer` — pass both
  const input: Record<string, unknown> = { arrayBuffer };
  if (typeof Buffer !== 'undefined') {
    input.buffer = Buffer.from(arrayBuffer);
  }
  const result = await mammoth.convertToHtml(
    input as unknown as Parameters<typeof mammoth.convertToHtml>[0],
    {
      styleMap: MAMMOTH_STYLE_MAP,
    }
  );
  const html = result.value;

  if (result.messages.length > 0) {
    console.warn('Mammoth conversion warnings:', result.messages);
  }

  const blob = new Blob([html], { type: 'text/html' });
  const sourceUrl = URL.createObjectURL(blob);
  const doc = parseHtmlLegalToTree(html);
  return {
    doc,
    sourceUrl,
    html,
    // Store the *converted HTML*, not the original DOCX bytes: the preview pane
    // renders the persisted blob inline, and browsers won't render
    // application/vnd.openxmlformats-officedocument.wordprocessingml.document —
    // Firefox offers it for download instead. `kind: 'docx'` still records that
    // the origin was DOCX. The original .docx is not used anywhere else.
    source: {
      kind: 'docx',
      mime: 'text/html',
      bytes: html,
      originalFilename: file.name,
    },
    name: file.name,
    subtitle: null,
  };
}

export async function processPdfFile(_file: File): Promise<ProcessedDocument> {
  // PDF Handling via Docling API (Fallback/Alternative)
  throw new Error('TODO: set up backend for PDF conversion');

  // placeholder for future PDF conversion implementation:
  //
  // const apiEndpoint = 'https://example.com/v1/convert/file'; // TODO: read endpoint from config/env
  // const formData = new FormData();
  // formData.append('files', _file);
  // formData.append('to_formats', 'html');

  // // 5s timeout per @safety-officer protocol
  // const controller = new AbortController();
  // const timeoutId = setTimeout(() => controller.abort(), 10000); // Increased to 10s for PDF

  // const response = await fetch(apiEndpoint, {
  //   method: 'POST',
  //   body: formData,
  //   signal: controller.signal,
  // });

  // clearTimeout(timeoutId);

  // if (!response.ok) {
  //   const err = await response.text();
  //   throw new Error(`Conversion failed: ${response.status} ${err}`);
  // }

  // const result = await response.json();
  // if (result?.document?.html_content) {
  //   const htmlContent = result.document.html_content;
  //   const documentUrl = URL.createObjectURL(_file);
  //   const doc = parseHtmlLegalToTree(htmlContent);
  //   return { doc, sourceUrl: documentUrl, html: htmlContent };
  // }
  // throw new Error('Invalid response format');
}

export async function processFile(file: File): Promise<ProcessedDocument> {
  const nameLower = file.name.toLowerCase();

  if (
    nameLower.endsWith('.docx') ||
    file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return processDocxFile(file);
  }

  if (nameLower.endsWith('.html') || nameLower.endsWith('.htm') || file.type === 'text/html') {
    return processHtmlFile(file);
  }

  if (nameLower.endsWith('.pdf') || file.type === 'application/pdf') {
    return processPdfFile(file);
  }

  if (nameLower.endsWith('.json') || file.type === 'application/json') {
    return processJsonEnvelopeFile(file);
  }

  throw new Error(`Unsupported file type: ${file.name}`);
}
