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

## Void, reverse and correct (M5), and the new binary

- Date: 2027-01-01 (machine clock). The same machine, shared. Load (1 min) was 9 to 263.
- Server: Ferrobase at the pin `3569d9f67`. The numbers above are of the pin `a30a320c8`.
- Wall and margin as above. The posted entries of a case are written by SQL.
- "500,000": a new server, the fixture written right after the seed, no restart.

### Void, reverse, correct

A correction is the post of a draft that replaces a posted entry of the same lines.

| Lines | Call | Empty: wall | Margin | 500,000: wall | Margin |
|---|---|---|---|---|---|
| 2 | void | 3 / 4 / 33 | 3 | 9 / 32 / 145 | 4 |
| 2 | reverse | 3 / 4 / 4 | 3 | 5 / 8 / 162 | 4 |
| 2 | correct | 5 / 11 / 142 | 6 | 13 / 19 / 35 | 4 |
| 100 | void | 10 / 14 / 61 | 5 | 12 / 15 / 25 | 12 |
| 100 | reverse | 7 / 10 / 15 | 8 | 10 / 11 / 18 | 9 |
| 100 | correct | 13 / 14 / 23 | 16 | 17 / 20 / 30 | 16 |
| 1,000 | void | 40 / 261 / 625 | 27 | 29 / 31 / 40 | 33 |
| 1,000 | reverse | 36 / 192 / 396 | 28 | 33 / 36 / 50 | 27 |
| 1,000 | correct | 86 / 117 / 192 | 54 | 55 / 62 / 75 | 58 |

The bar of a void of 1,000 lines is 427 ms of `main`, and the target of the plan is a margin of 160 ms. Both are met.
The empty runs at 1,000 lines had a load near 100.

The void writes the state of its entry with a record write. Measured again at 1,000 lines, load 28 to 431:

| Lines | Call | Empty: wall | Margin | 500,000: wall | Margin |
|---|---|---|---|---|---|
| 1,000 | void | 33 / 42 / 134 | 23 | 46 / 72 / 167 | 46 |
| 1,000 | reverse | 29 / 38 / 63 | 32 | 46 / 68 / 136 | 31 |
| 1,000 | correct | 91 / 157 / 283 | 56 | 81 / 454 / 858 | 75 |

The record write does not show in the margins. The wall times with 500,000 lines had a load of 230 to 430.

### The hooks of a void that reads the lines (M5h)

The check at the commit of a void reads the lines of the entry and of its reversal, in `beforeCommit`. The case gives the
margin of `beforeCommit` of one collection, at 1,000 lines on 50 accounts. Load (1 min) was 14 to 27.

| Call | Empty: margin | 500,000: margin |
|---|---|---|
| void | 6 or less | 6 or less |
| correct | 6 or less | 6 or less |

"6 or less": below this limit the fixture does not pass, because the limit holds for the save of its drafts too. The
budget is 16 ms. Wall time of a void on the empty table: 26 / 29 / 44 ms.

### Opening entry (M8)

A post of an opening entry with one line on each of 1,000 accounts. A book has one opening entry, so each draft becomes
it by SQL directly before its post; the wall time has those two writes too. 500,000 lines, no restart. Load (1 min) was
9 to 26.

| Table | Wall | Margin |
|---|---|---|
| empty | 48 / 50 / 57 | 29 |
| 500,000 | 51 / 55 / 63 | 30 |

### Rebuild of the balances (`books.rebuildBalances`, M8 of the A1 plan)

Run: `BOOKS_MEASURE=1 pnpm exec vitest run --silent=false packages/books/server/measure/repair-cost.test.ts`.
100 accounts, entries of 100 lines, written by SQL. A new server, the fixture right after the seed, no restart. Pin
`3569d9f67`. The machine was shared.

- Wall: from the call to the end of all jobs of the run, min / middle / max. "Right": the derived rows are right before
  the run. "Wrong": each month row and total is wrong.
