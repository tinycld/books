/// <reference path="../../tinycld/server/pb_data/types.d.ts" />
// reverses_line: on a line of a reversal, the id of the line it reverses, or
// of the line that one reverses, down to the line of the first entry (the
// root). Books sets it when it writes a reversal's lines
// (server/reversal.go), so it is server-owned and the rules pin it.
//
// The receivable and payable items (server/receivable_items.go,
// server/payable_items.go) put a reversal's line on the item of its root
// line. Before this field they found that line by the reversed entry and the
// line's position. A position can repeat in one entry, and the reversed entry
// can itself be a reversal, so an open balance could land on the wrong item.
//
// BACKFILL. Each line of a reversal is paired with a line of the entry it
// reverses that has the same position, account, party and memo and the
// swapped amounts, the way Books copied it. Lines that are equal in all of
// these are paired in id order: they are the same amount on the same item
// key, so any pairing gives the same balances. The root follows the chain
// from the first entry down. It is one static UPDATE, not
// app.save: posted lines are immutable to the Go guards.
//
// The stored item rows are not rewritten here. Books repairs them when the
// server starts (server/open_items.go, repairReversalItems).
const FIELD = 'reverses_line'
const PINNED = ` && @request.body.${FIELD}:isset = false`

const BACKFILL = `
WITH RECURSIVE ranked AS (
    SELECT l.id, l.entry, l.position, l.account, l.debit, l.credit, l.customer, l.vendor, l.memo,
        ROW_NUMBER() OVER (
            PARTITION BY l.entry, l.position, l.account, l.debit, l.credit, l.customer, l.vendor, l.memo
            ORDER BY l.id
        ) AS n
    FROM books_journal_lines l
    JOIN books_journal_entries e ON e.id = l.entry
    WHERE e.reverses != '' OR EXISTS (SELECT 1 FROM books_journal_entries x WHERE x.reverses = e.id)
),
root (id, root) AS (
    SELECT k.id, k.id
    FROM ranked k
    JOIN books_journal_entries e ON e.id = k.entry
    WHERE e.reverses = ''
    UNION ALL
    SELECT k.id, root.root
    FROM ranked k
    JOIN books_journal_entries e ON e.id = k.entry
    JOIN ranked t ON t.entry = e.reverses
        AND t.position = k.position AND t.account = k.account
        AND t.debit = k.credit AND t.credit = k.debit
        AND t.customer = k.customer AND t.vendor = k.vendor AND t.memo = k.memo
        AND t.n = k.n
    JOIN root ON root.id = t.id
    WHERE e.reverses != ''
)
UPDATE books_journal_lines
SET ${FIELD} = (SELECT root.root FROM root WHERE root.id = books_journal_lines.id)
WHERE id IN (SELECT root.id FROM root WHERE root.id != root.root)
`

migrate(
    app => {
        const lines = app.findCollectionByNameOrId('books_journal_lines')
        lines.fields.add(new TextField({ name: FIELD, max: 15 }))
        lines.createRule += PINNED
        lines.updateRule += PINNED
        app.save(lines)
        app.db().newQuery(BACKFILL).execute()
    },
    app => {
        const lines = app.findCollectionByNameOrId('books_journal_lines')
        lines.fields.removeByName(FIELD)
        lines.createRule = lines.createRule.replace(PINNED, '')
        lines.updateRule = lines.updateRule.replace(PINNED, '')
        app.save(lines)
    }
)
