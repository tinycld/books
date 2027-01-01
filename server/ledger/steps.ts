// What a later area adds to a post and to a void: it puts its function in a list, and the ledger does not name the area

import type { Tx } from 'ferrobase:server'

export interface StepInput {
    entry: string
    actor: string | null
}

/** Runs in the transaction of the post or the void. A refusal takes all of it back. */
export type LedgerStep = (tx: Tx, input: StepInput) => Promise<void>

export const postSteps: LedgerStep[] = []
export const voidSteps: LedgerStep[] = []
