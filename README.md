# books

Books is double-entry accounting for one organization. It keeps a chart of
accounts and a general ledger, and every entry balances.

The UI follows the QuickBooks Online model: familiar screens for accounts,
transactions and reports. It is a feature package for the
[tinycld](https://tinycld.org/) ecosystem and works on web and native. The
design lives in the tinycld docs, not in this repo.

## Features

The screens live in `tinycld/books/screens/`. The in-app help topics in
[`help/`](help/) tell users how to use each one.

- **Home:** the dashboard, the Lists hub, and sidebar shortcuts that pin the
  screens, forms, reports and registers a user opens most
  ([dashboard](help/dashboard.md), [navigating-books](help/navigating-books.md),
  [sidebar-shortcuts](help/sidebar-shortcuts.md)).
- **Accounting:** the chart of accounts with account registers and a CSV
  import of accounts, journal entries, opening balances, transfers, and the
  history of a record
  ([chart-of-accounts](help/chart-of-accounts.md),
  [journal-entries](help/journal-entries.md),
  [opening-balances](help/opening-balances.md), [transfers](help/transfers.md),
  [audit-log](help/audit-log.md)).
- **Sales:** customers, estimates, invoices, sales receipts, received payments,
  credit memos (and their application to open invoices), refund receipts,
  write-offs and statements
  ([sales-lists](help/sales-lists.md), [customers](help/customers.md),
  [invoices](help/invoices.md), [apply-credit](help/apply-credit.md),
  [statements](help/statements.md)).
- **Purchases:** vendors, purchase orders, bills, bill payments and Pay bills,
  expenses, vendor credits and vendor refunds. Bills, expenses and vendor
  credits keep file attachments
  ([purchase-lists](help/purchase-lists.md), [vendors](help/vendors.md),
  [bills](help/bills.md), [pay-bills](help/pay-bills.md),
  [attachments](help/attachments.md)).
- **Documents:** invoices, sales receipts, estimates, credit memos, refund
  receipts, purchase orders and statements print as PDF files, and Books
  emails them to the customer or vendor with the PDF attached
  ([documents](help/documents.md)).
- **Products and inventory:** products and services, bin locations, and
  inventory adjustments ([products-services](help/products-services.md),
  [inventory](help/inventory.md), [bin-locations](help/bin-locations.md)).
- **Banking:** bank file import, review, match and categorize, bank deposits,
  and reconcile with the history of finished reconciliations
  ([banking](help/banking.md), [bank-deposits](help/bank-deposits.md),
  [reconcile](help/reconcile.md)).
- **Sales tax and reports:** sales tax agencies, rates and groups, and the reports
  ([sales-tax](help/sales-tax.md), [reports](help/reports.md),
  [1099-tracking](help/1099-tracking.md)).

### Setup and settings

- **Setup:** the manifest adds an Accounting step to the first-run wizard
  (`tinycld/books/setup/accounting.tsx`), which only a Books admin sees. The
  `setup` screen shows the same step on its own
  ([setup-wizard](help/setup-wizard.md)).
- **Settings:** seven sections: Company, Accounting, Sales, Purchases,
  Numbering, 1099s and Access. They show in Books' own settings screen
  (`screens/settings/`) and as panels in core Settings, group Books
  (`tinycld/books/settings/*.tsx`, [settings](help/settings.md)).

### Public pages

A customer opens an estimate or invoice from its link, with no sign-in, at
`/p/books/estimates/<token>` or `/p/books/invoices/<token>`
(`tinycld/books/public-screens/`). The link token is the credential. On a
Pending estimate that has not expired, the customer can accept (with their
name) or decline it. The answer is stored in `books_estimate_responses`, and
`server/estimate_responses.go` checks it ([estimates](help/estimates.md)).

### Integrations

- **Search:** Books records appear in core's federated search. The server source
  (`server/search.go`) shapes the rows; `tinycld/books/search-adapter.ts`
  opens a selected row.
- **Forms:** Books declares forms hosts (`tinycld/books/forms/hosts.ts`) and
  the components their forms render (`tinycld/books/forms/ui.ts`). An admin
  changes the forms in Settings → Forms.
- **Sidebar slots:** other packages can render into the Books sidebar at
  `sidebar.after-navigation`, `sidebar.after-new` and `sidebar.after-reports`.
- **Report panel:** a report row that opens `books/history/<collection>/<id>`
  shows the record's history in core's side panel
  (`tinycld/books/components/history/RecordHistoryPanel.tsx`).

### HTTP routes

All data goes through the PocketBase collections. The custom routes are:

| Route | Use | Access |
|---|---|---|
| `GET /api/books/public/estimates/{token}/pdf` | PDF of a public estimate | link token |
| `GET /api/books/public/invoices/{token}/pdf` | PDF of a public invoice | link token |
| `GET /api/books/pdf/{kind}` | PDF of a kind printed from no record (`sample`) | session, Books read |
| `GET /api/books/pdf/{kind}/{id}` | PDF of a document (invoice, sales receipt, estimate, credit memo, refund receipt, purchase order, statement) | session, Books read and the record's view rule |
| `POST /api/books/statements/preview` | preview customer statements | session, Books write |
| `POST /api/books/statements/send` | email customer statements | session, Books write |
| `POST /api/books/documents/send` | email documents | session, Books write |
| `POST /api/books/balances/rebuild` | rebuild the stored balances and list the drifts | session, Books admin |

None of these routes is in the OAuth registration, so an OAuth token cannot
call them.

### Command line

The `tinycld books` commands (`cli/`) are HTTP clients of the PocketBase record
API. An add or an edit of a record with its lines goes through PocketBase's
`/api/batch` route, and `reports run` and `reports export` call core's
`/api/reports/run` and `/api/reports/export`. The command groups are:

- the lists (`accounts`, `customers`, `vendors`, `products`, `bins`,
  `tax-agencies`, `tax-rates` and others): `list`, `show`, `add`, `delete`,
  and `edit` (not on `statements`). A list with an inactive flag also has
  `activate` and `deactivate`. `accounts types` lists the account types and
  their detail types;
- the transactions (`invoices`, `bills`, `estimates`, `purchase-orders`,
  `payments`, `journal-entries` and others): `list`, `show`, `add`, and,
  where the transaction has them, `edit`, `delete`, `post`, `void`, `entry`,
  `apply`/`unapply`, a conversion (for example an estimate to an invoice),
  `accept`, `reject`, `close` and `reopen`. `deposits undeposited` lists the
  payments that wait in Undeposited funds;
- `reports`: `list`, `show`, `run`, `export`;
- `banking`: `connections`, `files`, `list`, `show`, `upload`, `rows`,
  `import`, `categorize`, `split`, `undo`, `match`, `unmatch`, `exclude`,
  `restore`;
- `reconcile`: `list`, `start`, `show`, `clear`, `unclear`, `edit`, `finish`,
  `undo`, `delete`;
- `inventory` (`moves`, `layers`, `bin-stock`) and `bin-transfers`: the stock
  moves, cost layers and bin stock, and moves of stock between bins;
- `schema`: the contract and the input and output of every command.

A command needs the OAuth scope `books:read` to list and show, and
`books:write` to add, edit and delete (`server/oauth_scopes.go`). See
[help/command-line.md](help/command-line.md) for the full use.

## Development

The package is one member of a tinycld workspace. To work on it, clone it into
the workspace root, then link every member with one install at the root.

```sh
git clone git@github.com:tinycld/books.git

# At the WORKSPACE ROOT (never inside a member):
pnpm install

# Run the full stack (Expo + PocketBase) from the app.
cd tinycld
pnpm run dev
```

## Regenerating help images

Help topics show screenshots from `help/images/`. The images are committed.
`help/screenshots.ts` lists, per topic, the shots to take: a name
(`<topic-id>-<n>`), a `setup` that drives the UI to the screen, and an optional
`target` selector. To regenerate them, run from this directory:

```sh
pnpm exec tinycld-pkg help:screenshots [--topic <topic-id>]
```

The command starts its own servers on a freshly seeded database, so the images
show seed data only. Ports `E2E_PORT` and `E2E_PORT_2` (default 7200 and 7201)
must be free: a server already listening there is reused with whatever data it
holds. For a lane-style run, set them, for example
`E2E_PORT=7210 E2E_PORT_2=7211 pnpm exec tinycld-pkg help:screenshots`. Do not
run other specs first against a reused server. Seeded dates are relative to
today, so a regeneration shifts the dates in the images.

The command writes `<name>.png` (light) and `<name>.dark.png` (dark). To add a
topic image, add an entry to `help/screenshots.ts`, run the command, and add
`![alt text](images/<name>.png)` to the topic. Then run `pnpm run packages:generate`
in the app shell.

## Checks

All checks run **scoped to this member** through `tinycld-pkg`, which reuses the
app shell's biome config, tsconfig base, and vitest/playwright configs (so
`@tinycld/core/*`, uniwind augments, and PocketBase types all resolve):

