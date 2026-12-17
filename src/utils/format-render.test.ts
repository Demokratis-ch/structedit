import { describe, expect, it } from 'vitest';
import { hasInlineMarkdownMarks, renderContent } from './format-render';

const parseHtml = (html: string): Document =>
  new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');

const hasExecutableXss = (html: string): boolean => {
  const doc = parseHtml(html);
  if (doc.querySelector('script')) return true;
  if (doc.querySelector('img')) return true;
  if (doc.querySelector('iframe')) return true;
  for (const el of doc.querySelectorAll('*')) {
    for (const attr of Array.from(el.attributes)) {
      if (attr.name.startsWith('on')) return true;
      if (/^javascript:/i.test(attr.value.trim())) return true;
    }
  }
  return false;
};

describe('renderContent — TEXT', () => {
  it('escapes HTML and collapses newlines to a single space', () => {
    expect(renderContent('a <b>x</b>\nb', 'TEXT')).toBe('a &lt;b&gt;x&lt;/b&gt; b');
  });

  it('collapses multiple consecutive newlines to one space', () => {
    expect(renderContent('a\n\n\nb', 'TEXT')).toBe('a b');
  });

  it('escapes ampersands and quotes', () => {
    expect(renderContent('Tom & Jerry "win"', 'TEXT')).toBe('Tom &amp; Jerry &quot;win&quot;');
  });

  it('strips XSS attempts', () => {
    const html = renderContent('<img src=x onerror=alert(1)>', 'TEXT');
    expect(hasExecutableXss(html)).toBe(false);
  });
});

describe('renderContent — NEWLINES', () => {
  it('escapes HTML and converts \\n to <br>', () => {
    expect(renderContent('line1\nline2', 'NEWLINES')).toBe('line1<br>line2');
  });

  it('escapes angle brackets', () => {
    expect(renderContent('<x>\nb', 'NEWLINES')).toBe('&lt;x&gt;<br>b');
  });

  it('keeps multiple consecutive line breaks', () => {
    expect(renderContent('a\n\nb', 'NEWLINES')).toBe('a<br><br>b');
  });

  it('strips XSS attempts', () => {
    const html = renderContent('<img src=x onerror=alert(1)>', 'NEWLINES');
    expect(hasExecutableXss(html)).toBe(false);
  });
});

