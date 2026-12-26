// v3 composition: one fixed screen, five chapters, every string from specimen.json.
//
// This module is pure: it takes the content file, the atlases that are resident and the reader's
// two instrument states, and returns exactly what the renderer draws and what a review row can
// measure. Nothing here touches the DOM, a clock or a GPU, so a test can lay out every chapter at
// both viewports and assert that no block overlaps another (V1), that every specimen line carries
// cut, master and size (V7), that the five size lines are one string (V8) and that each line's
// atlas is the one its declared band allows (V9).
//
// The numbers are CSS pixels. The canvas maps one world unit to one CSS pixel, so a 17 px body is
// 17 world units at the chapter pose; the camera travels between chapters, it never scales type.

export const TOKENS = Object.freeze({
  paper: [0.956, 0.945, 0.918],
  muted: [0.663, 0.686, 0.714],
  signal: [1.0, 0.541, 0.388],
  rule: [0.165, 0.173, 0.184],
  ink: [0.043, 0.043, 0.047],
});

export const FRAME = Object.freeze({
  desktop: Object.freeze({
    width: 1440, height: 900,
    margin: 64, content: Object.freeze({ x: 320, y: 72, w: 1056, h: 740 }),
    rail: Object.freeze({ x: 64, w: 208, top: 300, pitch: 52, h: 44 }),
    strip: Object.freeze({ rule: 836, baseline: 872, left: 64, right: 1376 }),
  }),
  phone: Object.freeze({
    width: 390, height: 844,
    margin: 20, content: Object.freeze({ x: 20, y: 60, w: 350, h: 696 }),
    rail: null,
    strip: Object.freeze({ rule: 760, baseline: 790, left: 20, right: 370, row: 798, bar: 812 }),
  }),
});

const LABEL = 11;
const LABEL_PHONE = 10;

/** The tracking the label grammar names: +0.10 em, inside Butterick's 5 to 12 percent. */
const trackingFor = (size) => size * 0.1;

/** Where a paragraph block's first baseline sits, from its top edge. */
const capTop = (size) => size * 0.78;

/**
 * Build one chapter's display list. `layouts(id, text, options)` must return a `src/text` layout
 * for a resident atlas; a missing atlas throws, because a chapter that cannot name the file it
 * draws from must not draw a substitute master.
 */
export function composeChapter({ data, layouts, chapter, viewport, state = {}, counters = null }) {
  const frame = FRAME[viewport === 'phone' ? 'phone' : 'desktop'];
  const phone = viewport === 'phone';
  const content = frame.content;
  const out = {
    chapter,
    viewport: phone ? 'phone' : 'desktop',
    frame,
    glyphs: [],
    solids: [],
    discs: [],
    blocks: [],
    boxes: [],
    atlases: [],
  };
  const use = (id) => {
    if (!out.atlases.includes(id)) out.atlases.push(id);
    return id;
  };

  // ---- primitives ------------------------------------------------------
  function quad(x, y, w, h, color, alpha = 1, layer = 'content') {
    if (w <= 0 || h <= 0) return;
    out.solids.push({ x, y, w, h, color, alpha, layer });
  }

  /** A disc, for the one round mark on the sheet: the dot over the counter. */
  function disc(cx, cy, radius, color, alpha = 1, layer = 'content') {
    out.discs.push({ x: cx, y: cy, r: radius, color, alpha, layer });
  }

  function rule(x, y, w, color = TOKENS.rule, alpha = 1, layer = 'content') {
    quad(Math.round(x), Math.round(y), Math.round(w), 1, color, alpha, layer);
  }

  /**
   * Lay a string out without drawing it: the fitting probe for the wordmark and the cap height.
   * It shares the one layout path, so a fit measured here is the fit the renderer draws.
   */
  function measure(atlas, value, { size, width = null, lineHeight = null, tracking = 0, align = 'left' }) {
    const id = use(atlas);
    const lh = lineHeight ?? size * 1.45;
    const layout = layouts(id, value, {
      size,
      maxWidth: width ?? undefined,
      align,
      lineHeight: lh / size,
      letterSpacing: tracking,
    });
    if (!layout) return null;
    return layout;
  }

  /**
   * One text run at a baseline, y down. `x` is the left edge, or `right` the right edge; `width`
   * is the measure the string wraps inside. Returns the block's box so the chapter can flow the
   * next block under it, and `id` names it for V1 and the label audit.
   */
  function text({
    atlas, value, size, x = null, right = null, baseline, width = null, align = 'left',
    lineHeight = null, tracking = 0, color = TOKENS.paper, alpha = 1, id = null, role = 'text',
    caps = false, specimen = null, layer = 'content',
  }) {
    const body = caps ? value.toUpperCase() : value;
    const layout = measure(atlas, body, { size, width, lineHeight, tracking, align });
    const lh = lineHeight ?? size * 1.45;
    if (!layout) {
      const empty = {
        id, role, chapter, x: x ?? right ?? 0, y: baseline - size * 0.8, w: width ?? 0, h: 0,
        lines: 0, baseline, size, layer, skipped: true, ...(specimen ?? {}),
      };
      out.blocks.push(empty);
      return { ...empty, layout: null };
    }
    const origin = right === null ? (x ?? 0) : right - (width ?? layout.width);
    for (const glyph of layout.glyphs) {
      out.glyphs.push({
        atlas: use(atlas),
        char: glyph.char,
        x: origin + glyph.x,
        y: baseline - (glyph.y + glyph.h),
        w: glyph.w,
        h: glyph.h,
        u0: glyph.u0, v0: glyph.v0, u1: glyph.u1, v1: glyph.v1,
        color,
        alpha,
        size,
        blockId: id,
        layer,
      });
    }
    const box = {
      id,
      role,
      chapter,
      x: origin,
      y: role === 'wordmark' ? baseline - size * 0.8 : baseline - size * 0.8,
      w: width ?? layout.width,
      h: role === 'wordmark' ? size * 0.82 : (layout.lineCount - 1) * lh + size * 1.22,
      lines: layout.lineCount,
      baseline,
      size,
      layer,
      ...(specimen ?? {}),
    };
    out.blocks.push(box);
    return { ...box, layout, lastBaseline: baseline + (layout.lineCount - 1) * lh };
  }

  /** A run whose right edge is a fixed column edge (labels, RTL lines, values). */
  function textRight(options) {
    const { right, width = null, ...rest } = options;
    return text({ ...rest, right, width, align: 'right' });
  }

  function labelBox({ x, baseline, value, color = TOKENS.muted, size = phone ? LABEL_PHONE : LABEL, id, right = null, specimen = null, layer = 'content', caps = true }) {
    const tracking = caps ? trackingFor(size) : 0;
    if (right !== null) {
      return textRight({ atlas: 'atlas-text', value, size, right, baseline, color, caps, tracking, id, role: 'label', specimen, layer });
    }
    return text({ atlas: 'atlas-text', value, size, x, baseline, color, caps, tracking, id, role: 'label', specimen, layer });
  }

  // ---- chrome ----------------------------------------------------------
  const chrome = composeChrome({ data, frame, phone, chapter, out, text, textRight, labelBox, rule, quad, use });

  switch (chapter) {
    case 0:
      composeCover({ data, phone, content, frame, counters, text, textRight, labelBox, rule, quad, disc, measure, out });
      break;
    case 1:
      composeSize({ data, phone, content, frame, state, counters, text, textRight, labelBox, rule, quad, out });
      break;
    case 2:
      composeWeight({ data, phone, content, frame, state, counters, text, textRight, labelBox, rule, quad, out });
      break;
    case 3:
      composeMeasure({ data, phone, content, frame, state, text, textRight, labelBox, rule, quad, out });
      break;
    case 4:
      composeDirection({ data, phone, content, frame, state, text, textRight, labelBox, rule, quad, out });
      break;
    default:
      throw new RangeError(`composeChapter: no chapter ${chapter}`);
  }
  out.chrome = chrome;
  return out;
}