- Margin: the smallest `serverCode.transactionLimitMs` at which 5 of 5 runs end `done`, so the margin of the longest
  transaction of the run. The limit of the server is 1,000 ms, the target 160 ms.

| Data | Runs timed | Wall, right | Wall, wrong | Margin | `uptime` load (1 min), before → after each number |
|---|---|---|---|---|---|
| 1 month, 4,200 lines | 20 | 13 / 14 / 18 | 28 / 40 / 141 | 10 | 74 → 80 → 76 → 62 |
| 1 month, 42,000 lines | 20 | 54 / 56 / 70 | 65 / 68 / 80 | 62 | 62 → 58 → 53 → 41 |
| 120 months of 4,200 lines (504,000) | 5 | 814 / 1014 / 3465 | 1847 / 1890 / 2140 | 26 | 41 → 38 → 29 → 12 |
| 12 months of 42,000 lines (504,000) | 5 | 1141 / 1893 / 3123 | 899 / 1096 / 1770 | 62 | 12 → 26 → 21 → 20 |
| 1 month, 84,000 lines | 5 | 214 / 227 / 290 | 248 / 275 / 297 | 234 | 31 → 29 → 27 → 24 |
| 1 month, 126,000 lines | 5 | 305 / 360 / 444 | 360 / 369 / 409 | 452 | 24 → 23 → 22 → 19 |
| 1 month, 4,200 lines, 2,000 accounts | 5 | 209 / 214 / 275 | 256 / 258 / 264 | 187 | 19 → 17 → 18 → 30 |

The last three rows are `MEASURE_ONLY=M8l`. Each whole run of 500,000 lines ends in one job (a job goes on in a new one
after 5 s). The load was far above the 14 cores for most numbers, so a wall time of one case against another says
little.

**The limit of the rebuild.** One month is one transaction, with 1,000 ms of CPU. There is no fallback for a month that
passes it: the run says "It took too long", that month is not rebuilt, and no total is written. On this machine a month
of 126,000 lines uses 452 ms, so a server 2.2 times slower cannot rebuild it. For 84,000 lines the factor is 4.3. A
chart of 2,000 accounts is above the target of 160 ms also with 4,200 lines, because each statement of a step asks for
each account of the book. Not measured: more than 126,000 lines in a month, and a large chart with a large month.

### Post, old and new binary

| Case | Old: wall | Margin | New: wall | Margin |
|---|---|---|---|---|
| empty, 2 lines, 50 accounts | 3 / 4 / 5 | 3 or less | 6 / 10 / 16 | 3 or less |
| empty, 100 lines, 50 accounts | 23 / 56 / 179 | 5 | 9 / 26 / 160 | 5 |
| empty, 1,000 lines, 50 accounts | 22 / 24 / 53 | 17 | 22 / 23 / 26 | 28 |
| empty, 2 lines, 500 accounts | 3 / 3 / 4 | 5 | 3 / 4 / 6 | 2 |
| empty, 100 lines, 500 accounts | 15 / 25 / 282 | 5 | 7 / 8 / 9 | 5 |
| empty, 1,000 lines, 500 accounts | 39 / 52 / 148 | 26 | 34 / 37 / 62 | 23 |
| 500,000, 2 lines | 3 / 4 / 6 | 3 | 8 / 14 / 128 | 6 |
| 500,000, 100 lines | 10 / 11 / 16 | 11 | 17 / 40 / 319 | 24 |
| 500,000, 1,000 lines | 39 / 66 / 244 | 25 | 45 / 69 / 345 | 32 |

The load changed too much to compare the two binaries by less than a factor of 2.

### Save of a draft

The old binary has numbers only for 1,000 lines with 50 accounts (`draft-cost.test.ts`).