describe('renderContent — MARKDOWN_MINIMAL', () => {
  it('renders bold, italic, strike, sup and sub', () => {
    const html = renderContent('**a** *b* ~~c~~ ^d^ ~e~', 'MARKDOWN_MINIMAL');
    expect(html).toContain('<strong>a</strong>');
    expect(html).toContain('<em>b</em>');
    // strike may render as <s> or <del>
    expect(html).toMatch(/<s>c<\/s>|<del>c<\/del>/);
    expect(html).toContain('<sup>d</sup>');
    expect(html).toContain('<sub>e</sub>');
  });

  describe('links', () => {
    it('renders an inline link', () => {
      expect(renderContent('see [the site](https://demokratis.ch) now', 'MARKDOWN_MINIMAL')).toBe(
        'see <a href="https://demokratis.ch">the site</a> now'
      );
    });

    it('drops the title of an inline link', () => {
      expect(renderContent('[site](https://demokratis.ch "Demokratis")', 'MARKDOWN_MINIMAL')).toBe(
        '<a href="https://demokratis.ch">site</a>'
      );
    });

    it('renders reference-style links and hides their definitions', () => {
      const source =
        'see [Art. 2][a2], [the site][] and [SR 101]\n\n[a2]: https://example.com/art-2\n[The Site]: https://demokratis.ch\n[sr 101]: <https://example.com/sr101> "Bundesverfassung"';
      expect(renderContent(source, 'MARKDOWN_MINIMAL')).toBe(
        'see <a href="https://example.com/art-2">Art. 2</a>, <a href="https://demokratis.ch">the site</a> and <a href="https://example.com/sr101">SR 101</a>'
      );
    });

    it('leaves a reference without a definition as literal text', () => {
      expect(renderContent('see [Art. 2][a2] and [note]', 'MARKDOWN_MINIMAL')).toBe(
        'see [Art. 2][a2] and [note]'
      );
    });

    it('applies marks inside the link text and around the link, never inside the URL', () => {
      expect(
        renderContent('**see** [*Art.* 2](https://example.com/a*b*c~d~e)', 'MARKDOWN_MINIMAL')
      ).toBe('<strong>see</strong> <a href="https://example.com/a*b*c~d~e"><em>Art.</em> 2</a>');
    });

    it('removes the href of an unsafe URL scheme', () => {
      const html = renderContent('[click](javascript:alert(1))', 'MARKDOWN_MINIMAL');
      expect(html).not.toContain('javascript:');
      expect(html).toContain('click');
      expect(hasExecutableXss(html)).toBe(false);
    });

    it('cannot break out of the href attribute', () => {
      const html = renderContent('[x](https://e.com/"onmouseover="alert(1))', 'MARKDOWN_MINIMAL');
      expect(html).not.toMatch(/<a[^>]*\sonmouseover=/);
      expect(hasExecutableXss(html)).toBe(false);
    });

    it('still collapses newlines around a link', () => {
      expect(renderContent('a\n[b](https://e.com)\nc', 'MARKDOWN_MINIMAL')).toBe(
        'a <a href="https://e.com">b</a> c'
      );
    });
  });

  it('does NOT preserve newlines (MARKDOWN_MINIMAL is single-line per platform spec)', () => {
    const html = renderContent('first\nsecond', 'MARKDOWN_MINIMAL');
    // The format has no newline rule — per the Demokratis platform spec it's purely
    // inline marks on a single line of text. Renderer collapses to a single space.
    expect(html).not.toContain('<br>');
    expect(html).toBe('first second');
  });

  it('does not render block elements like # heading', () => {
    const html = renderContent('# heading', 'MARKDOWN_MINIMAL');
    expect(html).not.toContain('<h1>');
    expect(html).toContain('# heading');
  });

  it('escapes raw HTML in source', () => {
    const html = renderContent('<script>alert(1)</script>', 'MARKDOWN_MINIMAL');
    expect(html).not.toContain('<script>');
  });

  it('strips XSS attempts', () => {
    const html = renderContent('<img src=x onerror=alert(1)>', 'MARKDOWN_MINIMAL');
    expect(hasExecutableXss(html)).toBe(false);
  });

  // The MARKDOWN_MINIMAL pipeline is intentionally a tiny non-nesting regex pass
  // (see design D3: "no nesting beyond one level"). The tests below pin down the
  // current deterministic output for inputs that mix or nest delimiters, so that
  // future tweaks to the regex order/non-greediness can't silently regress them.
  describe('pathological inputs (regression pins)', () => {
    it('triple tildes around a word collapse to nested sub+s (acceptable)', () => {
      // 3+strike+3 tildes: the inner `~~strike~~` becomes <s>, then the outer
      // single tildes become <sub> wrapping it.
      expect(renderContent('~~~strike~~~', 'MARKDOWN_MINIMAL')).toBe('<sub><s>strike</s></sub>');
    });

    it('mixed asterisks `**a*b**` produce no <strong> (lossy by design)', () => {
      const out = renderContent('**a*b**', 'MARKDOWN_MINIMAL');
      expect(out).not.toContain('<strong>');
      // The single-* pass picks up the `*a*` slice, leaving the surrounding `*` literal.
      expect(out).toContain('<em>a</em>');
      // No XSS or stray HTML — output is sanitized text + the single em.
      expect(hasExecutableXss(out)).toBe(false);
    });

    it('orphan trailing carets stay literal', () => {
      const out = renderContent('a^x^2^^', 'MARKDOWN_MINIMAL');
      expect(out).toContain('<sup>x</sup>');
      // The final unmatched `^^` survives as plain text.
      expect(out).toContain('2^^');
    });

    it('does not wrap unbalanced delimiters', () => {
      // No closing star: input passes through with the single * literal.
      expect(renderContent('*unclosed', 'MARKDOWN_MINIMAL')).toBe('*unclosed');
    });
  });
});