/** The rail, the strip and the status: chrome, drawn outside the content scissor. */
function composeChrome({ data, frame, phone, chapter, out, text, textRight, labelBox, rule, quad, use }) {
  const chrome = { rail: [], strip: [], status: [] };
  const rail = data.chrome.rail;
  const position = `${String(chapter + 1).padStart(2, '0')} / ${String(rail.length).padStart(2, '0')}`;
  if (!phone) {
    const r = frame.rail;
    labelBox({ x: r.x, baseline: 236, value: data.chrome.railHeader, id: 'chrome.railHeader', layer: 'chrome' });
    rule(r.x, 260, r.w, TOKENS.rule, 1, 'chrome');
    for (let index = 0; index < rail.length; index += 1) {
      const top = r.top + index * r.pitch;
      const active = index === chapter;
      const box = { id: `rail.${index}`, kind: 'rail', role: 'control', x: r.x - 8, y: top, w: r.w + 8, h: r.h, chapter: index, label: rail[index] };
      out.boxes.push(box);
      chrome.rail.push(box);
      if (active) quad(r.x - 8, top + 14, 2, 16, TOKENS.paper, 1);
      const number = String(index + 1).padStart(2, '0');
      text({ atlas: 'atlas-text', value: number, size: LABEL, x: r.x, baseline: top + 27, color: active ? TOKENS.paper : TOKENS.muted, alpha: active ? 1 : 0.72, id: `rail.${index}.number`, role: 'label', layer: 'chrome' });
      text({ atlas: 'atlas-text', value: rail[index], size: LABEL, x: r.x + 32, baseline: top + 27, color: active ? TOKENS.paper : TOKENS.muted, alpha: active ? 1 : 0.72, id: `rail.${index}.name`, role: 'label', layer: 'chrome' });
    }
    rule(frame.strip.left, frame.strip.rule, frame.strip.right - frame.strip.left, TOKENS.rule, 1, 'chrome');
    text({ atlas: 'atlas-text', value: data.chrome.status, size: LABEL, x: frame.strip.left, baseline: frame.strip.baseline, color: TOKENS.muted, alpha: 0.85, id: 'chrome.status', role: 'status', layer: 'chrome' });
    textRight({ atlas: 'atlas-text', value: position, size: LABEL, right: frame.strip.right, width: 64, baseline: frame.strip.baseline, color: TOKENS.paper, id: 'chrome.position', role: 'status', layer: 'chrome' });
  } else {
    const s = frame.strip;
    rule(s.left, s.rule, s.right - s.left, TOKENS.rule, 1, 'chrome');
    text({ atlas: 'atlas-text', value: rail[chapter], size: LABEL_PHONE, x: s.left, baseline: s.baseline, color: TOKENS.paper, id: 'chrome.chapter', role: 'status', layer: 'chrome' });
    textRight({ atlas: 'atlas-text', value: position, size: LABEL_PHONE, right: s.right, width: 60, baseline: s.baseline, color: TOKENS.paper, id: 'chrome.position', role: 'status', layer: 'chrome' });
    // Five segment targets, 60 x 44, their 2 px bars showing current, visited and unvisited. The
    // bars sit above the bottom 1% band so the strip never puts ink on the frame edge.
    const gap = 2;
    const w = (s.right - s.left - gap * 4) / 5;
    for (let index = 0; index < rail.length; index += 1) {
      const x = s.left + index * (w + gap);
      const box = { id: `segment.${index}`, kind: 'segment', role: 'control', x, y: s.row, w, h: 44, chapter: index, label: rail[index] };
      out.boxes.push(box);
      chrome.rail.push(box);
      quad(x, s.bar, w - 6, 2, index === chapter ? TOKENS.paper : index < chapter ? TOKENS.muted : TOKENS.rule, index === chapter ? 1 : 0.8, 'chrome');
    }
  }
  return chrome;
}

