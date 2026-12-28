import { describe, expect, test } from 'vitest';
import type {
  ContentDocumentNode,
  DefinitionListDocumentNode,
  DocumentChildNode,
  DocumentRootNode,
  FootnoteDocumentNode,
  HeadingDocumentNode,
  ListDocumentNode,
  ListItemDocumentNode,
  NodeFormat,
  NumberedDocumentNode,
  TableDocumentNode,
} from '../types/document';
import { isValidDocument } from '../types/document';
import type { NodePath } from '../types/editor';
import {
  canMergeIdsInDoc,
  carryFormatOrDefault,
  changeNodeTypeInDoc,
  createNewSiblingNode,
  extractAndConvertListItemInDoc,
  findPreviousSiblingTarget,
  flattenListToContents,
  getNumberForStyle,
  indentNodeInDoc,
  keepOutermostIds,
  liftNodeOutOfListItem,
  mergeNodesInDoc,
  outdentNodeInDoc,
  resolveMergeTargets,
} from './tree-mutations';
import { buildIndices, getNodeAtPath } from './tree-utils';

const content = (id: string, text: string, number: string | null = null): ContentDocumentNode => ({
  id,
  numbers: number ? { de: number } : {},
  type: 'CONTENT',
  format: 'TEXT',
  contents: { de: text },
  children: [],
});

const heading = (id: string, text: string, number: string | null = null): HeadingDocumentNode => ({
  id,
  numbers: number ? { de: number } : {},
  type: 'HEADING',
  format: 'TEXT',
  contents: { de: text },
  children: [],
});

const listItem = (
  id: string,
  text: string,
  number: string | null = null
): ListItemDocumentNode => ({
  id,
  numbers: number ? { de: number } : {},
  type: 'LIST_ITEM',
  children: [content(`${id}-c`, text)],
});

const footnote = (id: string, text: string, format: NodeFormat = 'TEXT'): FootnoteDocumentNode => ({
  id,
  numbers: {},
  type: 'FOOTNOTE',
  format,
  contents: { de: text },
});

const list = (id: string, children: ListItemDocumentNode[]): ListDocumentNode => ({
  id,
  type: 'LIST',
  children,
});

const table = (id: string, text: string): TableDocumentNode => ({
  id,
  type: 'TABLE',
  format: 'MARKDOWN',
  contents: { de: text },
  children: [],
});

const doc = (children: DocumentChildNode[]): DocumentRootNode => ({
  id: 'root',
  type: 'DOCUMENT',
  children,
});

const idx = (d: DocumentRootNode): Map<string, NodePath> => buildIndices(d).nodeIndex;

describe('keepOutermostIds', () => {
  test('drops a descendant id when its ancestor is also present, preserving order', () => {
    const h: HeadingDocumentNode = { ...heading('h1', 'H'), children: [content('p1', 'p')] };
    const d = doc([h]);
    expect(keepOutermostIds(['h1', 'p1'], idx(d))).toEqual(['h1']);
    // order of survivors follows input order
    expect(keepOutermostIds(['p1', 'h1'], idx(d))).toEqual(['h1']);
  });

  test('returns all ids when none is an ancestor of another', () => {
    const d = doc([heading('h1', 'A'), heading('h2', 'B')]);
    expect(keepOutermostIds(['h1', 'h2'], idx(d))).toEqual(['h1', 'h2']);
  });

  test('skips ids missing from the index', () => {
    const d = doc([heading('h1', 'A')]);
    expect(keepOutermostIds(['h1', 'ghost'], idx(d))).toEqual(['h1']);
  });
});

describe('resolveMergeTargets', () => {
  test('returns null for fewer than two ids', () => {
    const d = doc([heading('h1', 'A'), heading('h2', 'B')]);
    expect(resolveMergeTargets(['h1'], d, idx(d))).toBeNull();
  });

  test('returns null when ids have different parents', () => {
    const d = doc([{ ...heading('h1', 'A'), children: [content('p1', 'x')] }, heading('h2', 'B')]);
    expect(resolveMergeTargets(['p1', 'h2'], d, idx(d))).toBeNull();
  });

  test('returns null when ids are not contiguous siblings', () => {
    const d = doc([heading('h1', 'A'), heading('h2', 'B'), heading('h3', 'C')]);
    expect(resolveMergeTargets(['h1', 'h3'], d, idx(d))).toBeNull();
  });

  test('returns null when sibling types differ', () => {
    const d = doc([{ ...heading('h1', 'A'), children: [content('p1', 'x'), heading('h2', 'B')] }]);
    expect(resolveMergeTargets(['p1', 'h2'], d, idx(d))).toBeNull();
  });

  test('returns sorted paths for a valid contiguous same-type run', () => {
    const d = doc([heading('h1', 'A'), heading('h2', 'B'), heading('h3', 'C')]);
    // pass out of order to confirm it sorts
    expect(resolveMergeTargets(['h2', 'h1'], d, idx(d))).toEqual([[0], [1]]);
  });

  test('filters out descendant ids (outermost wins) without blocking the merge', () => {
    const list: ListDocumentNode = {
      id: 'list1',
      type: 'LIST',
      children: [listItem('li1', 'one'), listItem('li2', 'two')],
    };
    const d = doc([list]);
    // li1-c is a descendant of li1; it must be filtered, leaving li1+li2 mergeable
    expect(resolveMergeTargets(['li1', 'li1-c', 'li2'], d, idx(d))).toEqual([
      [0, 0],
      [0, 1],
    ]);
  });
});

