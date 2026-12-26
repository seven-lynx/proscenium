# Interval: the five captures the review had not read

The 2026-12-26 review viewed Interval's log and station-1 captures and left five unread: desktop
stations 2, 3 and 4, and phone stations 2 and 4. This note reads them against the same fourteen
checks and records what is weak. Nothing in `showcase/interval/` was changed: the spectacle is a
Designer pass, and these are findings for that pass, not an edit list.

Captures: `.rundown/evidence/interval/review/desktop/{station-2,station-3,station-4}.png` and
`.rundown/evidence/interval/review/phone/{station-2,station-4}.png`, taken at 1440x900 and 390x844,
DPR 1.75, on `ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Ti (0x00002489) Direct3D11 vs_5_0 ps_5_0,
D3D11)`.

## What each capture shows

- **Desktop station-2.** The ionospheric curtain fills the centre column between the log card and
  the readings panel. The figure is readable as a field of vertical strands; the two cards hold
  their boxes. The readings panel's last row ends around y 420 and its border runs to about y 670,
  so the lower third of the panel is empty. The left card's note sits near its bottom edge with a
  long gap under the "Again" button.
- **Desktop station-3.** The 3600-row spectrogram is a single speckled diagonal about one pixel
  wide, running from the top edge near x 700 to the bottom near x 600. Around it the frame is
  black; the two cards are the only other objects. The station's subject - a carrier held for an
  hour and how far it moved - has no visible field, only a scratch.
- **Desktop station-4.** The noise field is a near-uniform dark texture; the cyan carrier line is
  one pixel wide at x 585 and does not visibly vary over the 57.6-second period the copy names.
  The fade is a sentence, not a shape, in this frame.
- **Phone station-2.** The plate is a 300 px band at the top with the curtain, then a gap, then the
  kicker, headline, body, fade chip and second paragraph. The fixed bottom strip (`Interval / 02
  of 04`, `SOUND off`) lies across the second paragraph: "Between 11:12 and 11:19 the fade came
  twice as often..." is cut by the strip's top edge. The page has no bottom inset for the strip.
- **Phone station-4.** The plate is a field of noise with a one-pixel cyan rule; at 390 px it reads
  as an empty or failed canvas until the rule is noticed. The bottom strip again covers the last
  paragraph ("Nobody has heard this one since the service closed...").

## What is weak, by check

1. **Check 5 (no screen mostly empty), station-3 and station-4 desktop.** The figure occupies a
   hairline or a flat texture in a 1200 x 750 frame, and the lower part of the centre column is
   black. Ink is carried by the two cards, not by the station's own subject. The row A ink share
   passes because the cards are text; the capture still reads empty where the figure should be.
2. **Check 3 (contrast), readings labels and notes on both viewports.** The muted mono labels are
   the dimmest marks in the frame (the 2026-12-26 record measured 2.37:1 to 3.06:1 on five to eight
   small lines per state). At 1200 px the labels are legible only by effort; on the phone the
   note under the card is harder still.
3. **Check 8 (the chrome does not move) versus overlap, phone.** The bottom strip holds its box,
   which is what the check asks, but its box is over the document: two station captures show body
   text under it. Holding a box is not the same as belonging to a margin.
4. **Check 10 (uniform backdrop), phone station-4.** The plate's uniform noise gives the type above
   it nothing to sit against - there is no text on the plate, so this is a composition cost rather
   than a contrast failure, but it is why the plate reads as a failed render.
5. **Check 6 (one weight), desktop stations 3 and 4.** The two cards are identical in weight and
   position across stations while the figure behind them drops from a lit curtain (station 2) to a
   scratch (3) to a texture (4); the sequence's weight is carried entirely by the cards, so three
   stations differ only in how little the field shows.
6. **Rhythm inside the log card.** On stations 3 and 4 the "Again" button sits well above the note,
   and the note sits above a large empty card floor; the same card in station 2 has its note almost
   at the bottom. The vertical rhythm is not shared between stations.
7. **The readings panel's height is not its content.** Three desktop captures show the panel border
   running about 250 px past the last row. A bordered column that ends in nothing reads as a row
   that failed to load.
8. **The figure has no scale cue.** Station-3's one-pixel trace and station-4's one-pixel carrier
   are the same mark at different meanings; a reader cannot tell a spectral line from a carrier
   from a rendering artefact without the caption.

## What this note does not claim

No pixel row was re-run for Interval in this pass; the numbers quoted from the 2026-12-26 record are
the record's, and the capture judgments above are visual. Nothing is changed, so no threshold moved
and no Interval row changed state.
