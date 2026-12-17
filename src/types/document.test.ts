import { describe, expect, it } from 'vitest';
import {
  ALLOWED_FORMATS,
  type BlockDocumentNode,
  type ContentDocumentNode,
  type ContentGroupDocumentNode,
  canBeChildOf,
  canHaveChildren,
  canHaveFormat,
  DEFAULT_FORMAT,
  type DefaultSetNode,
  type DefinitionListDocumentNode,
  DOC_TREE_VERSION,
  type DocumentChildNode,
  type DocumentNode,
  type DocumentRootNode,
  exampleDocument,
  type FootnoteDocumentNode,
  findDocumentViolations,
  HAS_NUMBER,
  type HeadingDocumentNode,
  hasContent,
  hasNumber,
  type ImageDocumentNode,
  isValidDocTreeEnvelope,
  isValidDocument,
  isValidNode,
  type ListDocumentNode,
  type ListItemDocumentNode,
  type NodeFormat,
  type NumberedDocumentNode,
  type ParentDocumentNode,
  type ReadonlyDocumentNode,
  type TableDocumentNode,
} from './document';

/**
 * ============================ Type-level assertions (issue #104) ============================
 * These are erased at runtime; they are verified by `npm run typecheck` (tsc). They lock the
 * per-node-type interface shapes so the module stays a faithful reference for the DocTree format.
 */
type Expect<T extends true> = T;
type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type HasKey<T, K extends PropertyKey> = K extends keyof T ? true : false;

// Collected into one (non-exported) tuple so tsc checks them without exporting from a test module.
type _TypeAssertions = [
  // Each node type owns its own `type` discriminant.
  Expect<Equal<DocumentRootNode['type'], 'DOCUMENT'>>,
  Expect<Equal<ListDocumentNode['type'], 'LIST'>>,
  Expect<Equal<ListItemDocumentNode['type'], 'LIST_ITEM'>>,
  Expect<Equal<HeadingDocumentNode['type'], 'HEADING'>>,
  Expect<Equal<ContentDocumentNode['type'], 'CONTENT'>>,
  Expect<Equal<FootnoteDocumentNode['type'], 'FOOTNOTE'>>,
  Expect<Equal<ImageDocumentNode['type'], 'IMAGE'>>,
  // The document root has no `number`; every other node type does.
  Expect<Equal<HasKey<DocumentRootNode, 'number'>, false>>,
  Expect<Equal<HasKey<ListDocumentNode, 'number'>, true>>,
  Expect<Equal<HasKey<HeadingDocumentNode, 'number'>, true>>,
  Expect<Equal<HasKey<FootnoteDocumentNode, 'number'>, true>>,
  // On the types without a number the field is always null.
  Expect<Equal<ListDocumentNode['number'], null>>,
  Expect<Equal<TableDocumentNode['number'], null>>,
  Expect<Equal<DefinitionListDocumentNode['number'], null>>,
  Expect<Equal<ImageDocumentNode['number'], null>>,
  Expect<Equal<ContentGroupDocumentNode['number'], string | null>>,
  // A content group has no text of its own.
  Expect<Equal<HasKey<ContentGroupDocumentNode, 'contents'>, false>>,
  Expect<Equal<HasKey<ContentGroupDocumentNode, 'format'>, false>>,
  // `DocumentNode` is the union of all eleven per-type interfaces.
  Expect<
    Equal<
      DocumentNode,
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
      | ContentGroupDocumentNode
    >
  >,
  // `NumberedDocumentNode` is exactly the non-root nodes, and every one carries a `number`.
  Expect<Equal<HasKey<NumberedDocumentNode, 'number'>, true>>,
  Expect<Equal<Extract<NumberedDocumentNode, DocumentRootNode>, never>>,
  // Each `children` field is typed to its exact allowed child union (issue #114): the parent→child
  // rules `ALLOWED_CHILDREN`/`canBeChildOf` enforce at runtime are now also encoded in the types.
  Expect<Equal<ListDocumentNode['children'], ListItemDocumentNode[]>>,
  Expect<Equal<ContentDocumentNode['children'], FootnoteDocumentNode[]>>,
  Expect<Equal<TableDocumentNode['children'], FootnoteDocumentNode[]>>,
  Expect<Equal<DefinitionListDocumentNode['children'], FootnoteDocumentNode[]>>,
  Expect<Equal<DocumentRootNode['children'], DocumentChildNode[]>>,
  Expect<Equal<HeadingDocumentNode['children'], BlockDocumentNode[]>>,
  Expect<Equal<ListItemDocumentNode['children'], DefaultSetNode[]>>,
  Expect<Equal<ContentGroupDocumentNode['children'], DefaultSetNode[]>>,
  // The default set, and what the root holds on top of it; a heading also takes footnotes.
  Expect<
    Equal<
      DefaultSetNode,
      | ListDocumentNode
      | ContentDocumentNode
      | ImageDocumentNode
      | TableDocumentNode
      | DefinitionListDocumentNode
      | ReadonlyDocumentNode
    >
  >,
  Expect<Equal<DocumentChildNode, HeadingDocumentNode | ContentGroupDocumentNode | DefaultSetNode>>,
  // `BlockDocumentNode` is the block-level union; `ParentDocumentNode` is exactly the nodes that
  // carry `children` (every node type except the leaves).
  Expect<
    Equal<
      BlockDocumentNode,
      | HeadingDocumentNode
      | ListDocumentNode
      | ContentDocumentNode
      | FootnoteDocumentNode
      | ImageDocumentNode
      | TableDocumentNode
      | DefinitionListDocumentNode
      | ReadonlyDocumentNode
      | ContentGroupDocumentNode
    >
  >,
  Expect<
    Equal<
      Exclude<DocumentNode, ParentDocumentNode>,
      FootnoteDocumentNode | ImageDocumentNode | ReadonlyDocumentNode
    >
  >,
  Expect<Equal<ReadonlyDocumentNode['number'], null>>,
];

