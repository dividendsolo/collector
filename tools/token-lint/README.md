# token-lint

The checker for the design-rules color and font rule: no raw color (`#21201c`, `rgb(...)`, a named color) and no
raw font family in app code, only the `@theme` tokens of the repo's token file. It also flags a raw `<button>`, `<input>`,
`<select>`, `<textarea>`, `<dialog>`, `<label>` or `<table>` in a `.tsx` file when the repo ships its own
component for that element (agent-stack#617). It also flags a Tailwind arbitrary value that bypasses the scale
(`p-[13px]`, `text-[13px]`, `gap-[7px]`, `w-[341px]`, `leading-[1.55]`, `z-[60]`, `font-[600]`), except one that references a token (`w-[var(--rail)]`) or
sits behind the `data-raw-value` escape hatch (agent-stack#616). It came from situation's
`tools/token-lint` (agent-stack#614). Its source is `tools/token-lint/` in agent-stack, and every Next.js repo
carries a copy there, run by `bin/token-lint` in its lint script and in its ci.yml (agent-stack#615). A repo never
edits its copy: a fix lands in agent-stack, then `install.py sync` copies it out again.

## Config

A repo that is not shaped like situation puts a `config.json` beside the checker:

    { "scope": ["app", "components"], "tokens": "app/globals.css", "rule": "design-rules \"Color tokens\"" }

- `scope`: the folder, or the list of folders, whose `.css` and `.tsx` files are checked.
- `tokens`: the file that holds the `@theme` tokens. Raw values are allowed there.
- `rule`: the rule the error message names.
- `components`: the folder, or the list of folders, that holds the repo's own components. A file named after an
  element (`button.tsx`, `input.tsx`, `select.tsx`, `textarea.tsx`, `dialog.tsx`, `label.tsx`, `table.tsx`)
  makes that raw element an error everywhere in scope except in that file. Default: none, so nothing is flagged.

A raw element that is deliberate carries `data-raw-element` (`<button data-raw-element type="button">`): the
check passes that one element and no other. It is an attribute because no repo allows comments.

A deliberate Tailwind one-off carries `data-raw-value` on the element
(`<div data-raw-value className="w-[341px]" />`): the check passes the arbitrary values in that element's own
attributes and no other element's. The value is read from each class token's utility, so a variant such as
`data-[state=open]:` or `aria-[haspopup]:` is not read as a value, and a raw color inside the brackets
(`bg-[#21201c]`) stays the color rule's. `font-[Inter]` is a font family and `font-[600]` a value; `content-[...]`
is generated content, not a scale value, and passes. It is an attribute because no repo allows comments.

A missing key, or a missing file, keeps situation's value: `web/src`, `web/src/app/globals.css`,
`web/AGENTS.md "Skin"`, no components. An unknown key is an error. The checker reads `config.json` from its own folder, never
from `--root`: a pull request checked with the base branch's checker cannot change its own scope.

`config.json` is the repo's own file: `install` writes it from the repo's layout when it is missing, and the
drift check does not compare it.

## Commands

In a repo that holds a copy:

- `bin/token-lint [base]`: check the lines the current branch adds since `base` (default `origin/main`). A
  shallow CI checkout with no `origin/main` gets it fetched first, so the same command runs in the lint script
  and in CI. On `main` itself the diff is empty, so a repo adopts the rule without fixing its old raw values.
- `tools/token-lint/run.sh [base]`: the same; it finds the checker from its own path and the repo from `git`,
  so it runs from any folder.
- `bun tools/token-lint/check.ts --root <repo> --diff <base>`: the same, for a repo checked out elsewhere (CI).
- `bun tools/token-lint/check.ts --root <repo> --all <path>...`: every raw value in those paths.
From an agent-stack checkout:

- `uv run --with pyyaml python3 tools/token-lint/install.py install <repo dir> [--scope DIR]... [--tokens FILE]`:
  copy the checker in, write `bin/token-lint` and `config.json` (`app` and `components` beside
  `app/globals.css` unless given, and `components/ui` as `components` when the repo has it), add `bin/token-lint` to every `lint` script, add a step to the first job of
  `.github/workflows/ci.yml`, and leave `tools/token-lint` out of `biome.json` and `tsconfig.json` wherever they
  leave out `tools/no-comments`.
- `uv run --with pyyaml python3 tools/token-lint/install.py sync [owner/name...]`: the one-command update. For
  each repo (default: every repo in `repos.txt`), cloned at `~/code/<name>`, it runs `install` in a new
  worktree from `origin/main` on branch `token-lint-sync-<agent-stack commit>`, and when that changes a file it
  commits, pushes and opens a pull request. It never merges: each PR merges through `ci-merge.py`.
- `uv run --with pyyaml python3 tools/token-lint/install.py check <repo dir>...`: exit 1 when a copy differs.
- `uv run --with pyyaml python3 tools/token-lint/install.py check-remote`: the same for every repo in
  `repos.txt`, read from its main branch on GitHub.
- `uvx --with pyyaml --with requests pytest -q tools/token-lint`: its tests. The tests stay in agent-stack; a
  copy carries only what runs.