/** The measured counter of a glyph, or null while the record has no value. */
function counterPx(counters, atlas, char, size) {
  const glyph = counters?.masters?.[atlas]?.glyphs?.[char] ?? counters?.glyphs?.[char];
  const em = counters?.masters?.[atlas]?.emSize ?? counters?.emSize ?? 0;
  if (!glyph || typeof glyph.cx !== 'number' || !(em > 0)) return null;
  const texels = glyph.counterTexels ?? glyph.counter;
  if (typeof texels !== 'number') return null;
  return Number(((texels * size) / em).toFixed(2));
}

function counterCentre(counters, atlas, char) {
  const glyph = counters?.masters?.[atlas]?.glyphs?.[char] ?? counters?.glyphs?.[char];
  if (!glyph || typeof glyph.cx !== 'number') return null;
  return { cx: glyph.cx, cy: glyph.cy };
}

/**
 * Chapter 1, the sheet. The wordmark is fitted by trimming the sidebearings until the ink lands on
 * the content edges; the size the fit produces is printed, not assumed.
 */
function composeCover({ data, phone, content, frame, counters, text, textRight, labelBox, rule, quad, disc, measure, out }) {
  const cover = data.cover;
  const x = content.x;
  labelBox({ x, baseline: phone ? 82 : 96, value: cover.kicker, id: 'cover.kicker' });

  // Fit the wordmark: trim the leading and trailing sidebearings until the ink reaches the box,
  // then print the cap height the fit produced. The probe is the same layout path, so the number
  // on the page is the number the renderer draws.
  const word = cover.title;
  const pad = 2; // the bake pads each glyph box by 2 atlas pixels; the ink is inside it
  const em = 96;
  const lines = phone ? ['Counter', 'form'] : [word];
  const baselines = phone ? [268, 362] : [380];
  const target = phone ? content.w : 1000;
  let mark = null;
  let fitSize = 0;
  // One size for the whole wordmark: a two-line wordmark set at two sizes is two headlines.
  const fits = lines.map((line) => {
    const probe = measure('atlas', line, { size: em });
    const first = probe.glyphs[0];
    const last = probe.glyphs[probe.glyphs.length - 1];
    return { first, ink: (last.x + last.w - pad) - (first.x + pad) };
  });
  fitSize = Math.min(...fits.map((fit) => (target / fit.ink) * em));
  for (let index = 0; index < lines.length; index += 1) {
    const { first } = fits[index];
    const size = fitSize;
    const shift = x - (first.x + pad) * (size / em);
    const fitted = text({
      atlas: 'atlas', value: lines[index], size, x: shift, baseline: baselines[index],
      color: TOKENS.paper, id: `cover.wordmark.${index}`, role: 'wordmark',
    });
    if (index === 0) {
      const o = fitted.layout.glyphs.find((glyph) => glyph.char === 'o');
      if (o) {
        const centre = counterCentre(counters, 'display', 'o') ?? { cx: 0.5, cy: 0.5 };
        mark = {
          x: shift + o.x + o.w * centre.cx,
          y: baselines[index] - o.h * (1 - centre.cy),
          size,
        };
      }
    }
  }
  const capProbe = measure('atlas', 'H', { size: em });
  const capHeight = ((capProbe.glyphs[0]?.h ?? 0) - 2 * pad) * (fitSize / em);

  const ruleY = phone ? 386 : 380;
  rule(phone ? x : x, ruleY, phone ? content.w : frame.content.w);
  if (mark) {
    disc(mark.x, mark.y, phone ? 4 : 5, TOKENS.signal, 1);
    // On the phone the second wordmark line sits under the counter, so the leader ends above it
    // instead of crossing the letters on its way to the rule.
    const leaderBottom = phone ? Math.max(mark.y + 4, baselines[1] - capHeight - 14) : ruleY;
    quad(Math.round(mark.x), mark.y, 1, leaderBottom - mark.y, TOKENS.signal, 0.9);
  }
  const counter = counterPx(counters, 'display', 'o', Math.round(mark?.size ?? fitSize));
  const counterText = counter === null ? '{counter} px at {size} px' : `${counter} px at ${Math.round(mark?.size ?? fitSize)} px`;
  const markX = mark ? Math.max(x, Math.min(mark.x - 20, x + (phone ? content.w - 200 : 700))) : x;
  if (phone) {
    labelBox({ x: markX, baseline: 402, value: cover.mark.label, id: 'cover.mark.label' });
    text({ atlas: 'atlas-text', value: counterText, size: LABEL_PHONE, x: markX, baseline: 418, color: TOKENS.paper, id: 'cover.mark.value', role: 'status' });
  } else {
    labelBox({ x: markX, baseline: 398, value: cover.mark.label, id: 'cover.mark.label' });
    text({ atlas: 'atlas-text', value: counterText, size: LABEL, x: markX, baseline: 416, color: TOKENS.paper, id: 'cover.mark.value', role: 'status' });
    textRight({ atlas: 'atlas-text', value: cover.fit.label.replace('{cap}', String(Math.round(capHeight))).replace('{width}', String(target)), size: LABEL, right: frame.content.x + frame.content.w, width: 220, baseline: 398, color: TOKENS.muted, id: 'cover.fit.label', role: 'label' });
  }

  // The sheet's own word count, emitted from the content file.
  const words = countWords(data);
  const provenance = cover.provenance.map((line) => line.replace('{words}', String(words)));
  let deckTop = phone ? 436 : 448;
  const deck = text({ atlas: 'atlas', value: cover.deck, size: phone ? 16 : 18, x, baseline: deckTop + (phone ? 16 : 18) * 0.78, width: phone ? content.w : 516, lineHeight: phone ? 24 : 28, color: TOKENS.paper, id: 'cover.deck', role: 'body' });
  const afterDeck = deck.y + deck.h;
  if (phone) {
    const step = 16;
    provenance.forEach((line, index) => {
      text({ atlas: 'atlas-text', value: line, size: LABEL_PHONE, x, baseline: afterDeck + 26 + index * step, color: TOKENS.muted, id: `cover.provenance.${index}`, role: 'label' });
    });
    const glyphTop = afterDeck + 26 + provenance.length * step + 16;
    labelBox({ x, baseline: glyphTop, value: cover.glyphset.phoneLabel, id: 'cover.glyphset.phoneLabel' });
    const chars = data.numbers.glyphChars ?? '';
    const cut = String(chars).slice(0, 60);
    text({ atlas: 'atlas-text', value: cut, size: LABEL_PHONE, x, baseline: glyphTop + 16, color: TOKENS.paper, id: 'cover.glyphset.chars', role: 'body' });
  } else {
    provenance.forEach((line, index) => {
      text({ atlas: 'atlas-text', value: line, size: LABEL, x, baseline: 584 + index * 20, color: TOKENS.muted, id: `cover.provenance.${index}`, role: 'label' });
    });
    labelBox({ x, baseline: 676, value: cover.glyphset.label, id: 'cover.glyphset.label' });
    const value = cover.glyphset.value
      .replace('{glyphs}', String(data.numbers.glyphs))
      .replace('{hebrewGlyphs}', String(data.numbers.hebrewGlyphs));
    text({ atlas: 'atlas-text', value: value, size: LABEL, x, baseline: 694, color: TOKENS.paper, id: 'cover.glyphset.value', role: 'body' });
    text({ atlas: 'atlas-text', value: String(data.numbers.glyphChars ?? ''), size: LABEL, x, baseline: 716, width: frame.content.w, lineHeight: 16, color: TOKENS.paper, alpha: 0.9, id: 'cover.glyphset.chars', role: 'body' });
  }
}