describe('canMergeIdsInDoc', () => {
  test('true for a valid run, false otherwise', () => {
    const d = doc([heading('h1', 'A'), heading('h2', 'B'), heading('h3', 'C')]);
    expect(canMergeIdsInDoc(['h1', 'h2'], d, idx(d))).toBe(true);
    expect(canMergeIdsInDoc(['h1', 'h3'], d, idx(d))).toBe(false);
  });
});

describe('carryFormatOrDefault', () => {
  test('keeps the previous format when valid for the target type', () => {
    expect(carryFormatOrDefault('MARKDOWN_MINIMAL', 'CONTENT')).toBe('MARKDOWN_MINIMAL');
    expect(carryFormatOrDefault('NEWLINES', 'CONTENT')).toBe('NEWLINES');
  });

  test('falls back to the default when the previous format is disallowed', () => {
    // MARKDOWN is not allowed for HEADING -> default TEXT
    expect(carryFormatOrDefault('MARKDOWN', 'HEADING')).toBe('TEXT');
    // nor is NEWLINES for HEADING and FOOTNOTE
    expect(carryFormatOrDefault('NEWLINES', 'HEADING')).toBe('TEXT');
    expect(carryFormatOrDefault('NEWLINES', 'FOOTNOTE')).toBe('TEXT');
    // a paragraph's format never suits a table
    expect(carryFormatOrDefault('MARKDOWN_MINIMAL', 'TABLE')).toBe('MARKDOWN');
  });

  test('falls back to the default when no previous format is given', () => {
    expect(carryFormatOrDefault(undefined, 'CONTENT')).toBe('TEXT');
  });
});

describe('flattenListToContents', () => {
  test('turns each list_item into a content node carrying its number', () => {
    const list: ListDocumentNode = {
      id: 'list1',
      type: 'LIST',
      children: [listItem('li1', 'one', '1.'), listItem('li2', 'two', '2.')],
    };
    const out = flattenListToContents(list);
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ id: 'li1', type: 'CONTENT', numbers: { de: '1.' } });
    expect((out[0] as ContentDocumentNode).contents).toEqual({ de: 'one' });
    expect(out[1]).toMatchObject({ id: 'li2', type: 'CONTENT', numbers: { de: '2.' } });
  });

  test('synthesizes a placeholder content node when a list_item has no content child', () => {
    const list: ListDocumentNode = {
      id: 'list1',
      type: 'LIST',
      children: [{ id: 'li1', numbers: { de: '1.' }, type: 'LIST_ITEM', children: [] }],
    };
    const out = flattenListToContents(list);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ id: 'li1', type: 'CONTENT', numbers: { de: '1.' } });
  });

  test('recursively flattens nested lists after the carrying content node', () => {
    const nested: ListDocumentNode = {
      id: 'nested',
      type: 'LIST',
      children: [listItem('li1a', 'inner', 'a.')],
    };
    const list: ListDocumentNode = {
      id: 'list1',
      type: 'LIST',
      children: [
        {
          id: 'li1',
          numbers: { de: '1.' },
          type: 'LIST_ITEM',
          children: [content('li1-c', 'outer'), nested],
        },
      ],
    };
    const out = flattenListToContents(list);
    expect(out.map((n) => n.id)).toEqual(['li1', 'li1a']);
    expect(out[0]).toMatchObject({ numbers: { de: '1.' }, type: 'CONTENT' });
    expect(out[1]).toMatchObject({ numbers: { de: 'a.' }, type: 'CONTENT' });
  });
});

describe('createNewSiblingNode', () => {
  test('creates a LIST_ITEM with a CONTENT child when the parent is a LIST', () => {
    const parent: ListDocumentNode = { id: 'l', type: 'LIST', children: [] };
    const node = createNewSiblingNode(parent, 'de') as ListItemDocumentNode;
    expect(node.type).toBe('LIST_ITEM');
    expect(node.children[0].type).toBe('CONTENT');
    expect((node.children[0] as ContentDocumentNode).contents).toEqual({ de: '' });
  });

  test('creates a CONTENT node for non-list parents', () => {
    const parent = heading('h1', 'H');
    const node = createNewSiblingNode(parent, 'de');
    expect(node.type).toBe('CONTENT');
    expect((node as ContentDocumentNode).contents).toEqual({ de: '' });
  });
});