| Lines | Old: wall | New, empty: wall | New, 500,000: wall |
|---|---|---|---|
| 2 | not measured | 5 / 6 / 7 | 5 / 6 / 9 |
| 100 | not measured | 21 / 25 / 139 | 24 / 29 / 87 |
| 1,000 | 112 to 128 | 112 / 140 / 349 | 114 / 118 / 125 |

The times of the new binary have also the read of the revision. Margins at 1,000 lines, old then new: `beforeCommit` of
one collection 6 to 8, then 7 ms; all hooks of the write 39 to 41, then 50 ms.

### The slow run after a start (429 ms at 100 lines)

Case `W`: 500,000 lines, a restart, then 23 posts of 100 lines, 20 times. It ran two times: 40 starts and 920 posts.

- No start was slow as a whole, as the run of 312 / 429 / 897 ms was. Its cause is not found.
- The first write after the start (a delete of a draft) took 9 to 117 ms. The WAL had 189 MB at that time.
- `PRAGMA optimize` runs at the open, before the first write: 24 to 29 ms in the server log. The log had no job, no
  checkpoint warning and no error.
- Second run (load 220 to 740): the first post of a start took 60 ms in the middle (most 302), a later post 32 ms (most
  419). 47 posts took 100 ms or more, and 6 of them were a first post.
- Beside each post of the second run, the test process timed a write of 4 KB with `fsync` and a fixed loop. 4 of the 47
  slow posts had an `fsync` of half their time or more. The other 43 are explained by neither. So the disk of the
  probe and the processor of another process are not the cause of most of them. Not measured: the waits inside the
  server.

### Statements with no `INDEXED BY` (G215)

The plans of `node:sqlite` (not the SQLite of the server) on the database of a test server:

- With the statistics of a new server, each statement has the same plan with and with no `INDEXED BY`.
- With the statistics of tables of 2 rows, as in `ledger-plans.test.ts`, `lineSums`, `firstBadLine`,
  `firstBadOpeningLine`, `transferLines`, `firstOverflow`, `setFullNames` and `levelsFrom` read a whole table with no
  `INDEXED BY`. No statement of a void, a reversal or the sweep does. Each statement keeps `INDEXED BY`.

## Writes of many parties with one raw statement (A2.2)

`server/measure/masters-largest-cost.test.ts`, one run for each size, load 9 (`13:55 up 14 days, 16:27, load
averages: 7.69 17.89 42.27`). A large row has notes of 20,000 bytes, custom fields of 60,000 bytes, and each other
text at its limit.

| Write | Rows | Result |
|---|---|---|
| Delete of an account that vendors name | 10,000 small | passes, 235 ms |
| | 25, 50, 100, 200 large | pass, 18 to 143 ms |
| | 400, 700, 1,000 large | refused, `hook_timeout` `record` |
| Rename of a customer with sub-customers | 25, 50, 100, 200 large | pass, 17 to 115 ms |
| | 400, 700, 1,000 large | refused, `hook_timeout` `record` |

The CPU time of the `before` hook (100 ms) refuses before `writes.maxChangeBytes` does. This is a known limit: no
code works around it.

## The delete of a tax rate and the copy of a book (A2.4)

`server/measure/tax-cost.test.ts`, `17:22 up 14 days, 19:53, 2 users, load averages: 18.01 36.89 52.91`, and
`load averages: 40.17 39.76 52.26` at the end. 5 runs for each. A margin is the smallest limit at which 5 runs pass, not
a CPU time. The target is 160 ms and the limit 1 s.

| Write | Wall time, middle (most) | Margin | Limit of the margin |
|---|---|---|---|
| Delete of a rate that 2,000 customers have as default (`load averages` 156 and 173) | 171 (195) ms | 21 ms, `before` of one record | 100 ms |
| Copy of 1,000 accounts and 2,000 products | 522 (644) ms, load 44 | 92 ms, `db.transaction` | 1,000 ms |

- The copy is below 1 s and above 160 ms on a machine with this load. It was not measured on an idle machine.
- A delete clears at most 2,000 links (a default tax rate, an expense account, a preferred vendor). Above that it is
  refused with a text. Before the limit, 10,000 customers took 69 ms of the 100 ms of the hook.

