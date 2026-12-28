import { describe, expect, it } from 'vitest';
import type { DocumentNode, ListItemDocumentNode } from '../types/document';
import { generatedNumbers, numberIn, upgradeNumbers, withNumberIn } from './numbers';

describe('numberIn', () => {
  it('reads one language and never another one', () => {
    expect(numberIn({ de: '1. Abschnitt', fr: 'Section 1' }, 'de')).toBe('1. Abschnitt');
    expect(numberIn({ fr: 'Section 1' }, 'de')).toBeNull();
    expect(numberIn({ de: '' }, 'de')).toBeNull();
  });
});

describe('withNumberIn', () => {
  it('changes or removes one language and carries the others along', () => {
    const numbers = { de: 'a.', fr: 'a)' };
    expect(withNumberIn(numbers, 'de', 'b.')).toEqual({ de: 'b.', fr: 'a)' });
    expect(withNumberIn(numbers, 'de', null)).toEqual({ fr: 'a)' });
    expect(numbers).toEqual({ de: 'a.', fr: 'a)' });
  });
});

describe('generatedNumbers', () => {
  const item = (
    numbers: ListItemDocumentNode['numbers'],
    contents: Record<string, string>
  ): DocumentNode => ({
    id: 'li',
    numbers,
    type: 'LIST_ITEM',
    children: [{ id: 'c', numbers: {}, type: 'CONTENT', format: 'TEXT', contents, children: [] }],
  });

  it('numbers every language the node has a number or text in', () => {
    expect(generatedNumbers(item({ it: 'x' }, { de: 'eins', fr: 'un' }), '2.', 'de')).toEqual({
      de: '2.',
      fr: '2.',
      it: '2.',
    });
  });

  it('uses the edited language when there is no text yet', () => {
    expect(generatedNumbers(item({}, { de: '' }), '1.', 'fr')).toEqual({ fr: '1.' });
  });

  it('clears every language without a label', () => {
    expect(generatedNumbers(item({ de: '1.', fr: '1.' }, { de: 'eins' }), null, 'de')).toEqual({});
  });
});

describe('upgradeNumbers', () => {
  const upgradeChildren = (...children: unknown[]) =>
    (upgradeNumbers({ id: 'r', type: 'DOCUMENT', children }) as { children: unknown[] }).children;
  const content = { id: 'c', type: 'CONTENT', format: 'TEXT', children: [] };

  it('numbers a node without text in every language of the document', () => {
    const [list] = upgradeChildren(
      {
        id: 'l',
        number: null,
        type: 'LIST',
        children: [{ id: 'li', number: 'a.', type: 'LIST_ITEM', children: [] }],
      },
      { ...content, number: null, contents: { de: 'x' } },
      { ...content, id: 'c2', number: '2', contents: { fr: 'y' } }
    );
    expect(list).toEqual({
      id: 'l',
      type: 'LIST',
      children: [{ id: 'li', numbers: { de: 'a.', fr: 'a.' }, type: 'LIST_ITEM', children: [] }],
    });
  });

  it('falls back to German when the document has no text', () => {
    expect(upgradeChildren({ ...content, number: '1', contents: {} })).toEqual([
      { ...content, numbers: { de: '1' }, contents: {} },
    ]);
  });

  it('turns null and an empty number into no numbers', () => {
    expect(
      upgradeChildren(
        { ...content, number: null, contents: { de: 'x' } },
        { ...content, number: '', contents: { de: 'x' } }
      )
    ).toMatchObject([{ numbers: {} }, { numbers: {} }]);
  });

  it('leaves what was never allowed for the validation to report', () => {
    const invalid = [
      { id: 'l', number: '1', type: 'LIST', children: [] },
      { ...content, number: 5, contents: {} },
      { ...content, contents: {} },
      { ...content, number: '1', numbers: { de: '2' }, contents: {} },
    ];
    expect(upgradeChildren(...invalid)).toEqual(invalid);
  });

  it('does not touch a tree that is upgraded already', () => {
    const tree = {
      id: 'r',
      type: 'DOCUMENT',
      children: [{ ...content, numbers: { fr: '1' }, contents: { de: 'x' } }],
    };
    expect(upgradeNumbers(tree)).toEqual(tree);
  });
});