function countWords(data) {
  const strings = [
    data.title, data.meta,
    data.cover.kicker, data.cover.deck, ...(data.cover.provenance ?? []),
    ...(data.chapters ?? []).flatMap((chapter) => [chapter.headline, chapter.deck, ...(chapter.body ?? []), chapter.sentence, chapter.footnote, chapter.pairCaption, chapter.beat]),
    data.hebrew?.translation,
  ].filter((value) => typeof value === 'string');
  return strings.join(' ').split(/\s+/).filter(Boolean).length;
}

/** Chapter 2, size: one sentence at five sizes, then the same line at 11 px from both masters. */
function composeSize({ data, phone, content, frame, state, counters, text, textRight, labelBox, rule, quad, out }) {
  const chapter = data.chapters[1];
  const x = content.x;
  labelBox({ x, baseline: phone ? 82 : 96, value: chapter.kicker, id: 'size.kicker' });
  text({ atlas: 'atlas', value: chapter.headline, size: phone ? 26 : 34, x, baseline: phone ? 112 : 136, width: content.w, lineHeight: phone ? 32 : 40, color: TOKENS.paper, id: 'size.headline', role: 'headline' });
  const deck = text({ atlas: 'atlas', value: chapter.deck, size: phone ? 16 : 18, x, baseline: phone ? 176 : 208, width: phone ? content.w : 620, lineHeight: phone ? 24 : 28, color: TOKENS.paper, id: 'size.deck', role: 'body' });

  const phoneSizes = [26, 20, 17, 14, 11];
  const sizes = phone ? phoneSizes : [48, 32, 22, 15, 11];
  const ladder = data.specimen.filter((line) => line.id.startsWith('size-'));
  let top = phone ? Math.max(248, deck.y + deck.h + 14) : 268;
  const leftWidth = phone ? content.w : 690;
  for (let index = 0; index < sizes.length; index += 1) {
    const line = ladder[index] ?? ladder[0];
    const size = sizes[index];
    const source = phone && line.phone ? line.phone : line;
    const master = source.master;
    const atlas = master === 'display' ? 'atlas' : 'atlas-text';
    const value = counterPx(counters, master, 'o', size);
    const label = source.label.replace(/\{c\d+\}/, value === null ? '{counter}' : value.toFixed(2));
    labelBox({ x, baseline: top, value: label, id: `size.label.${index}`, caps: false, specimen: { cut: source.cut, master: source.master, lineSize: source.size } });
    const block = text({
      atlas, value: chapter.sentence, size, x, baseline: top + 6 + size * 0.78,
      width: leftWidth, lineHeight: phone ? size * 1.05 : size * (size >= 32 ? 1.15 : 1.36),
      color: index === sizes.length - 1 ? TOKENS.signal : TOKENS.paper,
      id: `size.line.${index}`, role: 'body', specimen: { cut: source.cut, master: source.master, lineSize: source.size, stringId: 'size.sentence' },
    });
    top = block.y + block.h + (phone ? 10 : 18);
  }

  // The pair: the same 11 px line from the display master and from the text master.
  if (phone) {
    const pairTop = top + 4;
    labelBox({ x, baseline: pairTop, value: chapter.pairLabelA, id: 'size.pairLabelA' });
    text({ atlas: 'atlas', value: chapter.sentence, size: 11, x, baseline: pairTop + 16, width: content.w, lineHeight: 18, color: TOKENS.muted, id: 'size.pairLineA', role: 'body', specimen: { cut: 400, master: 'display', lineSize: 11 } });
    labelBox({ x, baseline: pairTop + 58, value: chapter.pairLabelB, id: 'size.pairLabelB' });
    text({ atlas: 'atlas-text', value: chapter.sentence, size: 11, x, baseline: pairTop + 74, width: content.w, lineHeight: 18, color: TOKENS.paper, id: 'size.pairLineB', role: 'body', specimen: { cut: 400, master: 'text', lineSize: 11 } });
  } else {
    const px = 1040;
    const pw = frame.content.x + frame.content.w - px;
    labelBox({ x: px, baseline: 268, value: chapter.pairTitle, id: 'size.pairTitle' });
    rule(px, 284, pw);
    labelBox({ x: px, baseline: 300, value: chapter.pairLabelA, id: 'size.pairLabelA' });
    text({ atlas: 'atlas', value: chapter.sentence, size: 11, x: px, baseline: 314, width: pw, lineHeight: 18, color: (state.pairMaster ?? 0) === 1 ? TOKENS.paper : TOKENS.muted, id: 'size.pairLineA', role: 'body', specimen: { cut: 400, master: 'display', lineSize: 11 } });
    labelBox({ x: px, baseline: 356, value: chapter.pairLabelB, id: 'size.pairLabelB' });
    const lineB = text({ atlas: 'atlas-text', value: chapter.sentence, size: 11, x: px, baseline: 370, width: pw, lineHeight: 18, color: (state.pairMaster ?? 0) === 1 ? TOKENS.muted : TOKENS.paper, id: 'size.pairLineB', role: 'body', specimen: { cut: 400, master: 'text', lineSize: 11 } });
    rule(px, 414, pw);
    const caption = text({ atlas: 'atlas-text', value: chapter.pairCaption, size: 11, x: px, baseline: 430, width: pw, lineHeight: 18, color: TOKENS.muted, id: 'size.pairCaption', role: 'body' });
    labelBox({ x: px, baseline: 540, value: chapter.control.label, id: 'size.control.label' });
    const states = chapter.control.states;
    states.forEach((name, index) => {
      const boxX = px + index * 72;
      const box = { id: `size.control.${index}`, kind: 'button', role: 'control', x: boxX, y: 554, w: 64, h: 44, state: index, label: name, chapter: 1 };
      out.boxes.push(box);
      text({ atlas: 'atlas-text', value: name, size: 11, x: boxX + 12, baseline: 581, color: index === (state.pairMaster ?? 0) ? TOKENS.paper : TOKENS.muted, id: `size.control.${index}.label`, role: 'label' });
      if (index === (state.pairMaster ?? 0)) quad(boxX + 10, 586, 4, 4, TOKENS.paper, 1);
    });
    text({ atlas: 'atlas-text', value: chapter.control.hint, size: 11, x: px, baseline: 618, width: pw, color: TOKENS.muted, id: 'size.control.hint', role: 'label' });
    text({ atlas: 'atlas-text', value: chapter.footnote, size: 11, x: px, baseline: 660, width: pw, lineHeight: 16, color: TOKENS.muted, id: 'size.footnote', role: 'body' });
    void caption; void lineB;
  }
}