## The save of a bundle of 50 items (A2.3)

`server/measure/bundle-cost.test.ts`, `14:29 up 14 days, 17 hrs, load averages: 13.63 23.32 37.60`. A create writes
the bundle and 50 items; a replace deletes 50 items and inserts 50. A margin is the smallest limit at which 5 writes
pass, not a CPU time.

| | Create | Replace | Target | Limit |
|---|---|---|---|---|
| Wall time at the client, middle (most) of 5 | 33 (101) ms | 35 (92) ms | | |
| Margin, `before` of one record | 4 ms | 4 ms | 16 ms | 100 ms |
| Margin, `beforeCommit` of one collection | 3 ms | 3 ms | 16 ms | 100 ms |
| Margin, all hooks of the write | 36 ms | 13 ms | 100 ms | 5,000 ms |

## The customer or vendor of a journal line (A2.1b)

Old: the code before the two columns (a copy of the workspace). New: with them. Both ran on 2027-01-01 (machine clock),
on the same shared machine, one after the other under the lock of the lane and one slot. Wall is min / middle / max in
ms; a margin as above. The load is `uptime` (1 min).

### Post, in pairs

The limit: the post is at most 1.25 times the old one, as the median of the ratio of the wall time in each pair.

`MEASURE_ONLY=PAIRS,PAIRSP`: one server for each side, and the posts alternate one by one, the first side changes in
each pair, 40 pairs after 3 warm ones, 50 accounts. A change of the load goes to both sides. Old is the build of
`origin/v1` before the two columns (6be898fd), in a copy of the workspace (`BOOKS_MEASURE_OLD`). Wall is the median of
each side in ms. A margin as above, 5 pairs, each margin on new servers, with its median for each side. The quartiles
are those of the ratio.

| Sides | Lines | Wall | Ratio (quartiles) | Margin | Ratio (quartiles) |
|---|---|---|---|---|---|
| old / new | 100 | 10.3 / 10.4 | 1.01 (0.98 to 1.05) | 5 / 4 | 0.80 (0.71 to 1.00) |
| old / new | 1,000 | 22.2 / 22.8 | 1.02 (0.99 to 1.05) | 14 / 15 | 1.07 (1.00 to 1.14) |
| new: no party / 100 customers | 100 | 7.6 / 7.7 | 1.01 (0.97 to 1.05) | 4 / 5 | 1.25 (1.00 to 1.25) |
| new: no party / 1,000 customers | 1,000 | 47.1 / 44.6 | 1.09 (0.76 to 1.42) | 15 / 20 | 1.00 (1.00 to 1.33) |

`uptime` (2027-01-02, machine clock), load averages 1, 5 and 15 min:

| Case | Start | End |
|---|---|---|
| old / new, 100 lines | 54 / 118 / 101 | 29 / 74 / 85 |
| old / new, 1,000 lines | 29 / 74 / 85 | 11 / 41 / 68 |
| parties, 100 lines | 11 / 41 / 68 | 46 / 37 / 61 |
| parties, 1,000 lines | 46 / 37 / 61 | 100 / 52 / 59 |

The last case ran while the load rose to 100: its single pairs spread widely. A margin is a whole number of ms, so a
step of 1 ms at 4 ms is a ratio of 1.25.

### Post (M4, M7), one side after the other

The load was not the same for the two sides, so the walls of this table prove no ratio. The 500,000 cases are only here.

