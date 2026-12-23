# Proscenium

Stage 5 Shape for the seven-lynx WebGL toolkit. Name chosen by the owner 2026-12-23: Proscenium.

The plan is `docs/plan.md`. The record is `node rundown.mjs brief`, and every verb reads
the show in `.rundown/`, which is local to this clone and never committed.

## Badges

![progress](docs/badges/progress.svg)

`docs/platforms.json` is the entry; `docs/badges/` is rendered from it and never edited by hand.

```
node scripts/badges.mjs          # write every image the entry asks for
node scripts/badges.mjs --check  # exit 1 when one is stale, missing or orphaned
```
