// Counterform M12: the static twin is emitted at build time from the shell.
//
// The shell is the content source of truth (R-20261225-05). The twin is not a
// hand-maintained copy: tools/build-counterform.mjs reads the shell region of
// showcase/counterform/index.html and rewrites the twin region with the same
// sections and the same text, differing only in section ids. The test compares
// every character after whitespace normalization, and it compares the shipped
// file against a fresh build so the twin can never drift.

const SHELL_OPEN = /<main[^>]*data-shell-text[^>]*>/;
const TWIN_OPEN = /<div data-twin-text>([\s\S]*?)<\/div>\s*<\/div>\s*<p id="live"/;

/** The shell region's inner HTML, or a clear error. */
export function shellInner(html) {
  const open = SHELL_OPEN.exec(html);
  if (!open) throw new Error('twin: index.html has no data-shell-text region');
  const start = open.index + open[0].length;
  const end = html.indexOf('</main>', start);
  if (end < 0) throw new Error('twin: the shell region is not closed');
  return html.slice(start, end);
}

/** The twin region's inner HTML as shipped. */
export function twinInner(html) {
  const match = TWIN_OPEN.exec(html);
  if (!match) throw new Error('twin: index.html has no data-twin-text region');
  return match[1];
}

/** The twin content built from the shell: same markup, twin section ids. */
export function twinFromShell(inner) {
  return inner.replace(/id="chapter-(\d)"/g, 'id="twin-chapter-$1"');
}

/** Put a fresh twin region into the page. */
export function applyTwin(html) {
  const shell = shellInner(html);
  const twin = twinFromShell(shell);
  const match = TWIN_OPEN.exec(html);
  if (!match) throw new Error('twin: index.html has no data-twin-text region');
  const start = match.index + match[0].indexOf(match[1]);
  const end = start + match[1].length;
  return `${html.slice(0, start)}${twin}${html.slice(end)}`;
}

/** Every character, after tags out, entities decoded and whitespace normalised. */
export function normalizeText(html) {
  const withoutComments = html.replace(/<!--[\s\S]*?-->/g, ' ');
  const withoutTags = withoutComments.replace(/<[^>]+>/g, ' ');
  const decoded = withoutTags
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"');
  return decoded.replace(/\s+/g, ' ').trim();
}

/** Compare the shell's and the twin's shipped text, and name where they diverge. */
export function compareShellTwin(html) {
  const shell = normalizeText(shellInner(html));
  const twin = normalizeText(twinInner(html));
  let firstDifference = null;
  if (shell !== twin) {
    const limit = Math.min(shell.length, twin.length);
    let index = 0;
    while (index < limit && shell[index] === twin[index]) index += 1;
    firstDifference = {
      index,
      shell: shell.slice(index, index + 40),
      twin: twin.slice(index, index + 40),
    };
  }
  return { shell, twin, equal: shell === twin, firstDifference, shellLength: shell.length };
}

/** The twin the page would have if the build ran now (for --check). */
export function rebuilt(html) {
  return applyTwin(html);
}

/** A readable twin must carry every chapter section; count them. */
export function twinSections(html) {
  return [...twinInner(html).matchAll(/<section\b/g)].length;
}
