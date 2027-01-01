// The shape of a transfer at its post: from the account of line 1 to the account of line 2, both of the balance sheet

import { reject, type Tx } from 'ferrobase:server'
import * as messages from '@tinycld/books/shared/messages'
import { isTransferAccount } from '@tinycld/books/shared/transfer'
import { transferLines } from './sql'

interface Transfer {
    id: string
    doc_type: string
    reverses: string | null
    auto_reverse_on: string | null
}

const refuse = (message: string, n?: number) =>
    reject('transfer_shape', message, n === undefined ? {} : { field: `lines.${n - 1}` })

/** It runs after the checks of all lines, so each line has one side and an account. A reversal is the mirror. */
export async function checkTransfer(tx: Tx, entry: Transfer) {
    if (entry.doc_type !== 'transfer' || entry.reverses) return
    const [from, to, more] = await transferLines(tx, entry.id)
    if (from === undefined || to === undefined || more !== undefined) {
        throw refuse(messages.TRANSFER_TWO_LINES)
    }
    if (from.credit <= 0) throw refuse(messages.TRANSFER_FROM_CREDIT, 1)
    if (to.debit <= 0) throw refuse(messages.TRANSFER_TO_DEBIT, 2)
    if (from.account === to.account) throw refuse(messages.TRANSFER_SAME_ACCOUNT, 2)
    for (const [at, account] of [from, to].entries()) {
        if (isTransferAccount(account)) continue
        throw refuse(messages.transferTypeMessage(at + 1, account.name), at + 1)
    }
    if (entry.auto_reverse_on) throw refuse(messages.TRANSFER_AUTO_REVERSE)
}