| Case | Old: wall | Margin | New: wall | Margin | Load |
|---|---|---|---|---|---|
| empty, 2 lines, 50 accounts | 3 / 4 / 4 | 3 or less | 3 / 3 / 4 | 3 | 11 to 17 |
| empty, 100 lines, 50 accounts | 6 / 7 / 17 | 5 | 5 / 6 / 22 | 5 | 13 to 16 |
| empty, 1,000 lines, 50 accounts | 20 / 22 / 41 | 15 | 25 / 36 / 93 | 15 | 13 to 17 |
| empty, 2 lines, 500 accounts | 3 / 4 / 5 | 2 | 3 / 3 / 4 | 2 | 13 to 16 |
| empty, 100 lines, 500 accounts | 7 / 8 / 19 | 5 | 9 / 9 / 22 | 5 | 10 to 17 |
| empty, 1,000 lines, 500 accounts | 37 / 43 / 90 | 21 | 37 / 58 / 87 | 22 | 14 to 16 |
| 500,000, 2 lines | 3 / 3 / 4 | 3 | 3 / 3 / 3 | 3 | 6 to 68 |
| 500,000, 100 lines | 10 / 13 / 36 | 9 | 10 / 11 / 16 | 9 | 8 to 18 |
| 500,000, 1,000 lines | 23 / 27 / 35 | 24 | 23 / 26 / 36 | 19 | 7 to 9 |

Two earlier runs of the 500,000 cases had a load of 16 to 392, and their margins were 3 to 42 ms with no order between
old and new.

### Save of a draft (M1)

| Lines | Old: wall | New: wall | Load |
|---|---|---|---|
| empty, 2 | 6 / 7 / 12 | 6 / 9 / 21 | 18 to 20 |
| empty, 100 | 18 / 20 / 39 | 20 / 22 / 25 | 13 to 18 |
| empty, 1,000 | 126 / 156 / 312 | 122 / 126 / 139 | 12 to 15 |
| 500,000, 2 | 4 / 7 / 10 | 4 / 6 / 8 | 18 |
| 500,000, 100 | 18 / 23 / 67 | 18 / 20 / 23 | 15 to 18 |
| 500,000, 1,000 | 182 / 234 / 361 | 148 / 220 / 673 | 15 to 18 |

`draft-cost.test.ts`, 1,000 lines:

| Write | Wall, middle (most) | `beforeCommit` margin | All hooks margin | Load |
|---|---|---|---|---|
| old, no party | 326 (879) | 9 ms | 56 ms | 17 to 29 |
| new, no party | 136 (172) | 7 ms | 45 ms | 19 to 26 |
| new, 1,000 customers | 141 (151) | 10 ms | 58 ms | 11 to 17 |

A first form of the check "not both" was a second `before` hook of the lines. It made the save of 1,000 lines with no
party 1.5 times slower: wall 117 to 177 ms, margin of all hooks 43 to 121 ms. Each hook of a record costs for each line,
so the check now runs in the one `before` hook that the lines have.

### Void, reverse, correct (M5)

Margins in ms, old then new.

| Lines | Call | Empty | 500,000, no restart |
|---|---|---|---|
| 2 | void | 3 / 3 | 3 or less / 6 |
| 2 | reverse | 5 / 3 | 3 / 3 |
| 2 | correct | 7 / 4 | 5 / 4 |
| 100 | void | 10 / 5 | 19 / 9 |
| 100 | reverse | 5 / 6 | 11 / 11 |
| 100 | correct | 10 / 9 | 28 / 15 |
| 1,000 | void | 23 / 24 | 40 / 32 |
| 1,000 | reverse | 24 / 19 | 29 / 26 |
| 1,000 | correct | 48 / 38 | 65 / 62 |

The load was 10 to 190. The old runs had the higher load in most cases.

## The first page of a register and `books.registerStart` (A1.8)

`server/measure/register-cost.test.ts`: an account with 100,000 posted lines in a book of 500,000, on a new server
right after the rows were written, with no restart (G215). The client sends the frames of the page: the lines (limit
201), then the entries and their lines by key, and `books.registerStart` at the same time. 20 runs for each case,
load average 23.8. Times in ms: least / middle / most.