describe('findPreviousSiblingTarget', () => {
  test('returns the nearest preceding HEADING', () => {
    const parent: DocumentRootNode = {
      id: 'root',
      type: 'DOCUMENT',
      children: [heading('h1', 'A'), content('p1', 'x'), content('p2', 'y')],
    };
    const target = findPreviousSiblingTarget(parent, 2, 'CONTENT');
    expect(target).toEqual({ node: parent.children[0], index: 0 });
  });

  test('returns a preceding CONTENT node for a FOOTNOTE', () => {
    const parent: DocumentRootNode = {
      id: 'root',
      type: 'DOCUMENT',
      children: [content('p1', 'x'), heading('hh', 'H')],
    };
    // A FOOTNOTE can nest under a CONTENT sibling (a non-footnote could not).
    const target = findPreviousSiblingTarget(parent, 1, 'FOOTNOTE');
    expect(target).toEqual({ node: parent.children[0], index: 0 });
  });

  test('returns null when nothing qualifies', () => {
    const parent: DocumentRootNode = {
      id: 'root',
      type: 'DOCUMENT',
      children: [content('p1', 'x'), content('p2', 'y')],
    };
    expect(findPreviousSiblingTarget(parent, 1, 'CONTENT')).toBeNull();
  });
});

describe('indentNodeInDoc', () => {
  test('nests a content node under the preceding heading sibling', () => {
    const d = doc([heading('h1', 'A'), content('p1', 'x')]);
    const result = indentNodeInDoc(d, idx(d), 'p1');
    expect(result).not.toBeNull();
    const h1 = getNodeAtPath(result!, [0]) as HeadingDocumentNode;
    expect(h1.children.map((c) => c.id)).toEqual(['p1']);
    expect(result!.children).toHaveLength(1);
  });

  test('nests a list_item under the preceding list_item via a new nested list', () => {
    const list: ListDocumentNode = {
      id: 'list1',
      type: 'LIST',
      children: [listItem('li1', 'one'), listItem('li2', 'two')],
    };
    const d = doc([list]);
    const result = indentNodeInDoc(d, idx(d), 'li2');
    expect(result).not.toBeNull();
    const li1 = getNodeAtPath(result!, [0, 0]) as ListItemDocumentNode;
    const nested = li1.children.find((c) => c.type === 'LIST') as ListDocumentNode;
    expect(nested).toBeDefined();
    expect(nested.children.map((c) => c.id)).toEqual(['li2']);
  });

  test('returns null when there is no valid target', () => {
    const d = doc([content('p1', 'x'), content('p2', 'y')]);
    expect(indentNodeInDoc(d, idx(d), 'p1')).toBeNull(); // first child, nothing before
  });
});

describe('outdentNodeInDoc', () => {
  test('moves a nested node to be a sibling of its parent', () => {
    const h: HeadingDocumentNode = { ...heading('h1', 'A'), children: [content('p1', 'x')] };
    const d = doc([h]);
    const result = outdentNodeInDoc(d, idx(d), 'p1');
    expect(result).not.toBeNull();
    expect(result!.children.map((c) => c.id)).toEqual(['h1', 'p1']);
    expect((getNodeAtPath(result!, [0]) as HeadingDocumentNode).children).toHaveLength(0);
  });

  test('lifts a node out of a list_item, splitting the list around it (issue #101)', () => {
    const list: ListDocumentNode = {
      id: 'list1',
      type: 'LIST',
      children: [
        {
          id: 'li1',
          numbers: { de: '1.' },
          type: 'LIST_ITEM',
          children: [content('before', 'b'), table('trapped', '| T |'), content('after', 'a')],
        },
      ],
    };
    const d = doc([list]);
    const idMap = idx(d);
    const result = outdentNodeInDoc(d, idMap, 'trapped');
    expect(result).not.toBeNull();
    // the table is lifted to be a sibling of the (split) list at document level
    const types = result!.children.map((c) => c.type);
    expect(types).toContain('TABLE');
    const tableIndex = result!.children.findIndex((c) => c.id === 'trapped');
    expect(result!.children[tableIndex].type).toBe('TABLE');
    // a list fragment precedes and a list fragment follows the lifted table
    expect(result!.children[tableIndex - 1].type).toBe('LIST');
    expect(result!.children[tableIndex + 1].type).toBe('LIST');
    expect(isValidDocument(result)).toBe(true);
  });

  test('refuses to move a footnote out of its paragraph to a parent that takes none', () => {
    const c: ContentDocumentNode = { ...content('c1', 'body'), children: [footnote('f1', 'n')] };
    const atRoot = doc([c]);
    expect(outdentNodeInDoc(atRoot, idx(atRoot), 'f1')).toBeNull();

    const underHeading = doc([{ ...heading('h1', 'H'), children: [c] }]);
    const result = outdentNodeInDoc(underHeading, idx(underHeading), 'f1');
    expect((result!.children[0] as HeadingDocumentNode).children.map((n) => n.id)).toEqual([
      'c1',
      'f1',
    ]);
    expect(isValidDocument(result)).toBe(true);
  });

  test('pops a list_item out of a nested list, dropping the now-empty inner list', () => {
    // outer list > li1 [content, inner list > [li1a]] , li2
    // Outdenting li1a makes it a sibling of li1; the emptied inner list is removed.
    const inner = list('inner', [listItem('li1a', 'nested')]);
    const li1: ListItemDocumentNode = {
      id: 'li1',
      numbers: { de: '1.' },
      type: 'LIST_ITEM',
      children: [content('li1-c', 'x'), inner],
    };
    const d = doc([list('outer', [li1, listItem('li2', 'two', '2.')])]);
    const result = outdentNodeInDoc(d, idx(d), 'li1a');
    expect(result).not.toBeNull();
    const outer = getNodeAtPath(result!, [0]) as ListDocumentNode;
    // li1a is now a sibling of li1, between it and li2
    expect(outer.children.map((c) => c.id)).toEqual(['li1', 'li1a', 'li2']);
    // the emptied nested list inside li1 was dropped
    const li1After = outer.children[0] as ListItemDocumentNode;
    expect(li1After.children.some((c) => c.type === 'LIST')).toBe(false);
  });

  test('returns null for a top-level node', () => {
    const d = doc([heading('h1', 'A')]);
    expect(outdentNodeInDoc(d, idx(d), 'h1')).toBeNull();
  });
});

