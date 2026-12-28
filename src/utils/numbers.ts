import {
  type DocumentNode,
  hasContent,
  hasNumber,
  type Language,
  type LocalizedText,
} from '../types/document';

/** A node's number in one language, or null when it has none there (missing or empty). */
export const numberIn = (numbers: LocalizedText, language: Language): string | null =>
  numbers[language] || null;

/** Set or remove (null) the number of one language; the other languages stay as they are. */
export const withNumberIn = (
  numbers: LocalizedText,
  language: Language,
  value: string | null
): LocalizedText => {
  const { [language]: _previous, ...others } = numbers;
  return value ? { ...others, [language]: value } : others;
};

const collectLanguages = (node: DocumentNode, found: Set<Language>): void => {
  for (const texts of [
    'numbers' in node ? node.numbers : {},
    'contents' in node ? node.contents : {},
  ]) {
    for (const [language, text] of Object.entries(texts)) {
      if (text) found.add(language as Language);
    }
  }
  if ('children' in node) {
    for (const child of node.children) collectLanguages(child, found);
  }
};

/**
 * The numbers for a label the editor generates ("1.", "a."). Unlike a typed number it goes to
 * every language the node has a number or text in, itself or below it: the other languages are
 * not visible while editing, and a renumbered list must not keep its old sequence there. A node
 * without any text yet gets it in `language`. A null label means no number in any language.
 */
export const generatedNumbers = (
  node: DocumentNode,
  label: string | null,
  language: Language
): LocalizedText => {
  if (!label) return {};
  const languages = new Set<Language>();
  collectLanguages(node, languages);
  if (languages.size === 0) languages.add(language);
  return Object.fromEntries([...languages].map((l) => [l, label]));
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const collectContentKeys = (node: unknown, found: Set<string>): void => {
  if (!isObject(node)) return;
  if (isObject(node.contents)) for (const key of Object.keys(node.contents)) found.add(key);
  if (Array.isArray(node.children)) for (const c of node.children) collectContentKeys(c, found);
};

/**
 * Upgrade a tree from the time when a node had one `number` for all languages (older DocTree
 * files, stored schema up to 3) to `numbers`. A node with text gets its number in the languages of that text, a
 * node without in all languages of the document (German if there are none).
 *
 * Takes raw input. What was never allowed is left in place, for the validation to report; a tree
 * that is upgraded already comes back unchanged.
 */
export function upgradeNumbers(tree: unknown): unknown {
  const documentLanguages = new Set<string>();
  collectContentKeys(tree, documentLanguages);
  if (documentLanguages.size === 0) documentLanguages.add('de');

  const upgrade = (node: unknown): unknown => {
    if (!isObject(node)) return node;
    const next = { ...node };
    const type = node.type as DocumentNode['type'];

    if (hasNumber(type)) {
      if (!('numbers' in node) && (node.number === null || typeof node.number === 'string')) {
        const own = hasContent(type) && isObject(node.contents) ? Object.keys(node.contents) : [];
        const languages = own.length > 0 ? own : [...documentLanguages];
        next.numbers = node.number
          ? Object.fromEntries(languages.map((language) => [language, node.number]))
          : {};
        delete next.number;
      }
    } else if (node.number === null) {
      delete next.number;
    }

    if (Array.isArray(node.children)) next.children = node.children.map(upgrade);
    return next;
  };

  return upgrade(tree);
}
