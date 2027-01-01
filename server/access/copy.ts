// The rows of one book that a new book takes. The settings that it takes are in `lifecycle.ts`

import type { Tx } from 'ferrobase:server'
import { accountsCopier } from '../ledger/copy-accounts'

export const COPY_KINDS = ['accounts', 'products', 'tax_rates'] as const
export type CopyKind = (typeof COPY_KINDS)[number]

export interface Copy {
    db: Tx
    from: string
    to: string
    /** The id of each copied row, by the id of its source, for the relations of a later copier */
    ids: Map<string, string>
    /** The number of the rows of each kind, for the one log entry of the copy */
    counts: Partial<Record<CopyKind, number>>
}

export interface Copier {
    /** The copier runs when the caller asks for one of these */
    kinds: readonly CopyKind[]
    copy: (run: Copy) => Promise<void>
}

// The areas of the tax rates and of the products add theirs after the chart. The order of the list is the order of the
// copy
const COPIERS: readonly Copier[] = [accountsCopier]

export async function copyBook(db: Tx, from: string, to: string, kinds: readonly CopyKind[]) {
    const run: Copy = { db, from, to, ids: new Map(), counts: {} }
    for (const copier of COPIERS) {
        if (copier.kinds.some(kind => kinds.includes(kind))) await copier.copy(run)
    }
    return run.counts
}