/** Chapter 3, weight: one word in five real cuts, each counter bracketed and measured. */
function composeWeight({ data, phone, content, frame, state, counters, text, textRight, labelBox, rule, quad, out }) {
  const chapter = data.chapters[2];
  const x = content.x;
  labelBox({ x, baseline: phone ? 82 : 96, value: chapter.kicker, id: 'weight.kicker' });
  text({ atlas: 'atlas', value: chapter.headline, size: phone ? 26 : 34, x, baseline: phone ? 112 : 136, width: content.w, lineHeight: phone ? 32 : 40, color: TOKENS.paper, id: 'weight.headline', role: 'headline' });
  const deck = text({ atlas: 'atlas', value: chapter.deck, size: phone ? 16 : 18, x, baseline: phone ? 176 : 208, width: phone ? content.w : 620, lineHeight: phone ? 24 : 28, color: TOKENS.paper, id: 'weight.deck', role: 'body' });
  text({ atlas: 'atlas-text', value: chapter.extremes, size: phone ? LABEL_PHONE : LABEL, x, baseline: phone ? 232 : 262, width: phone ? content.w : 620, color: TOKENS.muted, id: 'weight.extremes', role: 'label' });

  const rows = data.specimen.filter((line) => line.id.startsWith('weight-'));
  const size = phone ? 44 : 76;
  const pitch = phone ? 84 : 96;
  const first = phone ? 300 : 340;
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    const cut = Number(row.cut);
    const atlas = `atlas-cut-${cut}`;
    const baseline = first + index * pitch;
    const inkColour = cut === 800 ? TOKENS.signal : TOKENS.paper;
    const block = text({
      atlas, value: chapter.word, size, x, baseline, color: inkColour,
      id: `weight.row.${cut}`, role: 'body', specimen: { cut: row.cut, master: row.master, lineSize: row.size },
    });
    const a = block.layout ? block.layout.glyphs.find((glyph) => glyph.char === 'a') : null;
    const measured = counters?.ladder?.byCut?.[String(cut)];
    const value = measured ? (phone ? measured.px44 : measured.px76) : null;
    const label = row.label.replace(/\{w\d+\}/, value === null ? '{counter}' : value.toFixed(2));
    if (phone) {
      textRight({ atlas: 'atlas-text', value: `${cut} / ${size} px`, size: LABEL_PHONE, right: content.x + content.w, width: 120, baseline: baseline - 14, color: TOKENS.muted, id: `weight.label.${cut}.a`, role: 'label' });
      textRight({ atlas: 'atlas-text', value: value === null ? '{counter} px' : `${value.toFixed(2)} px counter`, size: LABEL_PHONE, right: content.x + content.w, width: 120, baseline, color: cut === 800 ? TOKENS.signal : TOKENS.muted, id: `weight.label.${cut}.b`, role: 'label' });
    } else {
      text({ atlas: 'atlas-text', value: label, size: LABEL, x: 900, baseline, width: 400, color: cut === 800 ? TOKENS.signal : TOKENS.muted, id: `weight.label.${cut}`, role: 'label', specimen: { cut: row.cut, master: row.master, lineSize: row.size } });
    }
    if (a) {
      // The bracket spans the counter's width at the midline and sits under the row, with a 4 px
      // overshoot each end and a 6 px tick down (4 px on the phone).
      const centre = measured
        ? { cx: measured.cx, cy: measured.cy }
        : (counterCentre(counters, 'display', 'a') ?? { cx: 0.5, cy: 0.5 });
      const width = value === null ? a.w * 0.35 : value;
      const bx = x + a.x + a.w * centre.cx - width / 2;
      const bracketY = baseline + (phone ? 8 : 12);
      const ink = cut === 800 ? TOKENS.signal : TOKENS.muted;
      rule(bx - 4, bracketY, width + 8, ink, cut === 800 ? 1 : 0.9);
      quad(bx - 4, bracketY, 1, phone ? 4 : 6, ink, 1);
      quad(bx + width + 3, bracketY, 1, phone ? 4 : 6, ink, 1);
    }
  }
  if (phone) {
    text({ atlas: 'atlas-text', value: chapter.footnote, size: LABEL_PHONE, x, baseline: 672, width: content.w, lineHeight: 14, color: TOKENS.muted, id: 'weight.footnote', role: 'body' });
    // The phone carries the brackets and their values in the row labels; the loan has no separate label here.
  } else {
    labelBox({ x: 900, baseline: 744, value: chapter.bracketLabel, id: 'weight.bracketLabel' });
    rule(x, 754, frame.content.w);
    text({ atlas: 'atlas-text', value: chapter.footnote, size: LABEL, x, baseline: 770, width: 560, lineHeight: 16, color: TOKENS.muted, id: 'weight.footnote', role: 'body' });
    text({ atlas: 'atlas-text', value: chapter.beat, size: LABEL, x: 900, baseline: 770, width: 476, lineHeight: 16, color: TOKENS.muted, id: 'weight.beat', role: 'body' });
  }
}

