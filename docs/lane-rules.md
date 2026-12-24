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

## Windows commands

The show runs in Windows PowerShell, where these ledger failures recur:

- Invoke the tool through the repo wrapper as `node rundown.mjs <verb>`; a bare `rundown` is not on `PATH`.
- Single-quote notes and messages that contain `$`, backticks or quotes; PowerShell expands them inside double quotes.
- Write multi-line commit messages and rundown notes to a UTF-8 no-BOM file and pass the file (`git commit -F <file>`); never build them inside a PowerShell double-quoted string.
- Never wrap a `Verify:` or node command in `cmd /c` from PowerShell; invoke node directly.
- Do not chain commands with `&&` in PowerShell 5.1; run one command per call or use `;` and read `$LASTEXITCODE`.
- Write text as UTF-8 without a byte-order mark with node `fs`, never `Set-Content -Encoding utf8`, which prepends a BOM.
- Keep each `Verify:` line one plain command that cmd.exe can run: no backticks and no prose.

## Commands

```
npm test
npm run build:demo
node tools/verify-demo.mjs --check --headless   # CI correctness only
node tools/measure-demo.mjs --check             # local GPU only; never a CI gate
node scripts/badges.mjs --check
```