describe('Document validation', () => {
  it('validates the example document', () => {
    expect(isValidDocument(exampleDocument)).toBe(true);
  });

  describe('SCREAMING_SNAKE_CASE type values (issue #103)', () => {
    it('accepts an uppercase HEADING node', () => {
      expect(
        isValidNode({
          id: '1',
          number: null,
          type: 'HEADING',
          contents: { en: 'Title' },
          children: [],
          format: 'TEXT',
        })
      ).toBe(true);
    });

    it('rejects a lowercase heading node (legacy form)', () => {
      expect(
        isValidNode({
          id: '1',
          number: null,
          type: 'heading',
          contents: { en: 'Title' },
          children: [],
          format: 'TEXT',
        })
      ).toBe(false);
    });

    it('accepts an uppercase DOCUMENT root', () => {
      expect(
        isValidDocument({
          id: '1',
          type: 'DOCUMENT',
          children: [],
        })
      ).toBe(true);
    });

    it('rejects a lowercase document root (legacy form)', () => {
      expect(
        isValidDocument({
          id: '1',
          number: null,
          type: 'document',
          children: [],
        })
      ).toBe(false);
    });

    it('accepts a LIST containing a LIST_ITEM (uppercase)', () => {
      expect(
        isValidDocument({
          id: '1',
          type: 'DOCUMENT',
          children: [
            {
              id: '2',
              number: null,
              type: 'LIST',
              children: [
                {
                  id: '3',
                  number: '1.',
                  type: 'LIST_ITEM',
                  children: [
                    {
                      id: '4',
                      number: null,
                      type: 'CONTENT',
                      contents: { en: 'Item' },
                      children: [],
                      format: 'TEXT',
                    },
                  ],
                },
              ],
            },
          ],
        })
      ).toBe(true);
    });
  });

  it('validates individual nodes', () => {
    expect(
      isValidNode({
        id: '1',
        number: null,
        type: 'CONTENT',
        contents: { en: 'Hello' },
        children: [],
        format: 'TEXT',
      })
    ).toBe(true);
  });

  it('rejects nodes with invalid type', () => {
    expect(
      isValidNode({
        id: '1',
        number: null,
        type: 'invalid',
        contents: {},
      })
    ).toBe(false);
  });

  it('rejects nodes with duplicate ids', () => {
    expect(
      isValidDocument({
        id: '1',
        type: 'DOCUMENT',
        children: [
          { id: '2', number: null, type: 'CONTENT', contents: { en: 'A' }, children: [] },
          { id: '2', number: null, type: 'CONTENT', contents: { en: 'B' }, children: [] },
        ],
      })
    ).toBe(false);
  });

  it('rejects list_item outside of list', () => {
    expect(
      isValidDocument({
        id: '1',
        type: 'DOCUMENT',
        children: [
          {
            id: '2',
            number: null,
            type: 'LIST_ITEM',
            children: [
              { id: '3', number: null, type: 'CONTENT', contents: { en: 'Item' }, children: [] },
            ],
          },
        ],
      })
    ).toBe(false);
  });

  it('accepts list_item inside list', () => {
    expect(
      isValidDocument({
        id: '1',
        type: 'DOCUMENT',
        children: [
          {
            id: '2',
            number: null,
            type: 'LIST',
            children: [
              {
                id: '3',
                number: '1.',
                type: 'LIST_ITEM',
                children: [
                  {
                    id: '4',
                    number: null,
                    type: 'CONTENT',
                    contents: { en: 'Item' },
                    children: [],
                    format: 'TEXT',
                  },
                ],
              },
            ],
          },
        ],
      })
    ).toBe(true);
  });

  it('rejects list_item with contents property (old leaf structure)', () => {
    expect(
      isValidDocument({
        id: '1',
        type: 'DOCUMENT',
        children: [
          {
            id: '2',
            number: null,
            type: 'LIST',
            children: [{ id: '3', number: '1.', type: 'LIST_ITEM', contents: { en: 'Item' } }],
          },
        ],
      })
    ).toBe(false);
  });

  it('rejects container nodes with contents', () => {
    expect(
      isValidNode({
        id: '1',
        type: 'DOCUMENT',
        children: [],
        contents: { en: 'Should not have this' },
      })
    ).toBe(false);
  });

  it('rejects leaf nodes with children', () => {
    expect(
      isValidNode({
        id: '1',
        number: null,
        type: 'IMAGE',
        contents: { en: 'image.png' },
        children: [],
      })
    ).toBe(false);
  });

  it('rejects invalid language keys in contents', () => {
    expect(
      isValidNode({
        id: '1',
        number: null,
        type: 'CONTENT',
        contents: { xyz: 'Invalid language' },
      })
    ).toBe(false);
  });

  it('accepts footnote as a leaf node with contents', () => {
    expect(
      isValidNode({
        id: '1',
        number: 'i.',
        type: 'FOOTNOTE',
        contents: { en: 'This is a footnote.' },
        format: 'TEXT',
      })
    ).toBe(true);
  });

  it('rejects footnote with children (old container structure)', () => {
    expect(
      isValidNode({
        id: '1',
        number: 'i.',
        type: 'FOOTNOTE',
        children: [{ id: '2', number: null, type: 'CONTENT', contents: { en: 'Text' } }],
      })
    ).toBe(false);
  });
});

describe('DOCUMENT number-field rules (issue #104)', () => {
  it('accepts a DOCUMENT root with no number field', () => {
    expect(isValidDocument({ id: '1', type: 'DOCUMENT', children: [] })).toBe(true);
  });

  it('rejects a DOCUMENT root carrying a real (string) number', () => {
    expect(isValidDocument({ id: '1', number: 'X', type: 'DOCUMENT', children: [] })).toBe(false);
  });

  it('still accepts a legacy DOCUMENT root with number: null', () => {
    // Persisted documents created before the field was removed still carry `number: null`.
    expect(isValidDocument({ id: '1', number: null, type: 'DOCUMENT', children: [] })).toBe(true);
  });

  it('still rejects a non-DOCUMENT node that omits the number field', () => {
    // Guards against an over-broad loosening: only the document root may drop number.
    expect(
      isValidNode({
        id: '1',
        type: 'CONTENT',
        contents: { en: 'x' },
        children: [],
        format: 'TEXT',
      })
    ).toBe(false);
  });
});

