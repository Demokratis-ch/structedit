# node-numbering Specification

## Purpose
Give a node a number label per language (`1. Abschnitt` / `Section 1`), the way its text is kept, so that numbers survive a trip through StructEdit in every language.

## Requirements
### Requirement: Numbers are keyed by language

`HEADING`, `CONTENT`, `CONTENT_GROUP`, `LIST_ITEM` and `FOOTNOTE` SHALL carry `numbers`, an object of number labels by language; a language without a number has no key. Every other type SHALL NOT have the field. A single `number` is invalid.

#### Scenario: Languages differ

- **WHEN** a heading with `numbers: { de: '1. Abschnitt', fr: 'Section 1' }` is opened and exported without edits
- **THEN** the exported heading has the same `numbers`

### Requirement: The editor shows and edits the current language only

The tree, the preview and the number input SHALL show the number of the editor's language and no other. Editing or clearing it SHALL leave the other languages as they are. The table of contents SHALL take a heading's number from the language it takes its text from.

#### Scenario: Editing one language

- **WHEN** the editor's language is `de` and the user changes the number of a node with `{ de: 'a.', fr: 'a)' }` to `b.`
- **THEN** its numbers are `{ de: 'b.', fr: 'a)' }`

### Requirement: Operations carry all languages

A type change, a move and a merge SHALL carry the numbers of every language along; a merge keeps those of the first node. Numbers the editor generates for lists SHALL be set in every language the item has a number or text in, and choosing an unordered list for existing items SHALL clear them in every language.

#### Scenario: Renumbering a bilingual list

- **WHEN** a list whose items have German and French text is changed to a numbered list
- **THEN** its items are numbered `1.`, `2.`, … in both languages

### Requirement: Single numbers are upgraded

DocTree files with a single `number` per node, and documents stored before schema version 4 SHALL be upgraded on read: a node with text gets its number in the languages of that text, a node without in all languages of the document, and in German when there are none. The DocTree version stays 1.

#### Scenario: A file with single numbers is opened

- **WHEN** a file has a heading with `number: '1'` and German and French text
- **THEN** the heading has the numbers `{ de: '1', fr: '1' }`