| Range and order | Rows of the first page | First page | `registerStart` |
|---|---|---|---|
| One month, newest | 204 | 4 / 5 / 58 | 1 / 3 / 58 |
| One year, newest | 203 | 4 / 5 / 8 | 1 / 3 / 5 |
| One year, oldest | 210 | 4 / 5 / 12 | 1 / 3 / 7 |
| All ten years, newest | 203 | 4 / 5 / 6 | 1 / 2 / 4 |

- The target is 100 ms. The first run after the start is the slowest (58 ms).
- `books.registerStart` is one SQL statement that names its indexes. The statement before it had no `INDEXED BY`: with
  the statistics of an empty table it read each row of `books_account_balances` (G215).
- A page ends at the end of a day, so it can hold more than 200 rows. A day with 50,000 lines is then one read. That
  was not measured.

Subscriptions of one page of the app at 1,000 loaded rows of a register (an account with 1,500 lines, 300 of them on
one day; `sub` and `watch` frames that are open, limit 100): 19. Of these, 7 are of the register:

- 4 of `books/journal_lines`, one for each window that was loaded (limits 201, 300, 699 and 1,000);
- 1 by key of `books/journal_entries` and 1 by key of the sibling lines, shared by all the rows;
- 1 `watch` of `books/journal_lines`, for the sums.
- The time is that of the server and the socket, not of the screen. The app was not measured with this size.

## The search index of the journal

Run: `BOOKS_MEASURE=1 BOOKS_MEASURE_OLD=<dir> pnpm exec vitest run --silent=false packages/books/server/measure/search-cost.test.ts`.
`<dir>` has `app`, a copy of the workspace with no `search` on journal entries (`schema/ledger.ts` and
`migrations/0002_ledger.sql`), and `build`, the output of `ferrobase build` of that copy.

- Date: 2027-01-02 (machine clock). The same machine, shared. The load (1 min) is beside each number.
- Two servers side by side, two builds. The calls alternate. 30 pairs. The times are medians in ms. The ratio is
  "with" divided by "without" in each pair: median, and the quartiles.

| Call | Lines | Without | With | Ratio (quartiles) | Load |
|---|---|---|---|---|---|
| Save | 2 | 10.3 | 10.7 | 1.02 (0.88 to 1.15) | 34 |
| Post | 2 | 9.0 | 8.8 | 0.98 (0.80 to 1.09) | 34 |
| Save | 100 | 47.8 | 51.8 | 1.08 (0.82 to 1.19) | 34 to 45 |
| Post | 100 | 17.5 | 16.8 | 1.00 (0.89 to 1.06) | 34 to 45 |
| Save | 1,000 | 360.7 | 403.7 | 1.02 (0.85 to 1.28) | 45 to 98 |
| Post | 1,000 | 47.6 | 43.5 | 0.94 (0.80 to 1.25) | 45 to 98 |

The limit is 1.25 for the median ratio: each case is below it. The spread of the pairs is wide, so a cost below about
10% is not visible here.

## The entry form with many lines

Web, headless Chromium, a saved draft of 10, 100 and 1,000 filled lines (account, amount, memo), opened from the list.
A temporary Playwright spec took the numbers; one run before and one after, on the same machine. "Key" is the time from
the key to the next frame, as the middle and the most of 10 keys. "Block" is the longest task of the page.

- Before (f292105b): all lines mounted. `uptime` load at start 13 / 17 / 27, at end 9 / 14 / 25.
- After: only the lines near the screen are mounted. `uptime` load at start 81 / 56 / 42, at end 29 / 46 / 40.

