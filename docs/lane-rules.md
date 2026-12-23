# Proscenium lane rules

The lane rules below come from the show's retro ledger; the rule class is the top recurring
mistake. They apply to every step in this repository.

## Branch first

Cut a feature branch for the segment before the first step (`feat/<segment>`). Never record a
step `done` on `main`; a segment's commits land only through its gated PR.

## One checkout per session

One writer per checkout. If a second session needs the tree, give it its own `git worktree`
and its own branch; never share a working directory between concurrent sessions.

## Verify before you record done

Run the step's `Verify:` command yourself and read its exit code before calling
`rundown done <id> --verify`. Stop on the first red Verify: do not record the step, do not
paper over the failure, and report it.

## Measured claims

Cite a number only after measuring it in this tree (a command output or a file read), name the
real file path, and list the directory instead of guessing a filename. Say "unknown" when a
value was not measured.

## Scope and landing

Touch only the step's `Owns:` files; keep to the plan's Non-goals. Land one commit per step
whose subject starts `<segment>/<step>: <title>`. Do not merge the segment PR yourself; the gate
readies it and the owner merges.

## Never commit the show

`.rundown/` is local to the clone. Never stage or commit it.

## Commands

```
npm test
npm run build:demo
node tools/verify-demo.mjs --check --headless   # CI correctness only
node tools/measure-demo.mjs --check             # local GPU only; never a CI gate
node scripts/badges.mjs --check
```