/** Chapter 4, measure: a column the reader widens, and a margin that counts the line. */
function composeMeasure({ data, phone, content, frame, state, text, textRight, labelBox, rule, quad, out }) {
  const chapter = data.chapters[3];
  const x = content.x;
  const bodySize = phone ? 14 : 17;
  const leading = phone ? 21 : 28;
  const states = chapter.control.states;
  const which = Math.max(0, Math.min(states.length - 1, Number(state.measure ?? 1)));
  const widths = phone ? [300, 325, 350] : [425, 510, 612];
  const column = widths[which];
  labelBox({ x, baseline: phone ? 82 : 96, value: chapter.kicker, id: 'measure.kicker' });
  text({ atlas: 'atlas', value: chapter.headline, size: phone ? 26 : 34, x, baseline: phone ? 112 : 136, width: content.w, lineHeight: phone ? 32 : 40, color: TOKENS.paper, id: 'measure.headline', role: 'headline' });
  const deck = text({ atlas: 'atlas', value: chapter.deck, size: phone ? 16 : 18, x, baseline: phone ? 176 : 208, width: phone ? content.w : 620, lineHeight: phone ? 24 : 28, color: TOKENS.paper, id: 'measure.deck', role: 'body' });

  const top = phone ? Math.max(316, deck.y + deck.h + 74) : 272;
  let baseline = top + bodySize * 0.78;
  let last = null;
  chapter.body.forEach((paragraph, index) => {
    const block = text({ atlas: 'atlas-text', value: paragraph, size: bodySize, x, baseline, width: column, lineHeight: leading, color: TOKENS.paper, id: `measure.body.${index}`, role: 'body' });
    last = block;
    baseline = block.y + block.h + (phone ? 14 : 24) + bodySize * 0.78;
  });

  // The count comes from the layout, never from the copy.
  const chars = countCharacters(chapter.body);
  const pxWidth = Math.round(column);
  const notes = chapter.margin;
  if (phone) {
    // The instrument sits above the column on the phone: 44 px targets and a 350 px column cannot
    // share the bottom of a 844 px screen with three paragraphs and two metric lines.
    const controlY = 252;
    labelBox({ x, baseline: controlY - 12, value: chapter.control.label, id: 'measure.control.label' });
    states.forEach((name, index) => {
      const boxX = x + index * 72;
      const box = { id: `measure.control.${index}`, kind: 'button', role: 'control', x: boxX, y: controlY, w: 64, h: 44, state: index, label: name, chapter: 3 };
      out.boxes.push(box);
      text({ atlas: 'atlas-text', value: name, size: LABEL_PHONE, x: boxX + 4, baseline: controlY + 27, color: index === which ? TOKENS.paper : TOKENS.muted, id: `measure.control.${index}.label`, role: 'label' });
      if (index === which) quad(boxX + 6, controlY + 32, 4, 4, TOKENS.paper, 1);
    });
    const metricsY = Math.min(content.y + content.h - 34, (last?.y ?? top) + (last?.h ?? 0) + 24);
    const count = chapter.margin[0].value
      .replace('{chars}', String(chars))
      .replace('{px}', String(pxWidth))
      .replace('{leading}', String(leading))
      .replace('{ratio}', (leading / bodySize).toFixed(1))
      .replace('{size}', String(bodySize));
    const cut = chapter.margin[2].value.replace('{size}', String(bodySize));
    text({ atlas: 'atlas-text', value: count, size: LABEL_PHONE, x, baseline: metricsY, width: content.w, lineHeight: 14, color: TOKENS.muted, id: 'measure.metrics', role: 'label' });
    text({ atlas: 'atlas-text', value: cut, size: LABEL_PHONE, x, baseline: metricsY + 16, width: content.w, lineHeight: 14, color: TOKENS.muted, id: 'measure.metrics.cut', role: 'label' });
  } else {
    const px = 1040;
    const pw = frame.content.x + frame.content.w - px;
    const noteX = [272, 360, 448];
    notes.forEach((note, index) => {
      rule(px, noteX[index], pw);
      labelBox({ x: px, baseline: noteX[index] + 24, value: note.label, id: `measure.margin.${index}.label` });
      const value = note.value
        .replace('{chars}', String(chars))
        .replace('{px}', String(pxWidth))
        .replace('{leading}', String(leading))
        .replace('{ratio}', (leading / bodySize).toFixed(1))
        .replace('{size}', String(bodySize));
      text({ atlas: 'atlas-text', value, size: 15, x: px, baseline: noteX[index] + 44, width: pw, lineHeight: 22, color: TOKENS.paper, id: `measure.margin.${index}.value`, role: 'body' });
    });
    labelBox({ x: px, baseline: 536, value: chapter.control.label, id: 'measure.control.label' });
    states.forEach((name, index) => {
      const boxX = px + index * 96;
      const box = { id: `measure.control.${index}`, kind: 'button', role: 'control', x: boxX, y: 552, w: 88, h: 44, state: index, label: name, chapter: 3 };
      out.boxes.push(box);
      text({ atlas: 'atlas-text', value: name, size: LABEL, x: boxX + 8, baseline: 579, width: 72, color: index === which ? TOKENS.paper : TOKENS.muted, id: `measure.control.${index}.label`, role: 'label' });
      if (index === which) quad(boxX + 8, 583, 4, 4, TOKENS.paper, 1);
    });
    text({ atlas: 'atlas-text', value: chapter.control.hint, size: LABEL, x: px, baseline: 616, width: pw, color: TOKENS.muted, id: 'measure.control.hint', role: 'label' });
    rule(x, 762, frame.content.w);
    text({ atlas: 'atlas-text', value: chapter.footnote, size: LABEL, x, baseline: 778, width: 720, lineHeight: 16, color: TOKENS.muted, id: 'measure.footnote', role: 'body' });
  }
  out.column = { x, top, width: column, height: last ? last.h : 0, size: bodySize, leading, chars, pxWidth };
}

