# Measurements on Ferrobase

## The post of a journal entry (`books.postEntry`)

Run: `BOOKS_MEASURE=1 pnpm exec vitest run packages/books/server/measure/post-cost.test.ts`.

- Date: 2027-01-01 (machine clock).
- Machine: Apple M4 Pro, 14 cores, 48 GB, macOS 27.2.1. The machine was shared. Load (1 min) was 11 to 101.
- Server: `ferrobase` 0.0.1 (local build).
- Wall: the time of the call at the client, in ms, min / middle / max of 20 posts after 3.
- Margin: the smallest `serverCode.transactionLimitMs` at which 5 of 5 posts pass, in ms of CPU. The limit of the server is 1,000 ms.

### M4: empty book

| Lines | Accounts | Wall | Margin |
|---|---|---|---|
| 2 | 50 | 3 / 4 / 5 | 3 or less |
| 100 | 50 | 23 / 56 / 179 | 5 |
| 1,000 | 50 | 22 / 24 / 53 | 17 |
| 2 | 500 | 3 / 3 / 4 | 5 |
| 100 | 500 | 15 / 25 / 282 | 5 |
| 1,000 | 500 | 39 / 52 / 148 | 26 |

Targets: 25 ms at 2 lines, 160 ms at 1,000 lines. Both are met.

### M6: several months

100 lines, 50 accounts. The month rows are written by SQL.

| Fixture | Wall | Margin |
|---|---|---|
| Month rows of 24 months | 8 / 10 / 26 | 4 |
| 5,000 other month rows in the month of the post | 6 / 7 / 7 | 4 |

### M7: 500,000 posted lines (100 accounts, 10 years, written by SQL)

"No restart": the statistics of the server are those of the empty tables (G215). "Started again": the server started on
the large tables.

| Lines | No restart: wall | Margin | Started again: wall | Margin |
|---|---|---|---|---|
| 2 | 3 / 4 / 6 | 3 | 9 / 12 / 23, then 3 / 4 / 6 | 3 or less, then 4 |
| 100 | 10 / 11 / 16 | 11 | 312 / 429 / 897, then 9 / 11 / 16 | 7, then 18 |
| 1,000 | 39 / 66 / 244 | 25 | 25 / 30 / 61, then 31 / 45 / 75 | 24, then 21 |

"Started again" ran two times. The wall time of 429 ms at 100 lines did not come back. Its cause is not known.

The goal "at most 1.25 times the empty table" is not proved: the margins at 500,000 lines are 11 and 25 ms against 5 and
17 ms, and the same case gave 7 and then 18 ms. The load of the machine changed too much. Each number is far below the
target.

### The old stack

`main` (PocketBase), post after a pause of 3 s, middle: 35 ms at 100 lines, 291 ms at 1,000 lines, 277 ms at 1,000
lines with 500,000 lines in the table. Directly after the save of the draft: 1,355 ms, 1,952 ms and 1,993 ms.

### Not measured

- A CI runner. It needs one manual run with `BOOKS_MEASURE=1`.
- A quiet machine.
- Live subscribers (M9).
