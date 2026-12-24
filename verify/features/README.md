# Features

One file per user-facing feature, each with its Proof script beside it. The
verify CLI reads them from here (`features` in `verify.yml`).

The first seven are the ones collector's cards touch the most (the last 30
closed cards): the shell every page sits in, the Dashboard, the Work page, the
Routines page, the Projects page, the Services page and the Inbox.

| Feature | File | What a person does |
| --- | --- | --- |
| `shell` | [shell.md](shell.md) | Moves around the rail, reads the top bar's crumb, and lands on the page the hash names (an unknown hash is the Dashboard). |
| `dashboard` | [dashboard.md](dashboard.md) | Opens `/` and reads the panels: Priority tasks, Crew, Current work, Waiting on you, Work, Jog and GitHub limits, AI usage, Service health. |
| `work` | [work.md](work.md) | Opens the Work page and reads every open card in one table: repo, card, title, status, priority, labels, opened. |
| `cron` | [cron.md](cron.md) | Opens the Routines page and reads every routine with its machine, schedule, last run and last result, filtered All / this machine / Problems. |
| `projects` | [projects.md](projects.md) | Opens the Projects page: the empty state with no repo chosen, the table's columns, and a repo sub-page's crumb. |
| `services` | [services.md](services.md) | Opens the Services page and reads the empty state when no service is configured. |
| `inbox` | [inbox.md](inbox.md) | Opens the Inbox and reads what is unhandled, with the Handled filter beside it. |

A run has no `config.json` and no key, so each of these proves its page draws
and its empty state is honest, never a row: a panel with data needs a machine,
a card or a provider (its own card). A new user-facing feature adds its own
`<id>.md` and `<id>.proof.mjs` here.
