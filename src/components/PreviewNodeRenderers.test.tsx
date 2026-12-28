import { render, screen } from '@testing-library/react';
import { describe, expect, test } from 'vitest';
import type {
  ContentDocumentNode,
  DefinitionListDocumentNode,
  HeadingDocumentNode,
  ListDocumentNode,
  ListItemDocumentNode,
  TableDocumentNode,
} from '../types/document';
import {
  ContentNode,
  HeadingNode,
  ListItemNode,
  ListNode,
  PreviewNode,
} from './PreviewNodeRenderers';

describe('HeadingNode', () => {
  test('maps depth to the matching heading level', () => {
    const node: HeadingDocumentNode = {
      id: 'h',
      numbers: {},
      type: 'HEADING',
      format: 'TEXT',
      contents: { de: 'Sub Heading' },
      children: [],
    };

    render(<HeadingNode node={node} language="de" depth={2} />);
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Sub Heading');
  });

  test('caps the heading level at h4 for depths beyond 4', () => {
    const node: HeadingDocumentNode = {
      id: 'h',
      numbers: {},
      type: 'HEADING',
      format: 'TEXT',
      contents: { de: 'Deep Heading' },
      children: [],
    };

    render(<HeadingNode node={node} language="de" depth={7} />);
    expect(screen.getByRole('heading', { level: 4 })).toHaveTextContent('Deep Heading');
  });

  test('renders the number before the heading text', () => {
    const node: HeadingDocumentNode = {
      id: 'h',
      numbers: { de: 'Art. 1' },
      type: 'HEADING',
      format: 'TEXT',
      contents: { de: 'Gegenstand' },
      children: [],
    };

    render(<HeadingNode node={node} language="de" depth={1} />);
    const heading = screen.getByRole('heading', { level: 1 });
    expect(heading).toHaveTextContent('Art. 1');
    expect(heading).toHaveTextContent('Gegenstand');
  });

  test('renders nested child nodes', () => {
    const node: HeadingDocumentNode = {
      id: 'h',
      numbers: {},
      type: 'HEADING',
      format: 'TEXT',
      contents: { de: 'Title' },
      children: [
        {
          id: 'c1',
          numbers: {},
          type: 'CONTENT',
          format: 'TEXT',
          contents: { de: 'Body paragraph.' },
          children: [],
        },
      ],
    };

    render(<HeadingNode node={node} language="de" depth={1} />);
    expect(screen.getByText('Body paragraph.')).toBeInTheDocument();
  });

  test('renders footnote children inside a details element', () => {
    const node: HeadingDocumentNode = {
      id: 'h',
      numbers: {},
      type: 'HEADING',
      format: 'TEXT',
      contents: { de: 'Title' },
      children: [
        {
          id: 'fn1',
          numbers: { de: '1' },
          type: 'FOOTNOTE',
          format: 'TEXT',
          contents: { de: 'Heading footnote.' },
        },
      ],
    };

    render(<HeadingNode node={node} language="de" depth={1} />);
    const footnote = screen.getByText('Heading footnote.');
    expect(footnote.closest('details')).toBeInTheDocument();
  });
});

describe('ContentNode', () => {
  test('renders inline-format text inside a paragraph', () => {
    const node: ContentDocumentNode = {
      id: 'c',
      numbers: {},
      type: 'CONTENT',
      format: 'TEXT',
      contents: { de: 'A plain paragraph.' },
      children: [],
    };

    render(<ContentNode node={node} language="de" />);
    const text = screen.getByText('A plain paragraph.');
    expect(text.closest('p')).toBeInTheDocument();
  });

  test('renders MARKDOWN (block) content in a block wrapper, not a paragraph', () => {
    const node: ContentDocumentNode = {
      id: 'c',
      numbers: {},
      type: 'CONTENT',
      format: 'MARKDOWN',
      contents: { de: '- alpha\n- beta' },
      children: [],
    };

    const { container } = render(<ContentNode node={node} language="de" />);
    // A markdown list is block-level and cannot legally nest inside a <p>.
    expect(container.querySelector('div.markdown-rendered')).not.toBeNull();
    expect(container.querySelector('ul')).not.toBeNull();
  });

  test('renders footnote children inside a details element', () => {
    const node: ContentDocumentNode = {
      id: 'c',
      numbers: {},
      type: 'CONTENT',
      format: 'TEXT',
      contents: { de: 'Body.' },
      children: [
        {
          id: 'fn1',
          numbers: { de: '1' },
          type: 'FOOTNOTE',
          format: 'TEXT',
          contents: { de: 'Content footnote.' },
        },
      ],
    };

    render(<ContentNode node={node} language="de" />);
    const footnote = screen.getByText('Content footnote.');
    expect(footnote.closest('details')).toBeInTheDocument();
  });
});

