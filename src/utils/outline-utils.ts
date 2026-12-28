import type { DocumentNode, DocumentRootNode, Language, LocalizedText } from '../types/document';
import { numberIn } from './numbers';

export interface OutlineEntry {
  id: string;
  number: string | null;
  text: string;
  depth: number;
}

function stripHtml(html: string): string {
  return html.replace(/<[^>]*>/g, '');
}

/** The language to show a heading in: the wanted one, or the first it has if it lacks that. */
function getShownLanguage(contents: LocalizedText, language: Language): Language {
  if (contents[language] !== undefined) return language;
  return (Object.keys(contents)[0] as Language | undefined) ?? language;
}

export function getDocumentOutline(root: DocumentRootNode, language: Language): OutlineEntry[] {
  const result: OutlineEntry[] = [];

  function walk(node: DocumentNode, depth: number) {
    if (node.type === 'HEADING') {
      const shown = getShownLanguage(node.contents, language);
      result.push({
        id: node.id,
        number: numberIn(node.numbers, shown),
        text: stripHtml(node.contents[shown] ?? ''),
        depth,
      });
      // Recurse into heading children to find nested headings
      for (const child of node.children) {
        walk(child, depth + 1);
      }
    } else if ('children' in node && node.children) {
      // For container nodes (document, list, list_item), look inside for headings
      for (const child of node.children) {
        walk(child, depth);
      }
    }
  }

  for (const child of root.children) {
    walk(child, 0);
  }

  return result;
}
