import { describe, expect, it } from 'vitest';
import { type HeadingDocumentNode, isValidDocument } from '../../types/document';
import { articleTransform } from './article';
import { content, createDoc, heading, list } from './test-helpers';

describe('articleTransform', () => {
  it('converts article content to heading with number extracted', () => {
    const input = createDoc([content('Art. 1 Title'), content('Article content')]);

    const result = articleTransform(input, 'de');

    expect(result.children).toHaveLength(1);
    expect(result.children[0].type).toBe('HEADING');
    const h = result.children[0] as HeadingDocumentNode;
    expect(h.numbers.de).toBe('Art. 1');
    expect(h.contents.de).toBe('Title');
  });

  it('nests following content under article', () => {
    const input = createDoc([content('Art. 1 Title'), content('Article content')]);

    const result = articleTransform(input, 'de');

    const article = result.children[0] as HeadingDocumentNode;
    expect(article.children).toHaveLength(1);
    expect(article.children[0].type).toBe('CONTENT');
  });

  it('handles multiple articles in sequence', () => {
    const input = createDoc([
      content('Art. 1 First'),
      content('Content 1'),
      content('Art. 2 Second'),
      content('Content 2'),
    ]);

    const result = articleTransform(input, 'de');

    expect(result.children).toHaveLength(2);
    const art1 = result.children[0] as HeadingDocumentNode;
    const art2 = result.children[1] as HeadingDocumentNode;
    expect(art1.numbers.de).toBe('Art. 1');
    expect(art1.contents.de).toBe('First');
    expect(art1.children).toHaveLength(1);
    expect(art2.numbers.de).toBe('Art. 2');
    expect(art2.contents.de).toBe('Second');
    expect(art2.children).toHaveLength(1);
  });

  it('applies recursively to nested headings', () => {
    const input = createDoc([
      heading('Section', [content('Art. 1 Title'), content('Article content')]),
    ]);

    const result = articleTransform(input, 'de');

    const section = result.children[0] as HeadingDocumentNode;
    expect(section.children).toHaveLength(1);
    expect(section.children[0].type).toBe('HEADING');
    const article = section.children[0] as HeadingDocumentNode;
    expect(article.numbers.de).toBe('Art. 1');
    expect(article.contents.de).toBe('Title');
  });

  it('stops nesting at next article', () => {
    const input = createDoc([
      content('Art. 1 First'),
      content('Content under Art 1'),
      content('Art. 2 Second'),
    ]);

    const result = articleTransform(input, 'de');

    const art1 = result.children[0] as HeadingDocumentNode;
    expect(art1.children).toHaveLength(1);
    expect(art1.children[0].type).toBe('CONTENT');
  });

  // Issue #89: italics wrapping the whole article line kept it from matching after PR #75.
  it('promotes a content node with italic markdown wrapping the whole article line', () => {
    const input = createDoc([content('*Art. 1 Lorem ipsum*'), content('Body')]);

    const result = articleTransform(input, 'de');

    expect(result.children).toHaveLength(1);
    expect(result.children[0].type).toBe('HEADING');
    const h = result.children[0] as HeadingDocumentNode;
    expect(h.numbers.de).toBe('Art. 1');
    expect(h.contents.de).toBe('Lorem ipsum');
  });

  it('handles § pattern', () => {
    const input = createDoc([content('§ 5 Some title'), content('Content')]);

    const result = articleTransform(input, 'de');

    expect(result.children).toHaveLength(1);
    const h = result.children[0] as HeadingDocumentNode;
    expect(h.type).toBe('HEADING');
    expect(h.numbers.de).toBe('§ 5');
    expect(h.contents.de).toBe('Some title');
  });

  it('preserves non-content nodes', () => {
    const input = createDoc([
      content('Art. 1 Title'),
      list([{ number: null, content: 'Item' }]),
      content('After list'),
    ]);

    const result = articleTransform(input, 'de');

    const article = result.children[0] as HeadingDocumentNode;
    // list breaks the nesting
    expect(article.children).toHaveLength(0);
    expect(result.children).toHaveLength(3);
  });

  it('preserves content before first article', () => {
    const input = createDoc([content('Preamble'), content('Art. 1 Title')]);

    const result = articleTransform(input, 'de');

    expect(result.children).toHaveLength(2);
    expect(result.children[0].type).toBe('CONTENT');
    expect(result.children[1].type).toBe('HEADING');
  });

  it('handles Art. X Abs. Y pattern', () => {
    const input = createDoc([content('Art. 1 Abs. 2 Title')]);

    const result = articleTransform(input, 'de');

    const h = result.children[0] as HeadingDocumentNode;
    expect(h.type).toBe('HEADING');
    expect(h.numbers.de).toBe('Art. 1 Abs. 2');
    expect(h.contents.de).toBe('Title');
  });

  it('handles article with letter suffix', () => {
    const input = createDoc([content('Art. 12a Title')]);

    const result = articleTransform(input, 'de');

    const h = result.children[0] as HeadingDocumentNode;
    expect(h.type).toBe('HEADING');
    expect(h.numbers.de).toBe('Art. 12a');
    expect(h.contents.de).toBe('Title');
  });

  it('handles article with spaced letter-paren suffix', () => {
    const input = createDoc([content('Art. 46 b) Title'), content('Content')]);

    const result = articleTransform(input, 'de');

    const h = result.children[0] as HeadingDocumentNode;
    expect(h.type).toBe('HEADING');
    expect(h.numbers.de).toBe('Art. 46 b)');
    expect(h.contents.de).toBe('Title');
    expect(h.children).toHaveLength(1);
  });

  it('handles article with no title after number', () => {
    const input = createDoc([content('Art. 1'), content('Content')]);

    const result = articleTransform(input, 'de');

    const h = result.children[0] as HeadingDocumentNode;
    expect(h.type).toBe('HEADING');
    expect(h.numbers.de).toBe('Art. 1');
    expect(h.contents.de).toBe('');
    expect(h.children).toHaveLength(1);
  });

  it('handles combined Abs. and letter-paren suffix', () => {
    const input = createDoc([content('Art. 1 Abs. 2 c) Title'), content('Content')]);

    const result = articleTransform(input, 'de');

    const h = result.children[0] as HeadingDocumentNode;
    expect(h.type).toBe('HEADING');
    expect(h.numbers.de).toBe('Art. 1 Abs. 2 c)');
    expect(h.contents.de).toBe('Title');
    expect(h.children).toHaveLength(1);
  });

  it('handles empty document', () => {
    const input = createDoc([]);

    const result = articleTransform(input, 'de');

    expect(result.children).toHaveLength(0);
  });

  it('handles document with only non-article content', () => {
    const input = createDoc([content('Just some text'), content('More text')]);

    const result = articleTransform(input, 'de');

    expect(result.children).toHaveLength(2);
    expect(result.children[0].type).toBe('CONTENT');
    expect(result.children[1].type).toBe('CONTENT');
  });

  it('preserves the document id', () => {
    const input = createDoc([content('Art. 1 Title')]);
    const originalId = input.id;

    const result = articleTransform(input, 'de');

    expect(result.id).toBe(originalId);
  });

  it('handles deeply nested structure', () => {
    const input = createDoc([
      heading('Section I', [heading('Subsection', [content('Art. 1 Deep'), content('Content')])]),
    ]);

    const result = articleTransform(input, 'de');

    const section = result.children[0] as HeadingDocumentNode;
    const subsection = section.children[0] as HeadingDocumentNode;
    expect(subsection.children).toHaveLength(1);
    expect(subsection.children[0].type).toBe('HEADING');
    const article = subsection.children[0] as HeadingDocumentNode;
    expect(article.numbers.de).toBe('Art. 1');
    expect(article.contents.de).toBe('Deep');
  });

  it('nests multiple content nodes under article', () => {
    const input = createDoc([
      content('Art. 1 Title'),
      content('First paragraph'),
      content('Second paragraph'),
      content('Third paragraph'),
    ]);

    const result = articleTransform(input, 'de');

    const article = result.children[0] as HeadingDocumentNode;
    expect(article.children).toHaveLength(3);
  });

  it('leaves an article reference inside a list item alone (a list item holds no heading)', () => {
    const input = createDoc([
      content('Art. 1 Title'),
      list([{ number: 'a.', content: 'Art. 33 Abs. 8 Bst. m' }]),
    ]);

    const result = articleTransform(input, 'de');

    expect(result.children.map((c) => c.type)).toEqual(['HEADING', 'LIST']);
    expect(result.children[1]).toEqual(input.children[1]);
    expect(isValidDocument(result)).toBe(true);
  });

  it('keeps the footnotes of a paragraph it turns into a heading', () => {
    const note = {
      id: 'f1',
      numbers: { de: '1' },
      type: 'FOOTNOTE' as const,
      format: 'TEXT' as const,
      contents: { de: 'SR 101' },
    };
    const input = createDoc([{ ...content('Art. 1 Title'), children: [note] }]);

    const result = articleTransform(input, 'de');

    expect((result.children[0] as HeadingDocumentNode).children).toEqual([note]);
    expect(isValidDocument(result)).toBe(true);
  });
});