function countCharacters(paragraphs) {
  return paragraphs.reduce((sum, paragraph) => sum + paragraph.replace(/\s+/g, ' ').trim().length, 0);
}

/** Chapter 5, direction: the same claim in Hebrew, flush to the right margin. */
function composeDirection({ data, phone, content, frame, state, text, textRight, labelBox, rule, quad, out }) {
  const chapter = data.chapters[4];
  const x = content.x;
  const colophon = data.colophon;
  labelBox({ x, baseline: phone ? 78 : 96, value: chapter.kicker, id: 'direction.kicker' });
  text({ atlas: 'atlas', value: chapter.headline, size: phone ? 26 : 34, x, baseline: phone ? 112 : 136, width: content.w, lineHeight: phone ? 32 : 40, color: TOKENS.paper, id: 'direction.headline', role: 'headline' });
  const deck = text({ atlas: 'atlas', value: chapter.deck, size: phone ? 16 : 18, x, baseline: phone ? 176 : 208, width: phone ? content.w : 620, lineHeight: phone ? 24 : 28, color: TOKENS.paper, id: 'direction.deck', role: 'body' });

  if (phone) {
    // The Hebrew column sits on the right margin, ragged on the left, three authored breaks.
    const heSize = 24;
    data.hebrew.lines.forEach((line, index) => {
      text({ atlas: 'atlas-hebrew', value: line, size: heSize, x, baseline: 276 + index * 36, width: content.w, align: 'right', lineHeight: 36, color: TOKENS.paper, id: `direction.hebrew.${index}`, role: 'hebrew' });
    });
    labelBox({ x, baseline: 376, value: chapter.transliterationLabel, id: 'direction.transliteration.label' });
    text({ atlas: 'atlas-text', value: chapter.transliteration, size: LABEL_PHONE, x, baseline: 390, width: content.w, lineHeight: 14, color: TOKENS.paper, id: 'direction.transliteration', role: 'body' });
    labelBox({ x, baseline: 438, value: chapter.translationLabel, id: 'direction.translation.label' });
    text({ atlas: 'atlas-text', value: chapter.translation, size: 16, x, baseline: 458, width: content.w, lineHeight: 26, color: TOKENS.paper, id: 'direction.translation', role: 'body' });
    const counts = hebrewCounts(data);
    text({ atlas: 'atlas-text', value: chapter.measure.value.replace('{heChars}', String(counts.he)).replace('{latChars}', String(counts.lat)), size: LABEL_PHONE, x, baseline: 528, width: content.w, color: TOKENS.paper, id: 'direction.measure', role: 'status' });
    rule(x, 548, content.w);
    labelBox({ x, baseline: 568, value: colophon.rows[1], id: 'colophon.1' });
    labelBox({ x, baseline: 586, value: colophon.rows[2], id: 'colophon.2' });
    const back = { id: 'direction.back', kind: 'button', role: 'control', x, y: 660, w: 200, h: 44, label: chapter.back, chapter: 4 };
    out.boxes.push(back);
    text({ atlas: 'atlas-text', value: chapter.back, size: LABEL_PHONE, x: x + 12, baseline: 687, color: TOKENS.paper, id: 'direction.back.label', role: 'label', caps: true, tracking: trackingFor(LABEL_PHONE) });
  } else {
    const leftWidth = 516;
    let baseline = 280;
    chapter.body?.forEach((paragraph, index) => {
      const block = text({ atlas: 'atlas-text', value: paragraph, size: 17, x, baseline, width: leftWidth, lineHeight: 28, color: TOKENS.paper, id: `direction.body.${index}`, role: 'body' });
      baseline = block.y + block.h + 24 + 17 * 0.78;
    });
    const counts = hebrewCounts(data);
    const measureTop = Math.max(524, baseline + 6);
    labelBox({ x, baseline: measureTop, value: chapter.measure.label, id: 'direction.measure.label' });
    text({ atlas: 'atlas-text', value: chapter.measure.value.replace('{heChars}', String(counts.he)).replace('{latChars}', String(counts.lat)), size: 15, x, baseline: measureTop + 18, width: leftWidth, lineHeight: 22, color: TOKENS.paper, id: 'direction.measure', role: 'status' });
    const rows = [...colophon.rows, colophon.licences, colophon.invented];
    let rowTop = measureTop + 44;
    rows.forEach((line, index) => {
      const block = text({ atlas: 'atlas-text', value: line, size: LABEL, x, baseline: rowTop, width: leftWidth, lineHeight: 16, color: index >= 4 ? TOKENS.paper : TOKENS.muted, id: `colophon.${index}`, role: 'body' });
      rowTop = block.y + block.h + 10;
    });
    const back = { id: 'direction.back', kind: 'button', role: 'control', x, y: 700, w: 240, h: 44, label: chapter.back, chapter: 4 };
    out.boxes.push(back);
    text({ atlas: 'atlas-text', value: chapter.back, size: LABEL, x: x + 14, baseline: 728, color: TOKENS.paper, id: 'direction.back.label', role: 'label', caps: true, tracking: trackingFor(LABEL) });

    // The axis, its tick, and the Hebrew column on the other side of it.
    const axisX = 900;
    quad(axisX, 272, 1, 472, TOKENS.rule, 1);
    quad(axisX - 1, 272, 24, 2, TOKENS.signal, 1);
    const heSize = 40;
    data.hebrew.lines.forEach((line, index) => {
      textRight({ atlas: 'atlas-hebrew', value: line, size: heSize, right: frame.content.x + frame.content.w, width: 448, baseline: 312 + index * 56, align: 'right', lineHeight: 56, color: TOKENS.paper, id: `direction.hebrew.${index}`, role: 'hebrew' });
    });
    labelBox({ x: 940, baseline: 486, value: chapter.transliterationLabel, id: 'direction.transliteration.label' });
    text({ atlas: 'atlas-text', value: chapter.transliteration, size: LABEL, x: 940, baseline: 500, width: 436, lineHeight: 16, color: TOKENS.paper, id: 'direction.transliteration', role: 'body' });
    labelBox({ x: 940, baseline: 560, value: chapter.translationLabel, id: 'direction.translation.label' });
    text({ atlas: 'atlas-text', value: chapter.translation, size: 17, x: 940, baseline: 580, width: 436, lineHeight: 28, color: TOKENS.paper, id: 'direction.translation', role: 'body' });
  }
}