```sh
cd books
pnpm exec tinycld-pkg check       # biome + typecheck + vitest + playwright --list
pnpm exec tinycld-pkg test        # vitest unit tests
pnpm exec tinycld-pkg test:e2e    # playwright e2e specs (full preset only — packages with screens)
```

This repo ships no `biome.json` — it inherits the ecosystem-wide rules through
the workspace-root config (a generated copy of the app shell's canonical `biome.json`),
so `biome check .` from inside this member, single-file checks, and the editor's
biome LSP all resolve the right rules. Add a `biome.json` here only if this
package genuinely needs to override a rule:

```jsonc
{
    "$schema": "https://biomejs.dev/schemas/2.5.1/schema.json",
    "root": false,
    "extends": "//",
    "linter": { "rules": { /* your overrides */ } }
}
```

## CI

`.github/workflows/ci.yml` runs typecheck, unit tests, Go checks, and e2e on
every push to `main` and every PR. It checks out this PR's code into a member
slot, assembles the rest of the workspace (the `tinycld` member clone, which
holds the app shell, `core` and `package-scripts`, plus the workspace
`package.json` and coordination files) via `npx @tinycld/bootstrap
--assemble-only`, installs at the workspace root, and runs `tinycld-pkg check` /
`tinycld-pkg test:e2e` — exactly what a developer runs locally. When the
`tinycld` repo has a branch with the same name, CI assembles that branch.

The check job also builds `server/` (`go build ./...`) and, in `cli/`, runs
`gofmt -l` (it fails on any unformatted file), `go vet` and `go test`.
`tinycld-pkg check` runs no Go, so the Go tests in `server/` run in a separate
job split into 4 shards (`.github/scripts/go-test-shard.sh`, which places the
slow tests of `.github/scripts/go-test-shard-slow.txt` first). The e2e job is
split into 4 shards by CI time (`.github/scripts/e2e-shard.mjs`).

## Docs

- [GLOSSARY.md](GLOSSARY.md): the terms Books uses.
- [help/command-line.md](help/command-line.md): Books from the command line (`tinycld books`). `tinycld books schema` prints the rules every command follows, with the input and the output of each command.
- [Terms and conditions](TERMS.md) for the Books beta.

## License

[AGPL-3.0-only](LICENSE)