| Step, ms | 10 before | 10 after | 100 before | 100 after | 1,000 before | 1,000 after | Target |
|---|---|---|---|---|---|---|---|
| Open the draft | 122 | 110 | 196 | 121 | 2,327 | 184 | 700 |
| Key in the memo | 16 / 21 | 14 / 15 | 14 / 24 | 12 / 19 | 23 / 51 | 10 / 21 | 50 |
| Key in a line memo | 15 / 22 | 13 / 16 | 14 / 26 | 14 / 21 | 51 / 69 | 13 / 22 | 50 |
| Key in an amount | 13 / 22 | 14 / 20 | 12 / 19 | 17 / 18 | 35 / 52 | 13 / 17 | 50 |
| Key in a line memo, after a refused Post | 13 / 23 | 15 / 18 | 18 / 24 | 13 / 20 | 131 / 143 | 13 / 21 | 50 |
| Key in an amount, after a refused Post | 15 / 21 | 14 / 16 | 16 / 20 | 12 / 20 | 134 / 163 | 14 / 20 | 50 |
| Add a line (with the time of the test driver) | 29 to 63 | 20 to 31 | 44 to 53 | 31 to 85 | 291 to 334 | 42 to 192 | 100 |
| Refused Post, block | 0 | 0 | 0 | 0 | 140 | 0 | |
| Save, block | 0 | 0 | 0 | 0 | 140 | 0 | 300 |
| Post, block | 0 | 0 | 0 | 0 | 2,047 | 83 | 300 |
| Post, whole | 77 | 102 | 171 | 169 | 3,465 | 652 | |

A block of 0 is no task above 50 ms. The one add above the target at 1,000 lines is the first one: it is made at the top
of the entry, so the list goes to the end (172 ms from the key to the frame in the page; the next ones 23 to 25 ms).

The costs that went away: React Hook Form copies its state for each field and each reader of errors, so the cost grew
with the square of the lines; and each key counted the sums, copied the kept text and, after a refused submit, checked
all lines. The library still copies the values one time at each key.

## The General Ledger and the Balance Sheet on 500,000 lines (A7a.2)

Run: `BOOKS_REPORTS_SPEED=1 node_modules/.bin/vitest run packages/books/server/reports-speed.test.ts`. The book is that
of `server/reports/large-book.ts`: 100 accounts, 500,000 posted lines in 10 years.

- Date: 2027-01-02 (machine clock). Machine: that of the first section, shared. Load (1 min) is beside each number.
- Times in ms at the client, least / median / most of 5 runs after 2. "Today" of each run is 2026-12-31.
- "Large statistics": the server started on the large tables. "Small statistics": the rows came after the start (G215).

With core that bounds the days by `startOfMonth` of a known day (all bars are met):

| Report | Bar | Large statistics | Load | Small statistics | Load |
| --- | --- | --- | --- | --- | --- |
| General Ledger, one month | 1,000 | 228 / **229** / 231 | 7 | 501 / **510** / 521 | 7 |
| General Ledger, one year | 2,000 | 516 / **519** / 525 | 7 | 776 / **783** / 797 | 7 |
| Balance Sheet | 2,000 | 266 / **266** / 267 | 7 | 1,072 / **1,077** / 1,080 | 6 |

With core as it was before:

| Report | Large statistics | Load | Small statistics | Load |
| --- | --- | --- | --- | --- |
| General Ledger, one month | 1,933 / **2,397** / 2,578 | 14 | 2,323 / **2,347** / 2,387 | 13 |
| General Ledger, one year | 2,006 / **2,603** / 4,775 | 13 | 2,245 / **2,375** / 2,437 | 11 |
| Balance Sheet | more than 9 s, 408 `timeout` | 9 to 14 | 2,839 / **2,886** / 4,127 | 9 |

- The numbers of `main` are 365, 1,336 and 849.
- The sums agree on this book: assets with liabilities and equity, debits with credits, and the ending balance of each
  bank and liability account with its total. `verifyBook` finds no drift.

### The cause

Core made a bound of a read only from a known day, and `startOfMonth` of a param was not one. So the lines that the
definitions limit to one month were read from the first day of the book. Lines that the reads of `books/journal_lines`
with no upper month took, counted in the file with the bounds of each read:

| Read | Before | After |
| --- | --- | --- |
| General Ledger, one month: the first balance | 496,000 | 4,100 |
| General Ledger, one year: the first balance | 450,200 | 50,000 (the rows of the year, which the report shows) |
| Balance Sheet | 500,000 and 450,000 | 4,100 for each read |

The plans before have `(ANY(account) AND date<?)` and `(account=? AND date<?)`; after, each has `date>? AND date<?`.

### The covering index

An index `(account, date, posted, book, debit, credit, currency, entry, memo, id)` was tried before the core change and
did not help (load 17 to 61). No index is added.

### Sizes and plans

| Report | Definition | Statements (bytes of text, rows of `explain`) |
| --- | --- | --- |
| General Ledger | 27,777 bytes, 3,052 parts | 15,646 / 341 and 13,469 / 326 (one year: 15,648 / 341 and 13,454 / 386) |
| Balance Sheet | 21,481 bytes, 2,363 parts | 98 / 3, 94 / 3, 38,510 / 717 and 26,671 / 425 |

The limit of a definition is 128 KiB and 10,000 parts. These sizes are from before the core change. The plans were read
with `read.explain` in a changed copy of core, which was then put back. Each plan has `SCAN` of materialized sets.

### The CSV and XLSX export of all accounts

Run: `BOOKS_REPORTS_SPEED=1 node_modules/.bin/vitest run packages/books/server/reports-speed.test.ts -t export`.

- Date: 2027-01-02. The same machine, shared. One run of each case, each on a new server, in one slot.
- Core `v1` eb65827ef, pin `237dde5b2`. The General Ledger of all 100 accounts. No limit refused a file.
- "First bytes": the time until the answer of the server starts. Core refuses at 60 s.
- Memory: the resident set of the server (`ps -o rss=`), read each 100 ms.
- The load was not below 10 (30 minutes of wait). `uptime` (1 min) is before → after each number.

| Period | Format | Rows below the headings | First bytes | Whole file | File, bytes | Memory, before → most | Load |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 year | CSV | 50,301 | 11.3 s | 14.9 s | 3,935,059 | 412 → 445 MB | 45 → 68 |
| 1 year | XLSX | 50,301 | 6.3 s | 8.3 s | 2,132,805 | 383 → 432 MB | 55 → 47 |
| 10 years | CSV | 500,301 | 36.6 s | 53.2 s | 39,367,399 | 408 → 448 MB | 33 → 18 |
| 10 years | XLSX | 500,301 | 36.1 s | 61.6 s | 21,194,117 | 383 → 460 MB | 19 → 21 |

The content of each file is read again and agrees with runs of the same report: 100 accounts, each with its first
balance, its lines, its total and its ending balance; the running balance of each line; the last row; the debit total
equals the credit total (93,500.00 for one year, 1,385,000.00 for ten). The XLSX has the same rows as the CSV.

In the XLSX, amounts are number cells. **The days of the lines are text cells** (`Jan 1, 2026`), not date cells: core
writes the first column of each row as text (`export/xlsx.ts`), so a spreadsheet cannot sort or filter by day.

The read of an export holds its snapshot for at most 120 s, and the send to the client is part of that time (G247). For
ten years a client that takes the XLSX has about 60 s more than a fast one, or it gets a broken file. This was not
measured with a slow client.

### What a person sees (from the code of core, not measured)

- While the file is made and sent: the Export button says "Preparing…" and is disabled. There is no progress and no
  cancel. The app has the whole file in memory before it saves it.
- Refused: a toast "Could not create the file" for 6 s, with the text of the server: more than 1,000,000 rows of an
  XLSX, "This report is too large to export. Choose a shorter period.", or after 60 s with no first bytes "The report
  took too long to export.".
- The connection is lost before the answer: the same toast, "The server could not be reached.".
- The connection is lost, or the server breaks the file, after the first bytes: the same toast, "An unexpected error
  occurred". No file is saved, and there is no second try.
- With no connection to start with, Export is disabled.