describe('canBeChildOf', () => {
  describe('document parent', () => {
    it('allows heading as child of document', () => {
      expect(canBeChildOf('HEADING', 'DOCUMENT')).toBe(true);
    });

    it('allows list as child of document', () => {
      expect(canBeChildOf('LIST', 'DOCUMENT')).toBe(true);
    });

    it('allows content as child of document', () => {
      expect(canBeChildOf('CONTENT', 'DOCUMENT')).toBe(true);
    });

    it('rejects footnote as child of document', () => {
      expect(canBeChildOf('FOOTNOTE', 'DOCUMENT')).toBe(false);
    });

    it('allows image as child of document', () => {
      expect(canBeChildOf('IMAGE', 'DOCUMENT')).toBe(true);
    });

    it('rejects list_item as child of document', () => {
      expect(canBeChildOf('LIST_ITEM', 'DOCUMENT')).toBe(false);
    });
  });

  describe('heading parent', () => {
    it('allows heading as child of heading', () => {
      expect(canBeChildOf('HEADING', 'HEADING')).toBe(true);
    });

    it('allows list as child of heading', () => {
      expect(canBeChildOf('LIST', 'HEADING')).toBe(true);
    });

    it('allows content as child of heading', () => {
      expect(canBeChildOf('CONTENT', 'HEADING')).toBe(true);
    });

    it('allows footnote as child of heading', () => {
      expect(canBeChildOf('FOOTNOTE', 'HEADING')).toBe(true);
    });

    it('allows image as child of heading', () => {
      expect(canBeChildOf('IMAGE', 'HEADING')).toBe(true);
    });

    it('rejects list_item as child of heading', () => {
      expect(canBeChildOf('LIST_ITEM', 'HEADING')).toBe(false);
    });
  });

  describe('list parent', () => {
    it('allows list_item as child of list', () => {
      expect(canBeChildOf('LIST_ITEM', 'LIST')).toBe(true);
    });

    it('rejects heading as child of list', () => {
      expect(canBeChildOf('HEADING', 'LIST')).toBe(false);
    });

    it('rejects content as child of list', () => {
      expect(canBeChildOf('CONTENT', 'LIST')).toBe(false);
    });

    it('rejects list as child of list', () => {
      expect(canBeChildOf('LIST', 'LIST')).toBe(false);
    });

    it('rejects footnote as child of list', () => {
      expect(canBeChildOf('FOOTNOTE', 'LIST')).toBe(false);
    });

    it('rejects image as child of list', () => {
      expect(canBeChildOf('IMAGE', 'LIST')).toBe(false);
    });
  });

  describe('list_item parent', () => {
    it('allows content as child of list_item', () => {
      expect(canBeChildOf('CONTENT', 'LIST_ITEM')).toBe(true);
    });

    it('rejects heading as child of list_item', () => {
      expect(canBeChildOf('HEADING', 'LIST_ITEM')).toBe(false);
    });

    it('allows nested list as child of list_item', () => {
      expect(canBeChildOf('LIST', 'LIST_ITEM')).toBe(true);
    });

    it('rejects footnote as child of list_item', () => {
      expect(canBeChildOf('FOOTNOTE', 'LIST_ITEM')).toBe(false);
    });

    it('rejects content group as child of list_item', () => {
      expect(canBeChildOf('CONTENT_GROUP', 'LIST_ITEM')).toBe(false);
    });

    it('allows image as child of list_item', () => {
      expect(canBeChildOf('IMAGE', 'LIST_ITEM')).toBe(true);
    });

    it('rejects list_item as direct child of list_item', () => {
      expect(canBeChildOf('LIST_ITEM', 'LIST_ITEM')).toBe(false);
    });
  });

  describe('null parent (root level)', () => {
    it('allows heading at root level', () => {
      expect(canBeChildOf('HEADING', null)).toBe(true);
    });

    it('allows content at root level', () => {
      expect(canBeChildOf('CONTENT', null)).toBe(true);
    });

    it('allows list at root level', () => {
      expect(canBeChildOf('LIST', null)).toBe(true);
    });

    it('rejects list_item at root level', () => {
      expect(canBeChildOf('LIST_ITEM', null)).toBe(false);
    });
  });
});