describe('renderContent — MARKDOWN', () => {
  it('renders unordered lists', () => {
    const html = renderContent('- a\n- b', 'MARKDOWN');
    expect(html).toContain('<ul>');
    expect(html).toContain('<li>a</li>');
    expect(html).toContain('<li>b</li>');
  });

  it('renders a single newline as a <br> hard break (breaks: true)', () => {
    const html = renderContent('line one\nline two', 'MARKDOWN');
    expect(html).toMatch(/<br\s*\/?>/);
    expect(html).toContain('line one');
    expect(html).toContain('line two');
  });

  it('renders paragraphs and inline marks', () => {
    const html = renderContent('Hello **world**', 'MARKDOWN');
    expect(html).toContain('<strong>world</strong>');
  });

  it('strips XSS attempts in HTML', () => {
    const html = renderContent('<img src=x onerror=alert(1)>', 'MARKDOWN');
    expect(hasExecutableXss(html)).toBe(false);
  });

  it('strips javascript: links', () => {
    const html = renderContent('[click](javascript:alert(1))', 'MARKDOWN');
    expect(hasExecutableXss(html)).toBe(false);
    // The href, if present, must not be a javascript: URL
    const doc = parseHtml(html);
    const a = doc.querySelector('a');
    if (a) {
      expect(a.getAttribute('href') ?? '').not.toMatch(/^javascript:/i);
    }
  });

  it('renders ^x^ as <sup>x</sup>', () => {
    const html = renderContent('a^2^', 'MARKDOWN');
    expect(html).toContain('<sup>2</sup>');
  });

  it('renders ~x~ as <sub>x</sub>, not strikethrough', () => {
    const html = renderContent('H~2~O', 'MARKDOWN');
    expect(html).toContain('<sub>2</sub>');
    expect(html).not.toMatch(/<(?:s|del)>2<\/(?:s|del)>/);
  });

  it('still renders ~~x~~ as strikethrough (regression)', () => {
    const html = renderContent('~~gone~~', 'MARKDOWN');
    expect(html).toMatch(/<(?:s|del)>gone<\/(?:s|del)>/);
    expect(html).not.toContain('<sub>');
  });

  describe('does not mangle code spans / blocks / unrelated tildes & carets', () => {
    it('inline code span containing ~x~ stays literal', () => {
      const html = renderContent('see `~x~` here', 'MARKDOWN');
      expect(html).toContain('<code>~x~</code>');
      expect(html).not.toContain('<sub>');
    });

    it('inline code span containing ^x^ stays literal', () => {
      const html = renderContent('see `^x^` here', 'MARKDOWN');
      expect(html).toContain('<code>^x^</code>');
      expect(html).not.toContain('<sup>');
    });

    it('cd ~/foo and ~/bar is not mangled into a <sub>', () => {
      const html = renderContent('cd ~/foo and ~/bar', 'MARKDOWN');
      expect(html).not.toContain('<sub>');
      expect(html).toContain('cd ~/foo and ~/bar');
    });

    it('a^2 + b^2 is not collapsed into a single <sup>', () => {
      const html = renderContent('a^2 + b^2', 'MARKDOWN');
      expect(html).not.toContain('<sup>');
      expect(html).toContain('a^2 + b^2');
    });

    it('~space inside~ is not matched (regex requires no whitespace inside)', () => {
      const html = renderContent('approx ~10 ms ~20 ms', 'MARKDOWN');
      expect(html).not.toContain('<sub>');
      expect(html).toContain('approx ~10 ms ~20 ms');
    });

    it('fenced code block keeps ~x~ literal inside <pre><code>', () => {
      const html = renderContent('```\ncd ~/foo~\n```', 'MARKDOWN');
      expect(html).toContain('<pre>');
      expect(html).toContain('<code>');
      // The fenced body must NOT contain `<sub>` text (escaped or otherwise) and must
      // preserve the original `~/foo~` characters verbatim.
      expect(html).toMatch(/<code[^>]*>[\s\S]*cd ~\/foo~[\s\S]*<\/code>/);
      expect(html).not.toMatch(/&lt;sub&gt;|<sub>/);
    });

    it('fenced code block with language tag keeps ^x^ literal', () => {
      // Inner content `^2^` would normally be turned into <sup>; inside a fenced block
      // it must stay literal regardless of the language tag on the opener.
      const html = renderContent('```js\na = b^2^\n```', 'MARKDOWN');
      expect(html).toMatch(/<code[^>]*>[\s\S]*a = b\^2\^[\s\S]*<\/code>/);
      expect(html).not.toMatch(/&lt;sup&gt;|<sup>/);
    });
  });
});

describe('renderContent — MARKDOWN definition lists', () => {
  it('renders a paragraph of Term :: Value lines as a <dl>, with inline marks on both sides', () => {
    expect(renderContent('Bund :: Eidgenossenschaft\n**Kanton** :: Stand', 'MARKDOWN')).toBe(
      '<dl><dt>Bund</dt><dd>Eidgenossenschaft</dd><dt><strong>Kanton</strong></dt><dd>Stand</dd></dl>'
    );
  });

  it('only converts paragraphs whose every line is a pair', () => {
    expect(renderContent('Begriffe:\n\nBund :: Eidgenossenschaft', 'MARKDOWN')).toBe(
      '<p>Begriffe:</p>\n<dl><dt>Bund</dt><dd>Eidgenossenschaft</dd></dl>'
    );
    expect(renderContent('Bund :: Eidgenossenschaft\nNur Text', 'MARKDOWN')).not.toContain('<dl>');
  });

  it('splits only at a separator in plain text, with whitespace on both sides', () => {
    for (const source of ['`a :: b`', '**a :: b**', 'A::B']) {
      expect(renderContent(source, 'MARKDOWN')).not.toContain('<dl>');
    }
  });
});