describe('liftNodeOutOfListItem', () => {
  test('splits the list_item and list around the lifted node, preserving order', () => {
    const list: ListDocumentNode = {
      id: 'list1',
      type: 'LIST',
      children: [
        {
          id: 'li1',
          numbers: { de: '1.' },
          type: 'LIST_ITEM',
          children: [content('before', 'b'), table('mid', '| M |'), content('after', 'a')],
        },
      ],
    };
    const d = doc([list]);
    const path: NodePath = [0, 0, 1]; // the table inside the list_item
    const result = liftNodeOutOfListItem(d, path);
    expect(result).not.toBeNull();
    const ids = result!.children.map((c) => c.id);
    const midIndex = ids.indexOf('mid');
    expect(midIndex).toBeGreaterThan(0);
    expect(result!.children[midIndex].type).toBe('TABLE');
    expect(result!.children[midIndex - 1].type).toBe('LIST');
    expect(result!.children[midIndex + 1].type).toBe('LIST');
  });

  test('returns null when the path is not inside a list_item', () => {
    const d = doc([heading('h1', 'A')]);
    expect(liftNodeOutOfListItem(d, [0])).toBeNull();
  });
});

describe('getNumberForStyle', () => {
  test('produces null / decimal / lettered labels', () => {
    expect(getNumberForStyle('unordered', 0)).toBeNull();
    expect(getNumberForStyle('numbered', 2)).toBe('3.');
    expect(getNumberForStyle('lettered', 0)).toBe('a.');
  });
});