describe('Document validation - parent-child rules', () => {
  it('rejects content directly inside list', () => {
    expect(
      isValidDocument({
        id: '1',
        type: 'DOCUMENT',
        children: [
          {
            id: '2',
            number: null,
            type: 'LIST',
            children: [
              {
                id: '3',
                number: null,
                type: 'CONTENT',
                contents: { en: 'Invalid!' },
                children: [],
              },
            ],
          },
        ],
      })
    ).toBe(false);
  });

  it('rejects heading directly inside list', () => {
    expect(
      isValidDocument({
        id: '1',
        type: 'DOCUMENT',
        children: [
          {
            id: '2',
            number: null,
            type: 'LIST',
            children: [
              { id: '3', number: '1', type: 'HEADING', contents: { en: 'Invalid!' }, children: [] },
            ],
          },
        ],
      })
    ).toBe(false);
  });

  it('rejects nested list directly inside list (must be inside list_item)', () => {
    expect(
      isValidDocument({
        id: '1',
        type: 'DOCUMENT',
        children: [
          {
            id: '2',
            number: null,
            type: 'LIST',
            children: [
              {
                id: '3',
                number: null,
                type: 'LIST',
                children: [
                  {
                    id: '4',
                    number: '1.',
                    type: 'LIST_ITEM',
                    children: [
                      {
                        id: '5',
                        number: null,
                        type: 'CONTENT',
                        contents: { en: 'Item' },
                        children: [],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      })
    ).toBe(false);
  });

  it('rejects footnote directly inside list', () => {
    expect(
      isValidDocument({
        id: '1',
        type: 'DOCUMENT',
        children: [
          {
            id: '2',
            number: null,
            type: 'LIST',
            children: [{ id: '3', number: 'i.', type: 'FOOTNOTE', contents: { en: 'Invalid' } }],
          },
        ],
      })
    ).toBe(false);
  });

  it('rejects image directly inside list', () => {
    expect(
      isValidDocument({
        id: '1',
        type: 'DOCUMENT',
        children: [
          {
            id: '2',
            number: null,
            type: 'LIST',
            children: [{ id: '3', number: null, type: 'IMAGE', contents: { en: 'image.png' } }],
          },
        ],
      })
    ).toBe(false);
  });

  it('accepts nested list inside list_item', () => {
    expect(
      isValidDocument({
        id: '1',
        type: 'DOCUMENT',
        children: [
          {
            id: '2',
            number: null,
            type: 'LIST',
            children: [
              {
                id: '3',
                number: '1.',
                type: 'LIST_ITEM',
                children: [
                  {
                    id: '4',
                    number: null,
                    type: 'CONTENT',
                    contents: { en: 'Item' },
                    children: [],
                    format: 'TEXT',
                  },
                  {
                    id: '5',
                    number: null,
                    type: 'LIST',
                    children: [
                      {
                        id: '6',
                        number: 'a.',
                        type: 'LIST_ITEM',
                        children: [
                          {
                            id: '7',
                            number: null,
                            type: 'CONTENT',
                            contents: { en: 'Nested' },
                            children: [],
                            format: 'TEXT',
                          },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      })
    ).toBe(true);
  });

  it('accepts footnote inside heading', () => {
    expect(
      isValidDocument({
        id: '1',
        type: 'DOCUMENT',
        children: [
          {
            id: '2',
            number: '1',
            type: 'HEADING',
            contents: { en: 'Title' },
            format: 'TEXT',
            children: [
              {
                id: '3',
                number: 'i.',
                type: 'FOOTNOTE',
                contents: { en: 'Note' },
                format: 'TEXT',
              },
            ],
          },
        ],
      })
    ).toBe(true);
  });

  it('accepts image inside list_item', () => {
    expect(
      isValidDocument({
        id: '1',
        type: 'DOCUMENT',
        children: [
          {
            id: '2',
            number: null,
            type: 'LIST',
            children: [
              {
                id: '3',
                number: '1.',
                type: 'LIST_ITEM',
                children: [
                  {
                    id: '4',
                    number: null,
                    type: 'IMAGE',
                    contents: { en: 'image.png' },
                    format: 'TEXT',
                  },
                ],
              },
            ],
          },
        ],
      })
    ).toBe(true);
  });
});

describe('Content node as hybrid type (with footnote children)', () => {
  it('accepts content node with empty children array', () => {
    expect(
      isValidNode({
        id: '1',
        number: null,
        type: 'CONTENT',
        contents: { en: 'Hello' },
        children: [],
        format: 'TEXT',
      })
    ).toBe(true);
  });

  it('accepts content node with footnote children', () => {
    expect(
      isValidNode({
        id: '1',
        number: null,
        type: 'CONTENT',
        contents: { en: 'Text with footnote' },
        format: 'TEXT',
        children: [
          {
            id: '2',
            number: 'i.',
            type: 'FOOTNOTE',
            contents: { en: 'Footnote text' },
            format: 'TEXT',
          },
        ],
      })
    ).toBe(true);
  });

  it('accepts content node with multiple footnote children', () => {
    expect(
      isValidNode({
        id: '1',
        number: null,
        type: 'CONTENT',
        contents: { en: 'Text' },
        format: 'TEXT',
        children: [
          { id: '2', number: 'i.', type: 'FOOTNOTE', contents: { en: 'First' }, format: 'TEXT' },
          { id: '3', number: 'ii.', type: 'FOOTNOTE', contents: { en: 'Second' }, format: 'TEXT' },
        ],
      })
    ).toBe(true);
  });

  it('rejects content node without children property (old structure)', () => {
    expect(
      isValidNode({
        id: '1',
        number: null,
        type: 'CONTENT',
        contents: { en: 'Hello' },
      })
    ).toBe(false);
  });

  it('rejects content node with heading child', () => {
    expect(
      isValidNode({
        id: '1',
        number: null,
        type: 'CONTENT',
        contents: { en: 'Text' },
        children: [
          { id: '2', number: '1', type: 'HEADING', contents: { en: 'Heading' }, children: [] },
        ],
      })
    ).toBe(false);
  });

  it('rejects content node with nested content child', () => {
    expect(
      isValidNode({
        id: '1',
        number: null,
        type: 'CONTENT',
        contents: { en: 'Text' },
        children: [
          { id: '2', number: null, type: 'CONTENT', contents: { en: 'Nested' }, children: [] },
        ],
      })
    ).toBe(false);
  });

  it('rejects content node with list child', () => {
    expect(
      isValidNode({
        id: '1',
        number: null,
        type: 'CONTENT',
        contents: { en: 'Text' },
        children: [{ id: '2', number: null, type: 'LIST', children: [] }],
      })
    ).toBe(false);
  });

  it('rejects content node with image child', () => {
    expect(
      isValidNode({
        id: '1',
        number: null,
        type: 'CONTENT',
        contents: { en: 'Text' },
        children: [{ id: '2', number: null, type: 'IMAGE', contents: { en: 'img.png' } }],
      })
    ).toBe(false);
  });

  it('rejects content node with list_item child', () => {
    expect(
      isValidNode({
        id: '1',
        number: null,
        type: 'CONTENT',
        contents: { en: 'Text' },
        children: [{ id: '2', number: null, type: 'LIST_ITEM', children: [] }],
      })
    ).toBe(false);
  });

  it('rejects content node with invalid contents', () => {
    expect(
      isValidNode({
        id: '1',
        number: null,
        type: 'CONTENT',
        contents: 'not an object',
        children: [],
      })
    ).toBe(false);
  });
});

describe('canBeChildOf - content parent', () => {
  it('allows footnote as child of content', () => {
    expect(canBeChildOf('FOOTNOTE', 'CONTENT')).toBe(true);
  });

  it('rejects heading as child of content', () => {
    expect(canBeChildOf('HEADING', 'CONTENT')).toBe(false);
  });

  it('rejects content as child of content', () => {
    expect(canBeChildOf('CONTENT', 'CONTENT')).toBe(false);
  });

  it('rejects list as child of content', () => {
    expect(canBeChildOf('LIST', 'CONTENT')).toBe(false);
  });

  it('rejects list_item as child of content', () => {
    expect(canBeChildOf('LIST_ITEM', 'CONTENT')).toBe(false);
  });

  it('rejects image as child of content', () => {
    expect(canBeChildOf('IMAGE', 'CONTENT')).toBe(false);
  });
});

describe('NodeFormat — type and tables', () => {
  it('NodeFormat union accepts the four spec values', () => {
    const values: NodeFormat[] = ['TEXT', 'NEWLINES', 'MARKDOWN_MINIMAL', 'MARKDOWN'];
    expect(values).toHaveLength(4);
  });

  // The platform's DocNode type rules, row by row (the default format first).
  it('ALLOWED_FORMATS is the type rule table', () => {
    expect(ALLOWED_FORMATS).toEqual({
      HEADING: ['TEXT', 'MARKDOWN_MINIMAL'],
      CONTENT: ['TEXT', 'NEWLINES', 'MARKDOWN_MINIMAL'],
      FOOTNOTE: ['TEXT', 'MARKDOWN_MINIMAL'],
      IMAGE: ['TEXT'],
      TABLE: ['MARKDOWN'],
      DEFINITION_LIST: ['MARKDOWN'],
      READONLY: ['MARKDOWN', 'MARKDOWN_MINIMAL', 'TEXT', 'NEWLINES'],
    });
  });

  it('DEFAULT_FORMAT is the first allowed format of every content-bearing type', () => {
    for (const type of Object.keys(ALLOWED_FORMATS) as (keyof typeof ALLOWED_FORMATS)[]) {
      expect(DEFAULT_FORMAT[type]).toBe(ALLOWED_FORMATS[type][0]);
    }
  });

  it('exactly the types with a format have content', () => {
    for (const type of [
      'HEADING',
      'CONTENT',
      'FOOTNOTE',
      'IMAGE',
      'TABLE',
      'DEFINITION_LIST',
    ] as const) {
      expect(hasContent(type)).toBe(true);
    }
    for (const type of ['DOCUMENT', 'LIST', 'LIST_ITEM', 'CONTENT_GROUP'] as const) {
      expect(hasContent(type)).toBe(false);
    }
  });

  it('HEADING, CONTENT_GROUP, CONTENT, LIST_ITEM and FOOTNOTE have a number, the others none', () => {
    expect([...HAS_NUMBER].sort()).toEqual(
      ['CONTENT', 'CONTENT_GROUP', 'FOOTNOTE', 'HEADING', 'LIST_ITEM'].sort()
    );
    expect(hasNumber('CONTENT_GROUP')).toBe(true);
    for (const type of ['DOCUMENT', 'LIST', 'TABLE', 'DEFINITION_LIST', 'IMAGE'] as const) {
      expect(hasNumber(type)).toBe(false);
    }
  });
});

describe('canHaveFormat', () => {
  it('returns true for an allowed (heading, MARKDOWN_MINIMAL) pair', () => {
    expect(canHaveFormat('HEADING', 'MARKDOWN_MINIMAL')).toBe(true);
  });

  it('returns false for (heading, MARKDOWN)', () => {
    expect(canHaveFormat('HEADING', 'MARKDOWN')).toBe(false);
  });

  it('returns false for (content, MARKDOWN)', () => {
    expect(canHaveFormat('CONTENT', 'MARKDOWN')).toBe(false);
  });

  it('returns true for (content, NEWLINES)', () => {
    expect(canHaveFormat('CONTENT', 'NEWLINES')).toBe(true);
  });

  it('returns false for (heading, NEWLINES) and (footnote, NEWLINES)', () => {
    expect(canHaveFormat('HEADING', 'NEWLINES')).toBe(false);
    expect(canHaveFormat('FOOTNOTE', 'NEWLINES')).toBe(false);
  });

  it('returns true for (content, MARKDOWN_MINIMAL)', () => {
    expect(canHaveFormat('CONTENT', 'MARKDOWN_MINIMAL')).toBe(true);
  });

  it('returns true for (footnote, MARKDOWN_MINIMAL)', () => {
    expect(canHaveFormat('FOOTNOTE', 'MARKDOWN_MINIMAL')).toBe(true);
  });

  it('returns false for (footnote, MARKDOWN)', () => {
    expect(canHaveFormat('FOOTNOTE', 'MARKDOWN')).toBe(false);
  });

  it('returns false for (image, MARKDOWN)', () => {
    expect(canHaveFormat('IMAGE', 'MARKDOWN')).toBe(false);
  });

  it('returns false for (image, NEWLINES)', () => {
    expect(canHaveFormat('IMAGE', 'NEWLINES')).toBe(false);
  });

  it('returns false for types without content like document/list/list_item/content group', () => {
    // @ts-expect-error — a content group has no content, so no format
    expect(canHaveFormat('CONTENT_GROUP', 'TEXT')).toBe(false);
    // @ts-expect-error — container types are not allowed in canHaveFormat callers
    expect(canHaveFormat('DOCUMENT', 'TEXT')).toBe(false);
    // @ts-expect-error
    expect(canHaveFormat('LIST', 'TEXT')).toBe(false);
    // @ts-expect-error
    expect(canHaveFormat('LIST_ITEM', 'TEXT')).toBe(false);
  });
});

describe('DocTreeEnvelope', () => {
  const envelopeFor = (overrides: Record<string, unknown> = {}) => ({
    DocTreeVersion: DOC_TREE_VERSION,
    metadata: { title: { de: 'Beispieldokument' } },
    document: exampleDocument,
    ...overrides,
  });

  it('exports DOC_TREE_VERSION as 1', () => {
    expect(DOC_TREE_VERSION).toBe(1);
  });

  it('accepts a well-formed envelope around exampleDocument', () => {
    expect(isValidDocTreeEnvelope(envelopeFor())).toBe(true);
  });

  it('accepts an envelope with an empty title map', () => {
    expect(isValidDocTreeEnvelope(envelopeFor({ metadata: { title: {} } }))).toBe(true);
  });

  it('rejects an envelope with a missing DocTreeVersion', () => {
    const env = envelopeFor() as Record<string, unknown>;
    delete env.DocTreeVersion;
    expect(isValidDocTreeEnvelope(env)).toBe(false);
  });

  it('rejects an envelope with an unsupported DocTreeVersion', () => {
    expect(isValidDocTreeEnvelope(envelopeFor({ DocTreeVersion: 2 }))).toBe(false);
  });

  it('rejects an envelope with missing metadata', () => {
    const env = envelopeFor() as Record<string, unknown>;
    delete env.metadata;
    expect(isValidDocTreeEnvelope(env)).toBe(false);
  });

  it('rejects an envelope whose metadata.title is missing', () => {
    expect(isValidDocTreeEnvelope(envelopeFor({ metadata: {} }))).toBe(false);
  });

  it('rejects an envelope whose metadata.title uses an invalid language key', () => {
    expect(isValidDocTreeEnvelope(envelopeFor({ metadata: { title: { xyz: 'Hi' } } }))).toBe(false);
  });

  it('rejects an envelope whose metadata.title has a non-string value', () => {
    expect(isValidDocTreeEnvelope(envelopeFor({ metadata: { title: { de: 42 } } }))).toBe(false);
  });

  it('rejects an envelope with a missing document', () => {
    const env = envelopeFor() as Record<string, unknown>;
    delete env.document;
    expect(isValidDocTreeEnvelope(env)).toBe(false);
  });

  it('rejects an envelope whose document is not a valid document tree', () => {
    expect(
      isValidDocTreeEnvelope(
        envelopeFor({
          document: { id: '1', number: null, type: 'HEADING', contents: {}, children: [] },
        })
      )
    ).toBe(false);
  });

  it('rejects non-object inputs', () => {
    expect(isValidDocTreeEnvelope(null)).toBe(false);
    expect(isValidDocTreeEnvelope(undefined)).toBe(false);
    expect(isValidDocTreeEnvelope('envelope')).toBe(false);
  });
});

describe('isValidNode — format field rules', () => {
  it('rejects content node missing format field', () => {
    expect(
      isValidNode({
        id: '1',
        number: null,
        type: 'CONTENT',
        contents: { en: 'hello' },
        children: [],
      })
    ).toBe(false);
  });

  it('rejects heading node missing format field', () => {
    expect(
      isValidNode({
        id: '1',
        number: null,
        type: 'HEADING',
        contents: { en: 'Title' },
        children: [],
      })
    ).toBe(false);
  });

  it('rejects footnote node missing format field', () => {
    expect(
      isValidNode({
        id: '1',
        number: 'i.',
        type: 'FOOTNOTE',
        contents: { en: 'Note' },
      })
    ).toBe(false);
  });

  it('rejects image node missing format field', () => {
    expect(
      isValidNode({
        id: '1',
        number: null,
        type: 'IMAGE',
        contents: { en: 'img.png' },
      })
    ).toBe(false);
  });

  it('accepts heading with allowed format MARKDOWN_MINIMAL', () => {
    expect(
      isValidNode({
        id: '1',
        number: null,
        type: 'HEADING',
        contents: { en: 'Title' },
        children: [],
        format: 'MARKDOWN_MINIMAL',
      })
    ).toBe(true);
  });

  it('rejects heading with disallowed format MARKDOWN', () => {
    expect(
      isValidNode({
        id: '1',
        number: null,
        type: 'HEADING',
        contents: { en: 'Title' },
        children: [],
        format: 'MARKDOWN',
      })
    ).toBe(false);
  });

  it('accepts content with allowed format MARKDOWN_MINIMAL', () => {
    expect(
      isValidNode({
        id: '1',
        number: null,
        type: 'CONTENT',
        contents: { en: 'x' },
        children: [],
        format: 'MARKDOWN_MINIMAL',
      })
    ).toBe(true);
  });

  it('accepts footnote with allowed format MARKDOWN_MINIMAL', () => {
    expect(
      isValidNode({
        id: '1',
        number: null,
        type: 'FOOTNOTE',
        contents: { en: 'x' },
        format: 'MARKDOWN_MINIMAL',
      })
    ).toBe(true);
  });

  it('rejects image with disallowed format MARKDOWN', () => {
    expect(
      isValidNode({
        id: '1',
        number: null,
        type: 'IMAGE',
        contents: { en: 'i.png' },
        format: 'MARKDOWN',
      })
    ).toBe(false);
  });

  it('rejects content node with format set to a totally unknown value', () => {
    expect(
      isValidNode({
        id: '1',
        number: null,
        type: 'CONTENT',
        contents: { en: 'x' },
        children: [],
        format: 'WHATEVER',
      })
    ).toBe(false);
  });

  it('rejects container node (list) carrying a format field', () => {
    expect(
      isValidNode({
        id: '1',
        number: null,
        type: 'LIST',
        children: [],
        format: 'TEXT',
      })
    ).toBe(false);
  });

  it('rejects document node carrying a format field', () => {
    expect(
      isValidDocument({
        id: '1',
        type: 'DOCUMENT',
        children: [],
        format: 'TEXT',
      })
    ).toBe(false);
  });

  it('rejects list_item carrying a format field', () => {
    expect(
      isValidDocument({
        id: '1',
        type: 'DOCUMENT',
        children: [
          {
            id: '2',
            number: null,
            type: 'LIST',
            children: [
              {
                id: '3',
                number: '1.',
                type: 'LIST_ITEM',
                children: [],
                format: 'TEXT',
              },
            ],
          },
        ],
      })
    ).toBe(false);
  });
});

const footnote = { id: 'f1', number: '1', type: 'FOOTNOTE', contents: {}, format: 'TEXT' };

describe('DEFINITION_LIST', () => {
  const definitionList = (overrides: Record<string, unknown> = {}) => ({
    id: 'd1',
    number: null,
    type: 'DEFINITION_LIST',
    contents: { de: 'Bund :: Eidgenossenschaft' },
    format: 'MARKDOWN',
    children: [],
    ...overrides,
  });

  it('is MARKDOWN-only, has no number and holds footnotes only', () => {
    expect(isValidNode(definitionList())).toBe(true);
    expect(isValidNode(definitionList({ children: [footnote] }))).toBe(true);
    expect(isValidNode(definitionList({ children: undefined }))).toBe(false);
    expect(isValidNode(definitionList({ format: 'TEXT' }))).toBe(false);
    expect(isValidNode(definitionList({ number: '1' }))).toBe(false);
    expect(isValidNode(definitionList({ number: '' }))).toBe(false);
    expect(
      isValidNode(definitionList({ children: [{ ...footnote, type: 'CONTENT', children: [] }] }))
    ).toBe(false);
  });

  it('is allowed under document, heading, list item and content group only', () => {
    expect(canBeChildOf('DEFINITION_LIST', 'DOCUMENT')).toBe(true);
    expect(canBeChildOf('DEFINITION_LIST', 'HEADING')).toBe(true);
    expect(canBeChildOf('DEFINITION_LIST', 'LIST_ITEM')).toBe(true);
    expect(canBeChildOf('DEFINITION_LIST', 'CONTENT_GROUP')).toBe(true);
    expect(canBeChildOf('DEFINITION_LIST', 'CONTENT')).toBe(false);
  });
});

describe('CONTENT_GROUP', () => {
  const content = {
    id: 'c1',
    number: null,
    type: 'CONTENT',
    contents: {},
    format: 'TEXT',
    children: [],
  };
  const group = (overrides: Record<string, unknown> = {}) => ({
    id: 'g1',
    number: '2',
    type: 'CONTENT_GROUP',
    children: [content, { id: 'l1', number: null, type: 'LIST', children: [] }],
    ...overrides,
  });

  it('is a numbered container without contents or format', () => {
    expect(isValidNode(group())).toBe(true);
    expect(isValidNode(group({ number: null }))).toBe(true);
    expect(isValidNode(group({ contents: {} }))).toBe(false);
    expect(isValidNode(group({ format: 'TEXT' }))).toBe(false);
    expect(isValidNode(group({ contents: {}, format: 'TEXT' }))).toBe(false);
    expect(isValidNode(group({ children: undefined }))).toBe(false);
  });

  it('holds lists, content, images, tables and definition lists only', () => {
    expect(canBeChildOf('IMAGE', 'CONTENT_GROUP')).toBe(true);
    expect(canBeChildOf('FOOTNOTE', 'CONTENT_GROUP')).toBe(false);
    expect(
      isValidNode(
        group({
          children: [
            content,
            {
              id: 't1',
              number: null,
              type: 'TABLE',
              contents: {},
              format: 'MARKDOWN',
              children: [],
            },
            {
              id: 'd1',
              number: null,
              type: 'DEFINITION_LIST',
              contents: {},
              format: 'MARKDOWN',
              children: [],
            },
          ],
        })
      )
    ).toBe(true);
    expect(isValidNode(group({ children: [{ ...content, type: 'HEADING' }] }))).toBe(false);
  });

  it('is allowed under document and heading only', () => {
    expect(canBeChildOf('CONTENT_GROUP', 'DOCUMENT')).toBe(true);
    expect(canBeChildOf('CONTENT_GROUP', 'HEADING')).toBe(true);
    expect(canBeChildOf('CONTENT_GROUP', 'LIST_ITEM')).toBe(false);
  });
});

describe('TABLE', () => {
  const table = (overrides: Record<string, unknown> = {}) => ({
    id: 't1',
    number: null,
    type: 'TABLE',
    contents: { de: '| a |\n| - |\n| 1 |' },
    format: 'MARKDOWN',
    children: [],
    ...overrides,
  });

  it('is MARKDOWN-only, has no number and holds footnotes only', () => {
    expect(isValidNode(table())).toBe(true);
    expect(isValidNode(table({ children: [footnote] }))).toBe(true);
    expect(isValidNode(table({ children: undefined }))).toBe(false);
    expect(isValidNode(table({ format: 'TEXT' }))).toBe(false);
    expect(isValidNode(table({ number: '1' }))).toBe(false);
    expect(isValidNode(table({ children: [{ ...footnote, type: 'IMAGE' }] }))).toBe(false);
  });

  it('is allowed under document, heading, list item and content group only', () => {
    expect(canBeChildOf('TABLE', 'DOCUMENT')).toBe(true);
    expect(canBeChildOf('TABLE', 'HEADING')).toBe(true);
    expect(canBeChildOf('TABLE', 'LIST_ITEM')).toBe(true);
    expect(canBeChildOf('TABLE', 'CONTENT_GROUP')).toBe(true);
    expect(canBeChildOf('TABLE', 'CONTENT')).toBe(false);
    expect(canBeChildOf('TABLE', 'LIST')).toBe(false);
  });
});

describe('number and footnote placement rules', () => {
  const doc = (child: Record<string, unknown>) => ({
    id: 'root',
    type: 'DOCUMENT',
    children: [child],
  });

  it('rejects a number on a list and on an image', () => {
    expect(isValidDocument(doc({ id: 'l', number: null, type: 'LIST', children: [] }))).toBe(true);
    expect(isValidDocument(doc({ id: 'l', number: '1', type: 'LIST', children: [] }))).toBe(false);
    const image = { id: 'i', number: null, type: 'IMAGE', contents: {}, format: 'TEXT' };
    expect(isValidDocument(doc(image))).toBe(true);
    expect(isValidDocument(doc({ ...image, number: 'Abb. 1' }))).toBe(false);
  });

  it('takes a footnote under heading, content, table and definition list, not under the root', () => {
    expect(isValidDocument(doc(footnote))).toBe(false);
    for (const type of ['HEADING', 'CONTENT', 'TABLE', 'DEFINITION_LIST'] as const) {
      expect(canBeChildOf('FOOTNOTE', type)).toBe(true);
    }
    for (const type of ['DOCUMENT', 'LIST', 'LIST_ITEM', 'CONTENT_GROUP'] as const) {
      expect(canBeChildOf('FOOTNOTE', type)).toBe(false);
    }
  });

  it('rejects the formats the rules dropped', () => {
    const content = (format: string) =>
      doc({ id: 'c', number: null, type: 'CONTENT', contents: {}, format, children: [] });
    expect(isValidDocument(content('NEWLINES'))).toBe(true);
    expect(isValidDocument(content('MARKDOWN'))).toBe(false);
    expect(isValidDocument(content('MARKDOWN_INLINE'))).toBe(false);
    const heading = (format: string) =>
      doc({ id: 'h', number: null, type: 'HEADING', contents: {}, format, children: [] });
    expect(isValidDocument(heading('MARKDOWN_MINIMAL'))).toBe(true);
    expect(isValidDocument(heading('NEWLINES'))).toBe(false);
  });
});

describe('findDocumentViolations', () => {
  const doc = (children: unknown[]) => ({ id: 'root', type: 'DOCUMENT', children });
  const content = (extra: Record<string, unknown> = {}) => ({
    id: 'c1',
    number: null,
    type: 'CONTENT',
    format: 'TEXT',
    contents: { de: 'Der Risotto wird stetig gerührt, bis er sämig ist.' },
    children: [],
    ...extra,
  });

  it('finds nothing in a valid document, and agrees with isValidDocument', () => {
    expect(findDocumentViolations(exampleDocument)).toEqual([]);
    expect(isValidDocument(exampleDocument)).toBe(true);
  });

  it('names the node by number or text and says which format is not allowed', () => {
    const violations = findDocumentViolations(
      doc([
        {
          id: 'h1',
          number: 'Art. 3',
          type: 'HEADING',
          format: 'TEXT',
          contents: { de: 'Rühren' },
          children: [content({ format: 'MARKDOWN' })],
        },
      ])
    );
    expect(violations).toEqual([
      {
        path: 'HEADING Art. 3 › CONTENT "Der Risotto wird stetig gerühr…"',
        message:
          'format MARKDOWN is not allowed on CONTENT (allowed: TEXT, NEWLINES, MARKDOWN_MINIMAL)',
      },
    ]);
  });

  it('says which type cannot be a child of which', () => {
    const footnote = {
      id: 'f1',
      number: '1',
      type: 'FOOTNOTE',
      format: 'TEXT',
      contents: { de: 'n' },
    };
    expect(findDocumentViolations(doc([footnote]))).toEqual([
      { path: 'FOOTNOTE 1', message: 'a FOOTNOTE cannot be a child of DOCUMENT' },
    ]);
  });

  it('reports every violation, not only the first, and keeps looking below a broken node', () => {
    const violations = findDocumentViolations(
      doc([
        { id: 't1', number: '2', type: 'TABLE', format: 'MARKDOWN', contents: { de: '| a |' } },
        {
          id: 'g1',
          number: '1',
          type: 'CONTENT_GROUP',
          contents: {},
          format: 'TEXT',
          children: [content({ id: 'c2', format: 'MARKDOWN_INLINE' })],
        },
      ])
    );
    expect(violations.map((v) => v.message)).toEqual([
      'a TABLE has no number, expected null',
      'a TABLE needs a children array',
      'a CONTENT_GROUP has no content, so it must not have contents',
      'a CONTENT_GROUP has no content, so it must not have a format',
      'format MARKDOWN_INLINE is not allowed on CONTENT (allowed: TEXT, NEWLINES, MARKDOWN_MINIMAL)',
    ]);
    expect(violations[4].path).toBe('CONTENT_GROUP 1 › CONTENT "Der Risotto wird stetig gerühr…"');
  });

  it('reports unknown types, duplicate ids and a missing id', () => {
    const messages = findDocumentViolations(
      doc([
        { id: 'x', number: null, type: 'MAP', children: [] },
        content({ id: 'dup' }),
        content({ id: 'dup' }),
        content({ id: undefined }),
      ])
    ).map((v) => v.message);
    expect(messages).toEqual(['unknown node type "MAP"', 'duplicate id "dup"', 'missing id']);
  });

  it('a root that is not a DOCUMENT is one violation', () => {
    expect(findDocumentViolations(content())).toEqual([
      { path: 'document', message: 'the root must be a DOCUMENT' },
    ]);
    expect(findDocumentViolations(null)).toEqual([
      { path: 'document', message: 'the root must be a DOCUMENT' },
    ]);
  });
});

describe('READONLY', () => {
  const readonly = (extra: Record<string, unknown> = {}) => ({
    id: 'r1',
    number: null,
    type: 'READONLY',
    format: 'MARKDOWN',
    contents: { de: 'Siehe auch: [Frage zum Thema](https://example.com)' },
    ...extra,
  });
  const under = (parent: Record<string, unknown>) => ({
    id: 'root',
    type: 'DOCUMENT',
    children: [parent],
  });

  it('goes wherever the default set goes', () => {
    for (const parent of ['DOCUMENT', 'HEADING', 'LIST_ITEM', 'CONTENT_GROUP'] as const) {
      expect(canBeChildOf('READONLY', parent)).toBe(true);
    }
    for (const parent of ['LIST', 'CONTENT', 'TABLE', 'DEFINITION_LIST'] as const) {
      expect(canBeChildOf('READONLY', parent)).toBe(false);
    }
    expect(isValidDocument({ id: 'root', type: 'DOCUMENT', children: [readonly()] })).toBe(true);
    expect(
      isValidDocument(
        under({ id: 'g', number: '1', type: 'CONTENT_GROUP', children: [readonly()] })
      )
    ).toBe(true);
  });

  it('takes every format, full Markdown first', () => {
    expect(ALLOWED_FORMATS.READONLY).toEqual(['MARKDOWN', 'MARKDOWN_MINIMAL', 'TEXT', 'NEWLINES']);
    expect(DEFAULT_FORMAT.READONLY).toBe('MARKDOWN');
  });

  it('is a leaf without a number', () => {
    expect(hasNumber('READONLY')).toBe(false);
    expect(canHaveChildren('READONLY')).toBe(false);
    const doc = (node: unknown) => ({ id: 'root', type: 'DOCUMENT', children: [node] });
    expect(findDocumentViolations(doc(readonly({ number: '1' }))).map((v) => v.message)).toEqual([
      'a READONLY has no number, expected null',
    ]);
    expect(findDocumentViolations(doc(readonly({ children: [] }))).map((v) => v.message)).toEqual([
      'a READONLY is a leaf, so it must not have children',
    ]);
  });
});