describe('renderContent — bare HTML in MARKDOWN source', () => {
  it('drops bare block HTML', () => {
    const html = renderContent('<div>raw block</div>', 'MARKDOWN');
    expect(html).not.toContain('<div>');
  });

  it('drops bare inline HTML even when wrapped in a paragraph', () => {
    const html = renderContent('hello <span class="x">there</span> world', 'MARKDOWN');
    expect(html).not.toContain('<span');
    expect(html).toContain('hello');
    expect(html).toContain('world');
  });

  it('drops bare HTML even for tags that DOMPurify would otherwise allow', () => {
    // `<strong>` is in the MARKDOWN allow-list, but it came from raw HTML in
    // source, not from `**…**`. The Markdown delimiters are the only path to
    // an emphasized output; raw tags must be stripped.
    const html = renderContent('<strong>raw</strong>', 'MARKDOWN');
    expect(html).not.toContain('<strong>');
  });

  it('still renders Markdown bold from `**` (regression)', () => {
    const html = renderContent('**md bold**', 'MARKDOWN');
    expect(html).toContain('<strong>md bold</strong>');
  });

  it('drops bare <script> with no XSS leak', () => {
    const html = renderContent('<script>alert(1)</script>', 'MARKDOWN');
    expect(hasExecutableXss(html)).toBe(false);
    expect(html).not.toContain('<script');
  });

  it('preserves CommonMark autolinks (angle-bracket syntax produces a link token, not an html token)', () => {
    const html = renderContent('<https://example.com>', 'MARKDOWN');
    expect(html).toContain('href="https://example.com"');
  });

  it('preserves GFM tables (CommonMark + GFM contract)', () => {
    const html = renderContent('| a | b |\n|---|---|\n| 1 | 2 |', 'MARKDOWN');
    expect(html).toContain('<table>');
    expect(html).toContain('<td>1</td>');
  });

  it('preserves GFM strikethrough', () => {
    const html = renderContent('~~gone~~', 'MARKDOWN');
    expect(html).toMatch(/<(?:s|del)>gone<\/(?:s|del)>/);
  });
});

describe('renderContent — no spurious trailing whitespace', () => {
  // The rendered output is set via dangerouslySetInnerHTML into a contentEditable with
  // `white-space: pre-wrap`. A trailing newline (which marked appends after each block)
  // would render as a visible blank line and look like the format change "added a
  // newline to the contents". Output must be trimmed.
  it('MARKDOWN output has no trailing newline', () => {
    expect(renderContent('hello', 'MARKDOWN')).not.toMatch(/\n+$/);
  });

  it('MARKDOWN list output has no trailing newline', () => {
    expect(renderContent('- a\n- b', 'MARKDOWN')).not.toMatch(/\n+$/);
  });

  it('MARKDOWN_MINIMAL output has no trailing newline', () => {
    expect(renderContent('**bold**\n', 'MARKDOWN_MINIMAL')).not.toMatch(/\s+$/);
  });

  it('TEXT output has no trailing whitespace', () => {
    expect(renderContent('hello\n', 'TEXT')).not.toMatch(/\s+$/);
  });
});

describe('hasInlineMarkdownMarks', () => {
  it('returns false for plain text', () => {
    expect(hasInlineMarkdownMarks('just words')).toBe(false);
    expect(hasInlineMarkdownMarks('')).toBe(false);
  });

  it('returns true for markdown bold/italic/strike', () => {
    expect(hasInlineMarkdownMarks('**bold**')).toBe(true);
    expect(hasInlineMarkdownMarks('*italic*')).toBe(true);
    expect(hasInlineMarkdownMarks('~~strike~~')).toBe(true);
  });

  it('returns true for sup/sub markdown marks', () => {
    expect(hasInlineMarkdownMarks('x^2^ + y')).toBe(true);
    expect(hasInlineMarkdownMarks('H~2~O')).toBe(true);
  });

  it('returns true for links', () => {
    expect(hasInlineMarkdownMarks('see [site](https://example.com)')).toBe(true);
  });

  it('returns false for what MARKDOWN_MINIMAL does not render: code spans and newlines', () => {
    // Neither survives the format anyway (a newline collapses to a space, like in TEXT),
    // so a node carrying only these can safely drop to TEXT.
    expect(hasInlineMarkdownMarks('see `code`')).toBe(false);
    expect(hasInlineMarkdownMarks('line one\nline two')).toBe(false);
  });
});

describe('renderContent — purity', () => {
  it('returns identical output across two calls with the same input', () => {
    const out1 = renderContent('**hi**\n- x', 'MARKDOWN');
    const out2 = renderContent('**hi**\n- x', 'MARKDOWN');
    expect(out1).toBe(out2);
  });

  it('handles empty string', () => {
    expect(renderContent('', 'TEXT')).toBe('');
    expect(renderContent('', 'NEWLINES')).toBe('');
    expect(renderContent('', 'MARKDOWN_MINIMAL')).toBe('');
  });
});
