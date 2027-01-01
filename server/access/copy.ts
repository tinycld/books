// The rows of one book that a new book takes. The settings that it takes are in `lifecycle.ts`

import { newId, type Tx } from 'ferrobase:server'
import { accountsCopier } from '../ledger/copy-accounts'
import { productsCopier, taxCopier } from '../masters/copy'

export const COPY_KINDS = ['accounts', 'products', 'tax_rates'] as const
export type CopyKind = (typeof COPY_KINDS)[number]

export interface Copy {
    db: Tx
    from: string
    to: string
    /**
     * The start of the ids of the copies of a collection. With it, a later copier makes the id of the copy of a row
     * again, so no map of ids is in memory
     */
    seeds: { accounts: string }
    /** The number of the rows of each kind, for the one log entry of the copy */
    counts: Partial<Record<CopyKind, number>>
}

export interface Copier {
    /** The copier runs when the caller asks for one of these */
    kinds: readonly CopyKind[]
    copy: (run: Copy) => Promise<void>
}

// The order of the list is the order of the copy: a row of a later copier names rows of an earlier one
const COPIERS: readonly Copier[] = [accountsCopier, taxCopier, productsCopier]

export async function copyBook(db: Tx, from: string, to: string, kinds: readonly CopyKind[]) {
    const run: Copy = { db, from, to, seeds: { accounts: newId() }, counts: {} }
    for (const copier of COPIERS) {
        if (copier.kinds.some(kind => kinds.includes(kind))) await copier.copy(run)
    }
    return run.counts
}
