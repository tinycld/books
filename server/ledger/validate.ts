// The checks of a post. Each one reads only, and refuses with the text that a person reads

import { type Rec, reject, type Tx } from 'ferrobase:server'
import { dayProblem } from '@tinycld/books/shared/days'
import { MAX_ENTRY_LINES } from '@tinycld/books/shared/field-limits'
import * as messages from '@tinycld/books/shared/messages'
import { formatMinor, MAX_TOTAL } from '@tinycld/books/shared/money'
import { TRANSFER_ACCOUNT_TYPES } from '@tinycld/books/shared/transfer'
import { closeDateOf } from './close'
import { entryName } from './entry-name'
import { firstBadLine, firstBadOpeningLine, type LineKind, lineSums, transferLines } from './sql'

export type Entry = Rec<'books/journal_entries'>

const ENTRIES = 'books/journal_entries'
const line = (n: number) => ({ field: `lines.${n - 1}` })

/** A book has one opening entry that is not void, also as a draft. */
export async function checkOpening(tx: Tx, entry: Entry) {
    if (entry.origin !== 'opening_balance') return
    const own = [entry.id, ...(entry.replaces ? [entry.replaces] : [])]
    const [other] = await tx.find(ENTRIES, {
        where: {
            book: { _eq: entry.book },
            origin: { _eq: 'opening_balance' },
            status: { _neq: 'void' },
            id: { _nin: own },
        },
        fields: ['number', 'doc_type'],
        limit: 1,
    })
    if (other === undefined) return
    const name = other.number ? entryName(other) : messages.A_SAVED_DRAFT
    throw reject('opening_exists', messages.openingExistsMessage(name))
}

export function checkDate(day: string) {
    const problem = dayProblem(day)
    if (problem === null) return
    throw reject('post_date', messages.entryDateMessage(problem), { field: 'date' })
}

export async function checkAutoReverse(tx: Tx, entry: Entry) {
    const on = entry.auto_reverse_on
    if (!on) return
    const refuse = (message: string) =>
        reject('post_auto_reverse', message, { field: 'auto_reverse_on' })
    if (entry.reverses) throw refuse(messages.AUTO_REVERSE_OF_REVERSAL)
    const problem = dayProblem(on)
    if (problem !== null) throw refuse(messages.autoReverseDateMessage(problem))
    if (on <= entry.date) throw refuse(messages.AUTO_REVERSE_NOT_AFTER)
    const closeDate = await closeDateOf(tx, entry.book)
    if (closeDate !== null && on <= closeDate) {
        throw refuse(messages.autoReverseClosedMessage(closeDate))
    }
}

const LINE_MESSAGES: Record<LineKind, (n: number, name: string, currency: string) => string> = {
    negative: messages.lineNegativeMessage,
    both: messages.lineBothMessage,
    empty: messages.lineEmptyMessage,
    large: messages.lineLargeMessage,
    other_book: () => messages.OTHER_BOOK,
    no_account: messages.lineNoAccountMessage,
    inactive: messages.lineInactiveMessage,
    currency: (n, _name, currency) => messages.lineCurrencyMessage(n, currency),
}

/** The checks of all lines. The result says whether a line is on an income or expense account. */
export async function checkLines(tx: Tx, entry: Entry, currency: string) {
    // A reversal mirrors lines that were posted, so an account that is inactive now takes it
    const checked = {
        entry: entry.id,
        book: entry.book,
        currency,
        allowInactive: Boolean(entry.reverses),
    }
    const sums = await lineSums(tx, checked)
    if (sums.lines < 2) throw reject('post_lines', messages.TOO_FEW_LINES)
    if (sums.lines > MAX_ENTRY_LINES) {
        throw reject('post_lines', messages.tooManyLinesMessage(MAX_ENTRY_LINES))
    }
    if (sums.bad > 0) {
        const bad = await firstBadLine(tx, checked)
        if (bad === undefined) throw new Error('books found no line for its bad line')
        const message = LINE_MESSAGES[bad.kind](bad.n, bad.name ?? '', currency)
        throw reject('post_line', message, line(bad.n))
    }
    if (!sums.balanced) {
        const gap = BigInt(sums.debits) - BigInt(sums.credits)
        const message = messages.unbalancedMessage(
            formatMinor(sums.debits),
            formatMinor(sums.credits),
            formatMinor(gap < 0n ? -gap : gap)
        )
        throw reject('post_balance', message)
    }
    if (sums.tooLarge) {
        const total = formatMinor(sums.debits)
        const most = formatMinor(MAX_TOTAL)
        throw reject('post_total', messages.totalTooLargeMessage(total, most))
    }
    // The sum of the lines that were checked, at most MAX_TOTAL here, so the number is exact
    return {
        lines: sums.lines,
        total: Number(sums.debits),
        touchesProfitAndLoss: Boolean(sums.touchesProfitAndLoss),
    }
}

export async function checkOpeningLines(tx: Tx, entry: Entry) {
    if (entry.origin !== 'opening_balance') return
    const bad = await firstBadOpeningLine(tx, entry.id)
    if (bad === undefined) return
    const say =
        bad.kind === 'repeated'
            ? messages.openingRepeatedMessage
            : messages.openingProfitAndLossMessage
    throw reject('opening_line', say(bad.n, bad.name), line(bad.n))
}

/** A transfer is from the account of line 1 to the account of line 2. A reversal of one is the mirror. */
export async function checkTransfer(tx: Tx, entry: Entry) {
    if (entry.doc_type !== 'transfer' || entry.reverses) return
    const refuse = (message: string, n?: number) =>
        reject('transfer_shape', message, n === undefined ? {} : line(n))
    const [from, to, more] = await transferLines(tx, entry.id)
    if (from === undefined || to === undefined || more !== undefined) {
        throw refuse(messages.TRANSFER_TWO_LINES)
    }
    if (from.credit <= 0) throw refuse(messages.TRANSFER_FROM_CREDIT, 1)
    if (to.debit <= 0) throw refuse(messages.TRANSFER_TO_DEBIT, 2)
    if (from.account === to.account) throw refuse(messages.TRANSFER_SAME_ACCOUNT, 2)
    for (const [at, { type, name }] of [from, to].entries()) {
        if (TRANSFER_ACCOUNT_TYPES.includes(type)) continue
        throw refuse(messages.transferTypeMessage(at + 1, name), at + 1)
    }
    if (entry.auto_reverse_on) throw refuse(messages.TRANSFER_AUTO_REVERSE)
}

/** A correction replaces a posted entry of its own kind. */
export async function checkReplaced(tx: Tx, entry: Entry) {
    if (!entry.replaces) return
    const refuse = (message: string) => reject('correct_target', message, { field: 'replaces' })
    const target = await tx.get(ENTRIES, entry.replaces)
    if (target === null || target.book !== entry.book) throw refuse(messages.EDITED_MISSING)
    const name = entryName(target)
    if (target.status !== 'posted') {
        throw refuse(messages.editedStatusMessage(name, target.status))
    }
    if (target.origin === 'void_reversal') throw refuse(messages.editedVoidMessage(name))
    if (target.doc_type !== entry.doc_type) throw refuse(messages.CORRECTION_DOC_TYPE)
    if (target.origin === entry.origin) return
    const isOpening = [target.origin, entry.origin].includes('opening_balance')
    throw refuse(isOpening ? messages.CORRECTION_OPENING : messages.CORRECTION_ORIGIN)
}
