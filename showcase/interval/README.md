# Interval

A station log for four frequencies that stopped transmitting. Five routes, one document, real
DOM text, and one still figure per station drawn by WebGL2 between the plates.

## Open it

```
node tools/serve-interval.mjs 8090
```

Then `http://127.0.0.1:8090/interval/` for the log, and `/interval/one`, `/two`, `/three`,
`/four` for the stations. The server answers any `/interval/*` path that has no file of its own
with `showcase/interval/index.html`; that rule is required, because a station is a real path and a
deep link opens it cold.

A static host needs the same rule. For nginx:

```
location /interval/ {
  try_files $uri /showcase/interval/index.html;
}
```

For Netlify, `showcase/interval/_redirects` would carry `/* /index.html 200` when the site is
published at its own origin. A host that 404s the deep link breaks the station routes and nothing
in the page can prevent it.

## What it is made of

- `content/readings.json` - every string, every station input. No other file holds copy.
- `model.mjs` - the two-path arithmetic; every printed reading is computed from the inputs.
- `main.js` - the five routes, the tune, focus handoff, the failure card, the sound control.
- `field.js`, `field.glsl.js` - one WebGL2 surface, four figures, the 1600 ms moment.
- `audio.js`, `sound-plan.js` - one AudioContext on a press, four procedural beds, no files.
- `assets/` - two subset woff2 faces (SIL OFL 1.1), their licences, and `manifest.json`.
- `styles.css` - the frame, the plates, the strip, the phone document.

## Checks

```
node showcase/interval/tools/check-content.mjs     # C1 to C4 over the copy and the numerals
node tools/build-interval.mjs --check              # document + bundle + fonts under 250 000 B brotli
node tools/check-interval-fonts.mjs                # both faces load in Chrome
node tools/check-interval-field.mjs                # moment, still, zero idle frames, reduced motion
node tools/check-interval-audio.mjs                # gesture gate, one context, mute path
node tools/check-interval-failure.mjs              # card, retry budget, restore, unknown path, backdrop
node tools/measure-interval.mjs --write            # the pinned record, including ten minutes of heap
node tools/review-interval.mjs --write             # screenshots and the fifteen-item review
node tools/verify-site.mjs --check interval        # the parity bar for this site
```

Screenshots and other evidence land under `.rundown/evidence/interval/`, which git ignores.

## Licences

Archivo and Roboto Mono, both SIL Open Font License 1.1, subset to the copy's characters and
renamed `Archivo Interval` and `RobotoMono Interval`. The full licence text sits beside each file;
`assets/manifest.json` carries a row per asset with its hash, bytes, source and modification
record. There is no recorded audio, image or icon.