describe('ListNode', () => {
  test('renders each list-item child', () => {
    const node: ListDocumentNode = {
      id: 'l',
      type: 'LIST',
      children: [
        {
          id: 'li1',
          numbers: { de: 'a)' },
          type: 'LIST_ITEM',
          children: [
            {
              id: 'c1',
              numbers: {},
              type: 'CONTENT',
              format: 'TEXT',
              contents: { de: 'First item.' },
              children: [],
            },
          ],
        },
        {
          id: 'li2',
          numbers: { de: 'b)' },
          type: 'LIST_ITEM',
          children: [
            {
              id: 'c2',
              numbers: {},
              type: 'CONTENT',
              format: 'TEXT',
              contents: { de: 'Second item.' },
              children: [],
            },
          ],
        },
      ],
    };

    render(<ListNode node={node} language="de" headingDepth={1} />);
    expect(screen.getByText('First item.')).toBeInTheDocument();
    expect(screen.getByText('Second item.')).toBeInTheDocument();
  });
});

describe('ListItemNode', () => {
  const itemWith = (
    number: string | null,
    extraChildren: ListItemDocumentNode['children'] = []
  ): ListItemDocumentNode => ({
    id: 'li',
    numbers: number ? { de: number } : {},
    type: 'LIST_ITEM',
    children: [
      {
        id: 'c1',
        numbers: {},
        type: 'CONTENT',
        format: 'TEXT',
        contents: { de: 'Item body.' },
        children: [],
      },
      ...extraChildren,
    ],
  });

  test('renders the number marker inline with the first content', () => {
    render(<ListItemNode node={itemWith('1.')} language="de" headingDepth={1} />);
    const marker = screen.getByText('1.');
    const body = screen.getByText('Item body.');
    expect(marker.parentElement).toBe(body.parentElement);
  });

  test('shows no number of another language', () => {
    const node = { ...itemWith(null), numbers: { fr: 'a)' } };
    render(<ListItemNode node={node} language="de" headingDepth={1} />);
    expect(screen.queryByText('a)')).not.toBeInTheDocument();
    expect(screen.getByText('•')).toBeInTheDocument();
  });

  test('renders a bullet when the item has no number', () => {
    render(<ListItemNode node={itemWith(null)} language="de" headingDepth={1} />);
    const bullet = screen.getByText('•');
    const body = screen.getByText('Item body.');
    expect(bullet.parentElement).toBe(body.parentElement);
  });

  test('renders remaining children after the first content', () => {
    const node = itemWith('1.', [
      {
        id: 'c2',
        numbers: {},
        type: 'CONTENT',
        format: 'TEXT',
        contents: { de: 'Second paragraph.' },
        children: [],
      },
    ]);

    render(<ListItemNode node={node} language="de" headingDepth={1} />);
    expect(screen.getByText('Item body.')).toBeInTheDocument();
    expect(screen.getByText('Second paragraph.')).toBeInTheDocument();
  });
});

test('PreviewNode renders a table, horizontally scrollable, followed by its footnotes', () => {
  const node: TableDocumentNode = {
    id: 't',
    type: 'TABLE',
    format: 'MARKDOWN',
    contents: { de: '| a | b |\n| - | - |\n| 1 | 2 |' },
    children: [
      {
        id: 'f',
        numbers: { de: '1' },
        type: 'FOOTNOTE',
        format: 'TEXT',
        contents: { de: 'Table note.' },
      },
    ],
  };
  const { container } = render(<PreviewNode node={node} language="de" headingDepth={1} />);
  expect(container.querySelector('.overflow-x-auto table td')?.textContent).toBe('1');
  expect(screen.getByText('Table note.')).toBeInTheDocument();
});

test('PreviewNode renders a definition list', () => {
  const node: DefinitionListDocumentNode = {
    id: 'd',
    type: 'DEFINITION_LIST',
    format: 'MARKDOWN',
    contents: { de: 'Bund :: Eidgenossenschaft' },
    children: [],
  };
  const { container } = render(<PreviewNode node={node} language="de" headingDepth={1} />);
  expect(container.querySelector('dl')?.innerHTML).toBe('<dt>Bund</dt><dd>Eidgenossenschaft</dd>');
});

test('PreviewNode renders a read-only block in its format, without a number', () => {
  const { container } = render(
    <PreviewNode
      node={{
        id: 'r',
        type: 'READONLY',
        format: 'MARKDOWN',
        contents: { de: 'Siehe auch: [Frage zum Thema](https://example.com/q)' },
      }}
      language="de"
      headingDepth={1}
    />
  );
  expect(container.querySelector('a')?.getAttribute('href')).toBe('https://example.com/q');
  expect(container.textContent).toContain('Siehe auch: Frage zum Thema');
});