describe('changeNodeTypeInDoc', () => {
  test('converts a content node to a heading', () => {
    const d = doc([content('p1', 'x', '5')]);
    const result = changeNodeTypeInDoc(d, idx(d), 'p1', 'HEADING', 'de');
    expect(result).not.toBeNull();
    const node = getNodeAtPath(result!, [0]) as HeadingDocumentNode;
    expect(node.type).toBe('HEADING');
    expect(node.id).toBe('p1');
    expect(node.numbers.de).toBe('5');
  });

  test('converts a content node to a list with style numbering', () => {
    const d = doc([content('p1', 'x')]);
    const result = changeNodeTypeInDoc(d, idx(d), 'p1', 'LIST', 'de', 'numbered');
    expect(result).not.toBeNull();
    const list = getNodeAtPath(result!, [0]) as ListDocumentNode;
    expect(list.type).toBe('LIST');
    expect(list.children[0].type).toBe('LIST_ITEM');
    expect((list.children[0] as NumberedDocumentNode).numbers.de).toBe('1.');
  });

  test('flattens a list to content nodes', () => {
    const list: ListDocumentNode = {
      id: 'list1',
      type: 'LIST',
      children: [listItem('li1', 'one', '1.'), listItem('li2', 'two', '2.')],
    };
    const d = doc([list]);
    const result = changeNodeTypeInDoc(d, idx(d), 'list1', 'CONTENT', 'de');
    expect(result).not.toBeNull();
    expect(result!.children.map((c) => c.type)).toEqual(['CONTENT', 'CONTENT']);
    expect(result!.children.map((c) => c.id)).toEqual(['li1', 'li2']);
  });

  test('extracts a list_item to a content node, preserving its number', () => {
    const list: ListDocumentNode = {
      id: 'list1',
      type: 'LIST',
      children: [listItem('li1', 'one', '1.'), listItem('li2', 'two', '2.')],
    };
    const d = doc([list]);
    const result = changeNodeTypeInDoc(d, idx(d), 'li1', 'CONTENT', 'de');
    expect(result).not.toBeNull();
    const converted = result!.children.find((c) => c.id === 'li1') as ContentDocumentNode;
    expect(converted.type).toBe('CONTENT');
    expect(converted.numbers.de).toBe('1.');
  });

  test('converts a heading to a footnote, lifting its children as siblings', () => {
    const h: HeadingDocumentNode = {
      ...heading('h1', 'H'),
      children: [content('c1', 'x'), content('c2', 'y')],
    };
    const d = doc([{ ...heading('top', 'T'), children: [h] }]);
    const result = changeNodeTypeInDoc(d, idx(d), 'h1', 'FOOTNOTE', 'de');
    expect(result).not.toBeNull();
    const top = result!.children[0] as HeadingDocumentNode;
    expect(top.children.map((c) => c.type)).toEqual(['FOOTNOTE', 'CONTENT', 'CONTENT']);
    expect(top.children.map((c) => c.id)).toEqual(['h1', 'c1', 'c2']);
    expect(isValidDocument(result)).toBe(true);
  });

  test('refuses a footnote where the parent takes none (the document root)', () => {
    const d = doc([heading('h1', 'H'), content('c1', 'x')]);
    expect(changeNodeTypeInDoc(d, idx(d), 'h1', 'FOOTNOTE', 'de')).toBeNull();
    expect(changeNodeTypeInDoc(d, idx(d), 'c1', 'FOOTNOTE', 'de')).toBeNull();
  });

  test('a heading turned into content keeps its footnotes and lifts the rest', () => {
    const h: HeadingDocumentNode = {
      ...heading('h1', 'H', '1'),
      children: [content('c1', 'x'), footnote('f1', 'n'), content('c2', 'y')],
    };
    const d = doc([h]);
    const result = changeNodeTypeInDoc(d, idx(d), 'h1', 'CONTENT', 'de');
    expect(result!.children.map((c) => c.id)).toEqual(['h1', 'c1', 'c2']);
    expect((result!.children[0] as ContentDocumentNode).children).toEqual([footnote('f1', 'n')]);
    expect(isValidDocument(result)).toBe(true);
  });

  test('content turned into a heading keeps its footnotes', () => {
    const c: ContentDocumentNode = { ...content('c1', 'x'), children: [footnote('f1', 'n')] };
    const d = doc([c]);
    const result = changeNodeTypeInDoc(d, idx(d), 'c1', 'HEADING', 'de');
    expect((result!.children[0] as HeadingDocumentNode).children).toEqual([footnote('f1', 'n')]);
    expect(isValidDocument(result)).toBe(true);
  });

  test('a table turned into content keeps its footnotes and takes the default format', () => {
    const t: TableDocumentNode = { ...table('t1', '| a |'), children: [footnote('f1', 'n')] };
    const d = doc([t]);
    const result = changeNodeTypeInDoc(d, idx(d), 't1', 'CONTENT', 'de');
    expect(result!.children).toEqual([
      {
        id: 't1',
        numbers: {},
        type: 'CONTENT',
        format: 'TEXT',
        contents: { de: '| a |' },
        children: [footnote('f1', 'n')],
      },
    ]);
    expect(isValidDocument(result)).toBe(true);
  });

  test('refuses to turn a nested list item into a heading (a list item holds no heading)', () => {
    const inner = list('inner', [listItem('li1a', 'nested', 'a.')]);
    const li1: ListItemDocumentNode = {
      id: 'li1',
      numbers: { de: '1.' },
      type: 'LIST_ITEM',
      children: [content('li1-c', 'x'), inner],
    };
    const d = doc([list('outer', [li1])]);
    expect(changeNodeTypeInDoc(d, idx(d), 'li1a', 'HEADING', 'de')).toBeNull();
    const asContent = changeNodeTypeInDoc(d, idx(d), 'li1a', 'CONTENT', 'de');
    expect(asContent).not.toBeNull();
    expect(isValidDocument(asContent)).toBe(true);
  });

  test('renumbers across a preceding adjacent list and merges into it', () => {
    // Converting the trailing content to a numbered list must continue the
    // preceding list's sequence (3.) and fold into it via mergeAdjacentLists.
    const d = doc([
      list('l1', [listItem('a', 'one', '1.'), listItem('b', 'two', '2.')]),
      content('p1', 'three'),
    ]);
    const result = changeNodeTypeInDoc(d, idx(d), 'p1', 'LIST', 'de', 'numbered');
    expect(result).not.toBeNull();
    expect(result!.children).toHaveLength(1);
    const merged = result!.children[0] as ListDocumentNode;
    expect(merged.type).toBe('LIST');
    expect(merged.children.map((c) => (c as NumberedDocumentNode).numbers.de)).toEqual([
      '1.',
      '2.',
      '3.',
    ]);
  });

  test('returns null for the root node', () => {
    const d = doc([heading('h1', 'A')]);
    expect(changeNodeTypeInDoc(d, idx(d), 'root', 'CONTENT', 'de')).toBeNull();
  });
});

describe('extractAndConvertListItemInDoc', () => {
  test('replaces a single-item list with the converted node', () => {
    const list: ListDocumentNode = {
      id: 'list1',
      type: 'LIST',
      children: [listItem('li1', 'one', '1.')],
    };
    const d = doc([list]);
    const item = getNodeAtPath(d, [0, 0]) as ListItemDocumentNode;
    const result = extractAndConvertListItemInDoc(d, [0, 0], item, 'CONTENT');
    expect(result).not.toBeNull();
    expect(result!.children).toHaveLength(1);
    expect(result!.children[0]).toMatchObject({
      id: 'li1',
      type: 'CONTENT',
      numbers: { de: '1.' },
    });
  });

  test('inserts the converted first item before the surviving list', () => {
    const list: ListDocumentNode = {
      id: 'list1',
      type: 'LIST',
      children: [listItem('li1', 'one', '1.'), listItem('li2', 'two', '2.')],
    };
    const d = doc([list]);
    const item = getNodeAtPath(d, [0, 0]) as ListItemDocumentNode;
    const result = extractAndConvertListItemInDoc(d, [0, 0], item, 'HEADING');
    expect(result).not.toBeNull();
    expect(result!.children[0]).toMatchObject({
      id: 'li1',
      type: 'HEADING',
      numbers: { de: '1.' },
    });
    expect(result!.children[1].type).toBe('LIST');
    expect((result!.children[1] as ListDocumentNode).children).toHaveLength(1);
  });
});

