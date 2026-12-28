import type {
  BlockDocumentNode,
  ContentDocumentNode,
  DocumentChildNode,
  DocumentRootNode,
  HeadingDocumentNode,
  Language,
  ListDocumentNode,
} from '../../types/document';
import { generateId } from '../document-utils';

/**
 * Create a document root node for testing
 */
export function createDoc(children: DocumentChildNode[]): DocumentRootNode {
  return {
    id: generateId(),
    type: 'DOCUMENT',
    children,
  };
}

/**
 * Create a content node for testing
 */
export function content(text: string, lang: Language = 'de'): ContentDocumentNode {
  return {
    id: generateId(),
    numbers: {},
    type: 'CONTENT',
    format: 'TEXT',
    contents: { [lang]: text },
    children: [],
  };
}

/**
 * Create a heading node for testing
 */
export function heading(
  text: string,
  children: BlockDocumentNode[] = [],
  lang: Language = 'de'
): HeadingDocumentNode {
  return {
    id: generateId(),
    numbers: {},
    type: 'HEADING',
    format: 'TEXT',
    contents: { [lang]: text },
    children,
  };
}

/**
 * Create a list node for testing
 */
export function list(items: { number: string | null; content: string }[]): ListDocumentNode {
  return {
    id: generateId(),
    type: 'LIST',
    children: items.map((item) => ({
      id: generateId(),
      numbers: item.number ? { de: item.number } : {},
      type: 'LIST_ITEM' as const,
      children: [content(item.content)],
    })),
  };
}
