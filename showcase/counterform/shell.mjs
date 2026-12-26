// The shell and the twin are generated from the content file, not authored twice.
//
// v3's rule is that one file is the only source of every string (direction section 3.4). The canvas
// reads specimen.json; the semantic shell is rendered from it at build time, and the twin is that
// same markup with the section ids renamed. A string added to the canvas and not to the shell is
// therefore not possible, which is what makes the shell-equals-twin test a fact rather than a
// promise.

const esc = (value) => String(value)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

const SHELL_OPEN = /<main[^>]*data-shell-text[^>]*>/;

function labelFor(line) {
  return `${line.label ?? 'Specimen line'}`;
}

/** The reading order of one chapter: heading, kicker, deck, then the labeled blocks. */
function chapterSection(chapter, data, index) {
  const id = `chapter-${index + 1}`;
  const heading = `chapter-${index + 1}-title`;
  const parts = [`<section id="${id}" aria-labelledby="${heading}">`, `  <h2 id="${heading}">${esc(chapter.title)}</h2>`, `  <p class="kicker">${esc(chapter.kicker)}</p>`];
  if (chapter.id === 'sheet') {
    parts.push(`  <p>${esc(data.cover.deck)}</p>`);
    parts.push(`  <h3>${esc(data.cover.mark.label)}</h3>`);
    parts.push(`  <p>${esc(data.cover.provenance.join('. '))}.</p>`);
    parts.push(`  <h3>${esc(data.cover.glyphset.label)}</h3>`);
    parts.push(`  <p>${esc(data.cover.glyphset.value.replace('{glyphs}', String(data.numbers.glyphs)).replace('{hebrewGlyphs}', String(data.numbers.hebrewGlyphs)))}</p>`);
    return parts;
  }
  if (chapter.headline) parts.push(`  <p><strong>${esc(chapter.headline)}</strong></p>`);
  if (chapter.deck) parts.push(`  <p>${esc(chapter.deck)}</p>`);
  if (chapter.id === 'size') {
    const sizes = [48, 32, 22, 15, 11];
    sizes.forEach((size, at) => {
      const line = data.specimen.find((entry) => entry.id === `size-${size}`);
      if (!line) return;
      parts.push(`  <h3>${esc(labelFor(line).replace(/\s*\/\s*counter \{c\d+\} px$/, ''))}</h3>`);
      parts.push(`  <p>${esc(chapter.sentence)}</p>`);
      void at;
    });
    parts.push(`  <h3>${esc(chapter.pairTitle)}</h3>`);
    parts.push(`  <p>${esc(chapter.pairLabelA)}: ${esc(chapter.sentence)}</p>`);
    parts.push(`  <p>${esc(chapter.pairLabelB)}: ${esc(chapter.sentence)}</p>`);
    parts.push(`  <p>${esc(chapter.pairCaption)}</p>`);
    parts.push(`  <h3>${esc(chapter.control.label)}</h3>`);
    parts.push(`  <p>${esc(chapter.control.states.join(' / '))}. ${esc(chapter.control.hint)}</p>`);
    parts.push(`  <p>${esc(chapter.footnote)}</p>`);
  }
  if (chapter.id === 'weight') {
    parts.push(`  <p>${esc(chapter.extremes)}</p>`);
    for (const line of data.specimen.filter((entry) => entry.id.startsWith('weight-'))) {
      parts.push(`  <h3>${esc(labelFor(line).replace(/\s*\/\s*counter \{w\d+\} px$/, ''))}</h3>`);
      parts.push(`  <p>${esc(line.text)}</p>`);
    }
    parts.push(`  <h3>${esc(chapter.bracketLabel)}</h3>`);
    parts.push(`  <p>${esc(chapter.footnote)}</p>`);
    parts.push(`  <p>${esc(chapter.beat)}</p>`);
  }
  if (chapter.id === 'measure') {
    for (const paragraph of chapter.body) parts.push(`  <p>${esc(paragraph)}</p>`);
    parts.push(`  <h3>${esc(chapter.control.label)}</h3>`);
    parts.push(`  <p>${esc(chapter.control.states.join(' / '))}. ${esc(chapter.control.hint)}</p>`);
    parts.push(`  <p>${esc(chapter.margin.map((note) => note.label).join(' / '))}</p>`);
    parts.push(`  <p>${esc(chapter.footnote)}</p>`);
  }
  if (chapter.id === 'direction') {
    for (const paragraph of chapter.body ?? []) parts.push(`  <p>${esc(paragraph)}</p>`);
    parts.push('  <div dir="rtl" lang="he">');
    for (const line of data.hebrew.lines) parts.push(`    <p>${esc(line)}</p>`);
    parts.push('  </div>');
    parts.push(`  <h3>${esc(chapter.transliterationLabel)}</h3>`);
    parts.push(`  <p>${esc(chapter.transliteration)}</p>`);
    parts.push(`  <h3>${esc(chapter.translationLabel)}</h3>`);
    parts.push(`  <p>${esc(chapter.translation)}</p>`);
    parts.push(`  <h3>${esc(chapter.measure.label)}</h3>`);
    parts.push(`  <p>${esc(chapter.measure.value.replace('{heChars}', String(data.hebrew.lines.join(' ').replace(/\s+/g, '').length)).replace('{latChars}', String(chapter.translation.replace(/\s+/g, '').length)))}</p>`);
    for (const row of data.colophon.rows) parts.push(`  <p>${esc(row)}</p>`);
    parts.push(`  <p>${esc(data.colophon.licences)}</p>`);
    parts.push(`  <p>${esc(data.colophon.invented)}</p>`);
    parts.push(`  <p>${esc(data.colophon.reduced)}</p>`);
  }
  parts.push('</section>');
  return parts;
}

/** The shell's inner HTML, from the content file alone. */
export function renderShell(data) {
  const parts = [
    `<h1>${esc(data.cover.title)}</h1>`,
    `<p>${esc(data.meta)}</p>`,
    `<nav aria-label="Chapters">`,
    '  <ol>',
    ...data.chrome.rail.map((name, index) => `    <li><a href="#chapter-${index + 1}" id="chapter-link-${index + 1}">${esc(name)}</a></li>`),
    '  </ol>',
    '</nav>',
    `<h2>${esc(data.cover.kicker)}</h2>`,
    `<p>${esc(data.cover.deck)}</p>`,
    ...data.chapters.flatMap((chapter, index) => chapterSection(chapter, data, index)),
  ];
  return `\n${parts.join('\n')}\n`;
}

/** Put a freshly rendered shell into the page, keeping the region's attributes. */
export function applyShell(html, data) {
  const open = SHELL_OPEN.exec(html);
  if (!open) throw new Error('shell: index.html has no data-shell-text region');
  const start = open.index + open[0].length;
  const end = html.indexOf('</main>', start);
  if (end < 0) throw new Error('shell: the shell region is not closed');
  return `${html.slice(0, start)}${renderShell(data)}${html.slice(end)}`;
}