describe('mergeNodesInDoc', () => {
  test('merges contiguous content siblings, joining text and appending children', () => {
    const p1: ContentDocumentNode = { ...content('p1', 'one'), children: [footnote('p1a', 'kid')] };
    const p2 = content('p2', 'two');
    const d = doc([p1, p2]);
    const result = mergeNodesInDoc(['p1', 'p2'], d, idx(d));
    expect(result).not.toBeNull();
    expect(result!.children).toHaveLength(1);
    const merged = result!.children[0] as ContentDocumentNode;
    expect(merged.id).toBe('p1');
    expect(merged.contents.de).toBe('one\ntwo');
    expect(merged.children.map((c) => c.id)).toEqual(['p1a']);
  });

  test('merges headings with a space separator', () => {
    const d = doc([heading('h1', 'Hello'), heading('h2', 'World')]);
    const result = mergeNodesInDoc(['h1', 'h2'], d, idx(d));
    expect(result).not.toBeNull();
    const merged = result!.children[0] as HeadingDocumentNode;
    expect(merged.contents.de).toBe('Hello World');
  });

  test('floors merged TEXT content to NEWLINES and joins with a single newline', () => {
    // Both sources are TEXT; the join inserts a literal "\n", so the result
    // must be at least NEWLINES (TEXT would render the break as a space).
    const d = doc([content('p1', 'one'), content('p2', 'two')]);
    const result = mergeNodesInDoc(['p1', 'p2'], d, idx(d));
    const merged = result!.children[0] as ContentDocumentNode;
    expect(merged.format).toBe('NEWLINES');
    expect(merged.contents.de).toBe('one\ntwo');
  });

  test('keeps MARKDOWN_MINIMAL content format over TEXT', () => {
    const p1: ContentDocumentNode = { ...content('p1', '*one*'), format: 'MARKDOWN_MINIMAL' };
    const p2: ContentDocumentNode = content('p2', 'two');
    const d = doc([p1, p2]);
    const result = mergeNodesInDoc(['p1', 'p2'], d, idx(d));
    const merged = result!.children[0] as ContentDocumentNode;
    expect(merged.format).toBe('MARKDOWN_MINIMAL');
    expect(merged.contents.de).toBe('*one*\ntwo');
    expect(isValidDocument(result)).toBe(true);
  });

  test('merges contiguous footnote leaves (no children, single-line join)', () => {
    const h: HeadingDocumentNode = {
      ...heading('h1', 'H'),
      children: [footnote('f1', 'a'), footnote('f2', 'b')],
    };
    const d = doc([h]);
    const result = mergeNodesInDoc(['f1', 'f2'], d, idx(d));
    expect(result).not.toBeNull();
    const parent = getNodeAtPath(result!, [0]) as HeadingDocumentNode;
    expect(parent.children).toHaveLength(1);
    const merged = parent.children[0] as FootnoteDocumentNode;
    expect(merged.type).toBe('FOOTNOTE');
    expect(merged.id).toBe('f1');
    // a footnote is single-line (TEXT or MARKDOWN_MINIMAL), so the texts join with a space
    expect(merged.contents.de).toBe('a b');
    expect(merged.format).toBe('TEXT');
    expect('children' in merged).toBe(false);
    expect(isValidDocument(result)).toBe(true);
  });

  test('merges adjacent list containers by concatenating their children', () => {
    const d = doc([
      list('l1', [listItem('a', 'one', '1.'), listItem('b', 'two', '2.')]),
      list('l2', [listItem('c', 'three', '3.')]),
    ]);
    const result = mergeNodesInDoc(['l1', 'l2'], d, idx(d));
    expect(result).not.toBeNull();
    expect(result!.children).toHaveLength(1);
    const merged = result!.children[0] as ListDocumentNode;
    expect(merged.type).toBe('LIST');
    expect(merged.id).toBe('l1');
    expect(merged.children.map((c) => c.id)).toEqual(['a', 'b', 'c']);
  });

  test('returns null when the selection cannot be merged', () => {
    const d = doc([heading('h1', 'A'), heading('h2', 'B'), heading('h3', 'C')]);
    expect(mergeNodesInDoc(['h1', 'h3'], d, idx(d))).toBeNull();
  });
});

