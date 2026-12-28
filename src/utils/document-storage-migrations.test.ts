import { describe, expect, it } from 'vitest';
import type { StoredEntrySource } from './document-storage';
import { migrateEntry, SCHEMA_VERSION } from './document-storage-migrations';

const SOURCE: StoredEntrySource = {
  kind: 'pasted-text',
  mime: 'text/plain',
  bytes: 'hello',
  originalFilename: null,
};

const makeV1Entry = (tree: Record<string, unknown>) => ({
  id: 'entry-1',
  schemaVersion: 1,
  name: 'doc.docx',
  subtitle: null,
  language: 'de',
  tree,
  source: SOURCE,
  createdAt: 1,
  updatedAt: 2,
  byteSize: 0,
});

describe('document-storage-migrations', () => {
  it('exposes SCHEMA_VERSION = 4', () => {
    expect(SCHEMA_VERSION).toBe(4);
  });

  describe('v1 → v2 (issue #103: type uppercase)', () => {
    it('uppercases the root document type and bumps schemaVersion', () => {
      const v1 = makeV1Entry({ id: 'r', number: null, type: 'document', children: [] });
      const out = migrateEntry(v1);
      expect('status' in out).toBe(false);
      const entry = out as Extract<typeof out, { tree: unknown }>;
      expect(entry.schemaVersion).toBe(SCHEMA_VERSION);
      expect((entry.tree as { type: string }).type).toBe('DOCUMENT');
    });

    it('walks nested children (list → list_item → content → footnote)', () => {
      const v1 = makeV1Entry({
        id: 'r',
        number: null,
        type: 'document',
        children: [
          {
            id: 'list-1',
            number: null,
            type: 'list',
            children: [
              {
                id: 'li',
                number: '1.',
                type: 'list_item',
                children: [
                  {
                    id: 'c',
                    number: null,
                    type: 'content',
                    contents: { de: 'Hi' },
                    format: 'TEXT',
                    children: [
                      {
                        id: 'fn',
                        number: 'i.',
                        type: 'footnote',
                        contents: { de: 'note' },
                        format: 'TEXT',
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      });
      const out = migrateEntry(v1) as { tree: any };
      expect(out.tree.type).toBe('DOCUMENT');
      expect(out.tree.children[0].type).toBe('LIST');
      expect(out.tree.children[0].children[0].type).toBe('LIST_ITEM');
      expect(out.tree.children[0].children[0].children[0].type).toBe('CONTENT');
      expect(out.tree.children[0].children[0].children[0].children[0].type).toBe('FOOTNOTE');
    });

    it('uppercases heading and image types', () => {
      const v1 = makeV1Entry({
        id: 'r',
        number: null,
        type: 'document',
        children: [
          {
            id: 'h',
            number: '1',
            type: 'heading',
            contents: { de: 'T' },
            format: 'TEXT',
            children: [
              {
                id: 'img',
                number: null,
                type: 'image',
                contents: { de: 'i.png' },
                format: 'TEXT',
              },
            ],
          },
        ],
      });
      const out = migrateEntry(v1) as { tree: any };
      expect(out.tree.children[0].type).toBe('HEADING');
      expect(out.tree.children[0].children[0].type).toBe('IMAGE');
    });

    it('does not mutate the original raw entry', () => {
      const v1 = makeV1Entry({ id: 'r', number: null, type: 'document', children: [] });
      const snapshot = JSON.parse(JSON.stringify(v1));
      migrateEntry(v1);
      expect(v1).toEqual(snapshot);
    });

    it('produces a tree that passes isValidDocument', () => {
      const v1 = makeV1Entry({
        id: 'r',
        number: null,
        type: 'document',
        children: [
          {
            id: 'h',
            number: '1',
            type: 'heading',
            contents: { de: 'T' },
            format: 'TEXT',
            children: [],
          },
        ],
      });
      const out = migrateEntry(v1);
      expect('status' in out).toBe(false);
    });

    it('is idempotent on a mixed/already-upgraded tree', () => {
      // A v1 entry whose tree somehow already contains uppercase types (e.g. partial
      // hand-edit in storage) should still produce a fully-upgraded valid tree.
      const v1 = makeV1Entry({
        id: 'r',
        type: 'DOCUMENT',
        children: [
          {
            id: 'h',
            number: '1',
            type: 'heading', // mixed
            contents: { de: 'T' },
            format: 'TEXT',
            children: [],
          },
        ],
      });
      const out = migrateEntry(v1) as { tree: any };
      expect(out.tree.type).toBe('DOCUMENT');
      expect(out.tree.children[0].type).toBe('HEADING');
    });
  });

  describe('v2 → v3 (DocNode type rules)', () => {
    const makeV2Entry = (children: unknown[]) => ({
      ...makeV1Entry({ id: 'r', type: 'DOCUMENT', children }),
      schemaVersion: 2,
    });
    const treeOf = (out: unknown) => (out as { tree: { children: any[] } }).tree.children;

    it('bumps schemaVersion', () => {
      const out = migrateEntry(makeV2Entry([]));
      expect((out as { schemaVersion: number }).schemaVersion).toBe(SCHEMA_VERSION);
    });

    it('drops the dummy contents and format of a content group', () => {
      const out = migrateEntry(
        makeV2Entry([
          {
            id: 'g',
            number: '1',
            type: 'CONTENT_GROUP',
            format: 'TEXT',
            contents: {},
            children: [],
          },
        ])
      );
      expect(treeOf(out)).toEqual([
        { id: 'g', numbers: { de: '1' }, type: 'CONTENT_GROUP', children: [] },
      ]);
    });

    it('gives tables and definition lists a children array and no number', () => {
      const out = migrateEntry(
        makeV2Entry([
          { id: 't', number: '3', type: 'TABLE', format: 'MARKDOWN', contents: { de: '| a |' } },
          {
            id: 'd',
            number: null,
            type: 'DEFINITION_LIST',
            format: 'MARKDOWN',
            contents: { de: 'a :: b' },
          },
        ])
      );
      expect(treeOf(out)).toEqual([
        {
          id: 't',
          type: 'TABLE',
          format: 'MARKDOWN',
          contents: { de: '| a |' },
          children: [],
        },
        {
          id: 'd',
          type: 'DEFINITION_LIST',
          format: 'MARKDOWN',
          contents: { de: 'a :: b' },
          children: [],
        },
      ]);
    });

    it('clears the number of lists and images', () => {
      const out = migrateEntry(
        makeV2Entry([
          { id: 'l', number: 'A.', type: 'LIST', children: [] },
          { id: 'i', number: '1', type: 'IMAGE', format: 'TEXT', contents: { de: 'alt' } },
        ])
      );
      expect(treeOf(out).some((n) => 'number' in n || 'numbers' in n)).toBe(false);
    });

    it.each([
      ['CONTENT', 'MARKDOWN_INLINE', 'MARKDOWN_MINIMAL'],
      ['CONTENT', 'MARKDOWN', 'MARKDOWN_MINIMAL'],
      ['CONTENT', 'NEWLINES', 'NEWLINES'],
      ['HEADING', 'NEWLINES', 'TEXT'],
      ['HEADING', 'MARKDOWN_INLINE', 'MARKDOWN_MINIMAL'],
      ['HEADING', 'MARKDOWN_MINIMAL', 'MARKDOWN_MINIMAL'],
    ])('maps the format of a %s from %s to %s', (type, from, to) => {
      const out = migrateEntry(
        makeV2Entry([
          { id: 'n', number: null, type, format: from, contents: { de: 'x' }, children: [] },
        ])
      );
      expect('status' in out).toBe(false);
      expect(treeOf(out)[0].format).toBe(to);
      expect(treeOf(out)[0].contents).toEqual({ de: 'x' });
    });

    it('maps the formats of footnotes and images nested in the tree', () => {
      const out = migrateEntry(
        makeV2Entry([
          {
            id: 'c',
            number: null,
            type: 'CONTENT',
            format: 'TEXT',
            contents: { de: 'x' },
            children: [
              { id: 'f', number: '1', type: 'FOOTNOTE', format: 'NEWLINES', contents: { de: 'n' } },
              {
                id: 'f2',
                number: '2',
                type: 'FOOTNOTE',
                format: 'MARKDOWN_INLINE',
                contents: { de: '[a](b)' },
              },
            ],
          },
          { id: 'i', number: null, type: 'IMAGE', format: 'NEWLINES', contents: { de: 'alt' } },
        ])
      );
      const [content, image] = treeOf(out);
      expect(content.children.map((f: { format: string }) => f.format)).toEqual([
        'TEXT',
        'MARKDOWN_MINIMAL',
      ]);
      expect(image.format).toBe('TEXT');
    });

    it('does not mutate the stored record', () => {
      const v2 = makeV2Entry([
        { id: 'g', number: '1', type: 'CONTENT_GROUP', format: 'TEXT', contents: {}, children: [] },
      ]);
      const snapshot = structuredClone(v2);
      migrateEntry(v2);
      expect(v2).toEqual(snapshot);
    });

    it('leaves a tree whose structure breaks the rules incompatible (nothing is moved)', () => {
      const out = migrateEntry(
        makeV2Entry([
          { id: 'f', number: '1', type: 'FOOTNOTE', format: 'TEXT', contents: { de: 'loose' } },
        ])
      );
      expect('status' in out && out.status).toBe('incompatible');
    });
  });

  describe('v3 → v4 (numbers by language)', () => {
    it('gives each node its number in its own languages', () => {
      const heading = { type: 'HEADING', format: 'TEXT', contents: { de: 'Zweck', fr: 'But' } };
      const out = migrateEntry({
        ...makeV1Entry({
          id: 'r',
          type: 'DOCUMENT',
          children: [{ ...heading, id: 'h', number: '1', children: [] }],
        }),
        schemaVersion: 3,
      });
      expect(out).toMatchObject({
        schemaVersion: 4,
        tree: { children: [{ ...heading, id: 'h', numbers: { de: '1', fr: '1' } }] },
      });
    });
  });

  describe('passthrough and incompatibility', () => {
    it('passes through a current record unchanged', () => {
      const current = {
        ...makeV1Entry({ id: 'r', type: 'DOCUMENT', children: [] }),
        schemaVersion: SCHEMA_VERSION,
      };
      expect(migrateEntry(current)).toEqual(current);
    });

    it('flags an entry with a future schemaVersion as incompatible', () => {
      const future = {
        ...makeV1Entry({ id: 'r', number: null, type: 'document', children: [] }),
        schemaVersion: 999,
      };
      const out = migrateEntry(future);
      expect('status' in out && out.status).toBe('incompatible');
    });

    it('flags an entry with no schemaVersion as incompatible', () => {
      const v0 = makeV1Entry({ id: 'r', number: null, type: 'document', children: [] }) as Record<
        string,
        unknown
      >;
      delete v0.schemaVersion;
      const out = migrateEntry(v0);
      expect('status' in out && out.status).toBe('incompatible');
    });
  });
});