/** The two counts the chapter compares: Hebrew characters and Latin characters, same column. */
function hebrewCounts(data) {
  const he = data.hebrew.lines.join(' ').replace(/\s+/g, '').length;
  const translation = data.hebrew.translation
    ?? data.chapters?.find((chapter) => chapter.translation)?.translation
    ?? '';
  const latin = String(translation).replace(/\s+/g, '').length;
  return { he, lat: latin };
}

/** A control's hit box for a pointer or a tab stop. */
export function boxAt(composed, x, y) {
  for (const box of composed.boxes) {
    if (x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h) return box;
  }
  return null;
}

/** V1: pairwise intersection of every text block box in a chapter. */
export function intersections(composed) {
  const hits = [];
  const boxes = composed.blocks.filter((block) => block.role !== 'probe');
  for (let a = 0; a < boxes.length; a += 1) {
    for (let b = a + 1; b < boxes.length; b += 1) {
      const one = boxes[a];
      const two = boxes[b];
      const overlapX = Math.min(one.x + one.w, two.x + two.w) - Math.max(one.x, two.x);
      const overlapY = Math.min(one.y + one.h, two.y + two.h) - Math.max(one.y, two.y);
      if (overlapX > 0.5 && overlapY > 0.5) hits.push([one.id, two.id, Number(overlapX.toFixed(1)), Number(overlapY.toFixed(1))]);
    }
  }
  return hits;
}