describe('numbers in several languages', () => {
  const both = { de: '1. Abschnitt', fr: 'Section 1' };
  const twoTexts = { de: 'Zweck', fr: 'But' };
  const twoLanguages = { ...content('p1', ''), numbers: both, contents: twoTexts };

  test('a type change carries them all along', () => {
    const d = doc([twoLanguages]);
    const result = changeNodeTypeInDoc(d, idx(d), 'p1', 'HEADING', 'de')!;
    expect(result.children[0]).toMatchObject({ type: 'HEADING', numbers: both });
  });

  test('a type without a number loses them all', () => {
    const d = doc([twoLanguages]);
    const result = changeNodeTypeInDoc(d, idx(d), 'p1', 'TABLE', 'de')!;
    expect(result.children[0]).not.toHaveProperty('numbers');
  });

  test('a merge keeps the numbers of the first node', () => {
    const d = doc([twoLanguages, content('p2', 'x', '2')]);
    expect(mergeNodesInDoc(['p1', 'p2'], d, idx(d))!.children[0]).toMatchObject({ numbers: both });
  });

  test('list numbering reaches every language of an item', () => {
    const bilingual = {
      ...listItem('li1', ''),
      numbers: { de: 'x', fr: 'y' },
      children: [{ ...content('li1-c', ''), contents: twoTexts }],
    };
    const d = doc([list('l1', [bilingual, listItem('li2', 'nur deutsch')])]);

    const numbered = changeNodeTypeInDoc(d, idx(d), 'l1', 'LIST', 'de', 'numbered')!;
    const items = (numbered.children[0] as ListDocumentNode).children;
    expect(items.map((i) => i.numbers)).toEqual([{ de: '1.', fr: '1.' }, { de: '2.' }]);

    const plain = changeNodeTypeInDoc(d, idx(d), 'l1', 'LIST', 'de', 'unordered')!;
    expect((plain.children[0] as ListDocumentNode).children[0].numbers).toEqual({});
  });

  test('text turned into a list item: kept when unordered, generated when numbered', () => {
    const d = doc([twoLanguages]);
    const itemOf = (style: 'unordered' | 'numbered') =>
      (changeNodeTypeInDoc(d, idx(d), 'p1', 'LIST', 'de', style)!.children[0] as ListDocumentNode)
        .children[0];
    expect(itemOf('unordered').numbers).toEqual(both);
    expect(itemOf('numbered').numbers).toEqual({ de: '1.', fr: '1.' });
  });
});

describe('changeNodeTypeInDoc — parent-validity guard', () => {
  // A footnote may live under a CONTENT node, but ALLOWED_CHILDREN.CONTENT is ['FOOTNOTE'] only.
  // The in-place conversions replace the node where it stands, so without a parent check they can
  // leave a node its parent may not hold — reachable from the UI by selecting such a footnote and
  // pressing H.
  const footnoteUnderContent = (): DocumentRootNode => {
    const c: ContentDocumentNode = { ...content('c1', 'body'), children: [footnote('f1', 'note')] };
    return doc([c]);
  };

  test('refuses to convert a footnote under a content node to a heading', () => {
    const d = footnoteUnderContent();
    expect(changeNodeTypeInDoc(d, idx(d), 'f1', 'HEADING', 'de')).toBeNull();
  });

  test('refuses to convert it to content, which the parent may not hold either', () => {
    const d = footnoteUnderContent();
    expect(changeNodeTypeInDoc(d, idx(d), 'f1', 'CONTENT', 'de')).toBeNull();
  });

  test('still allows the same conversion where the parent permits it', () => {
    // Under a HEADING, both HEADING and CONTENT are allowed children.
    const h: HeadingDocumentNode = { ...heading('h1', 'H'), children: [footnote('f1', 'note')] };
    const d = doc([h]);
    const asHeading = changeNodeTypeInDoc(d, idx(d), 'f1', 'HEADING', 'de');
    expect(asHeading).not.toBeNull();
    expect(isValidDocument(asHeading as DocumentRootNode)).toBe(true);
    expect(changeNodeTypeInDoc(d, idx(d), 'f1', 'CONTENT', 'de')).not.toBeNull();
  });

  test('leaves the document valid wherever a conversion is allowed to proceed', () => {
    const d = doc([content('c1', 'x'), heading('h1', 'H')]);
    for (const [id, target] of [
      ['c1', 'HEADING'],
      ['h1', 'CONTENT'],
      ['c1', 'FOOTNOTE'],
    ] as const) {
      const out = changeNodeTypeInDoc(d, idx(d), id, target, 'de');
      if (out) expect(isValidDocument(out)).toBe(true);
    }
  });
});

