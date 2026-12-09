import type { BooksCustomers } from '../types'
import type { PartyListRow } from './party-list'
import { codeFirst, matchesNameOrCode } from './record-code'

export type TreeCustomer = Pick<
    BooksCustomers,
    'id' | 'display_name' | 'code' | 'company' | 'email' | 'phone' | 'parent' | 'inactive'
>

// The list's rows from the server, in sort_key order, which is already the tree: each
// top-level customer is followed by its sub-customers (server/sort_keys.go). A search
// keeps only matching rows, so a matching sub-customer whose parent did not match
// brings `parentRow` (the query's materialized parent), shown above it once. A
// sub-customer whose parent has not loaded yet is a top-level row.
// For a moment the order can break the tree: a new sub-customer has no sort_key until
// the server answers, so it sorts first, and a renamed parent's new key can land before
// its sub-customers are re-keyed. A customer already shown is then not shown again, so
// no row repeats (the row key is the id).
export function customerTreeRows<T extends TreeCustomer>(
    rows: readonly (T & { parentRow: T | undefined })[]
): PartyListRow<T>[] {
    const out: PartyListRow<T>[] = []
    const shown = new Set<string>()
    const show = (party: T, depth: 0 | 1) => {
        out.push({ party, depth })
        shown.add(party.id)
    }
    let shownParent = ''
    for (const row of rows) {
        if (shown.has(row.id)) continue
        if (row.parent === '') {
            show(row, 0)
            shownParent = row.id
            continue
        }
        if (row.parent !== shownParent && row.parentRow && !shown.has(row.parentRow.id)) {
            show(row.parentRow, 0)
            shownParent = row.parentRow.id
        }
        show(row, row.parent === shownParent ? 1 : 0)
    }
    return out
}

// The parent picker shows this many customers at a time.
export const PICKER_LIMIT = 50

// The parent picker's options: customers whose display name or code holds the term (any
// case; `%` and `_` are plain characters), those whose code starts with it first, the
// customer being edited left out, the first PICKER_LIMIT in the order given.
export function pickerOptions<
    T extends Pick<BooksCustomers, 'id' | 'display_name'> & { code?: string },
>(rows: readonly T[], opts: { term: string; selfId: string }): T[] {
    const options: T[] = []
    for (const row of codeFirst(rows, opts.term, r => r.code)) {
        if (options.length === PICKER_LIMIT) break
        if (row.id === opts.selfId) continue
        if (!matchesNameOrCode(opts.term, row.display_name, row.code)) continue
        options.push(row)
    }
    return options
}

// `?parentId=<id>` starts a sub-customer only under an active top-level customer;
// anything else starts a top-level customer.
export function usableParentId(
    candidate: Pick<BooksCustomers, 'id' | 'parent' | 'inactive'> | undefined
): string {
    if (!candidate || candidate.parent || candidate.inactive) return ''
    return candidate.id
}