describe('changeNodeTypeInDoc — TABLE', () => {
  test('converts in place to a MARKDOWN table without a number, keeping the footnotes', () => {
    const c: ContentDocumentNode = {
      ...content('p1', '| a |', '3'),
      children: [footnote('f1', 'n')],
    };
    const d = doc([c]);
    const result = changeNodeTypeInDoc(d, idx(d), 'p1', 'TABLE', 'de')!;
    expect(result.children).toEqual([
      {
        id: 'p1',
        type: 'TABLE',
        format: 'MARKDOWN',
        contents: { de: '| a |' },
        children: [footnote('f1', 'n')],
      },
    ] satisfies TableDocumentNode[]);
    expect(isValidDocument(result)).toBe(true);
  });

  test('a heading turned into a table keeps its footnotes and lifts the rest', () => {
    const h: HeadingDocumentNode = {
      ...heading('h1', '| a |'),
      children: [footnote('f1', 'n'), content('c1', 'x')],
    };
    const d = doc([h]);
    const result = changeNodeTypeInDoc(d, idx(d), 'h1', 'TABLE', 'de')!;
    expect(result.children.map((c) => c.id)).toEqual(['h1', 'c1']);
    expect((result.children[0] as TableDocumentNode).children).toEqual([footnote('f1', 'n')]);
    expect(isValidDocument(result)).toBe(true);
  });

  test('refuses lists and list items', () => {
    const d = doc([list('l1', [listItem('li1', 'one', '1.')])]);
    expect(changeNodeTypeInDoc(d, idx(d), 'l1', 'TABLE', 'de')).toBeNull();
    expect(changeNodeTypeInDoc(d, idx(d), 'li1', 'TABLE', 'de')).toBeNull();
  });
});

describe('changeNodeTypeInDoc — DEFINITION_LIST', () => {
  test('converts in place to a MARKDOWN definition list without a number, keeping the footnotes', () => {
    const c: ContentDocumentNode = {
      ...content('p1', 'Bund :: Eidgenossenschaft', '3'),
      children: [footnote('f1', 'n')],
    };
    const d = doc([c]);
    const result = changeNodeTypeInDoc(d, idx(d), 'p1', 'DEFINITION_LIST', 'de')!;
    expect(result.children).toEqual([
      {
        id: 'p1',
        type: 'DEFINITION_LIST',
        format: 'MARKDOWN',
        contents: { de: 'Bund :: Eidgenossenschaft' },
        children: [footnote('f1', 'n')],
      },
    ] satisfies DefinitionListDocumentNode[]);
    expect(isValidDocument(result)).toBe(true);
  });

  test('refuses lists and list items', () => {
    const d = doc([list('l1', [listItem('li1', 'one', '1.')])]);
    expect(changeNodeTypeInDoc(d, idx(d), 'l1', 'DEFINITION_LIST', 'de')).toBeNull();
    expect(changeNodeTypeInDoc(d, idx(d), 'li1', 'DEFINITION_LIST', 'de')).toBeNull();
  });
});

describe('changeNodeTypeInDoc — READONLY', () => {
  test('a paragraph becomes a read-only block: number dropped, format kept', () => {
    const c: ContentDocumentNode = {
      ...content('p1', 'Siehe *auch* Art. 3', '2'),
      format: 'MARKDOWN_MINIMAL',
    };
    const d = doc([c]);
    const result = changeNodeTypeInDoc(d, idx(d), 'p1', 'READONLY', 'de')!;
    expect(result.children).toEqual([
      {
        id: 'p1',
        type: 'READONLY',
        format: 'MARKDOWN_MINIMAL',
        contents: { de: 'Siehe *auch* Art. 3' },
      },
    ]);
    expect(isValidDocument(result)).toBe(true);
  });

  test('a read-only block is a leaf: footnotes are lifted where the parent takes them', () => {
    const c: ContentDocumentNode = { ...content('p1', 'x'), children: [footnote('f1', 'n')] };
    const underHeading = doc([{ ...heading('h1', 'H'), children: [c] }]);
    const result = changeNodeTypeInDoc(underHeading, idx(underHeading), 'p1', 'READONLY', 'de')!;
    expect((result.children[0] as HeadingDocumentNode).children.map((n) => n.type)).toEqual([
      'READONLY',
      'FOOTNOTE',
    ]);
    expect(isValidDocument(result)).toBe(true);

    // the document root takes no footnote, so there the change is refused
    const atRoot = doc([c]);
    expect(changeNodeTypeInDoc(atRoot, idx(atRoot), 'p1', 'READONLY', 'de')).toBeNull();
  });

  test('a read-only block becomes a paragraph, its full Markdown reduced to what a paragraph takes', () => {
    const d = doc([
      {
        id: 'r1',
        type: 'READONLY',
        format: 'MARKDOWN',
        contents: { de: 'Siehe auch: [Frage](https://x.ch)' },
      },
    ]);
    const result = changeNodeTypeInDoc(d, idx(d), 'r1', 'CONTENT', 'de')!;
    expect(result.children[0]).toEqual({
      id: 'r1',
      numbers: {},
      type: 'CONTENT',
      format: 'TEXT',
      contents: { de: 'Siehe auch: [Frage](https://x.ch)' },
      children: [],
    });
    expect(isValidDocument(result)).toBe(true);
  });

  test('is refused for a list item and for a block that already is one', () => {
    const d = doc([
      list('l1', [listItem('li1', 'x', 'a.')]),
      { id: 'r1', type: 'READONLY', format: 'TEXT', contents: { de: 'x' } },
    ]);
    expect(changeNodeTypeInDoc(d, idx(d), 'li1', 'READONLY', 'de')).toBeNull();
    expect(changeNodeTypeInDoc(d, idx(d), 'r1', 'READONLY', 'de')).toBeNull();
  });
});
