// A transfer: a journal entry with two lines, from one account of the balance sheet to another, with numbers of its own

import type { Row } from '@ferrobase/client'
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest'
import { ACCOUNT_TYPES } from '../shared/account-types'
import { TRANSFER_ACCOUNT_TYPES } from '../shared/transfer'
import {
    ACCOUNTS,
    ENTRIES,
    expectCleanBooks,
    type Ledger,
    type LineOf,
    startLedger,
} from '../tests/ledger-world'
import { accountRow } from './test-ledger'

const TRANSFER = { doc_type: 'transfer' }

let ledger: Ledger
let checking = ''
let savings = ''

beforeAll(async () => {
    ledger = await startLedger()
    checking = await ledger.account('bank')
    savings = await ledger.account('bank')
})

afterEach(() => expectCleanBooks(ledger))

afterAll(async () => {
    await ledger?.stop()
})

const refused = (message: string, line?: number) => ({
    code: 'rejected',
    reason: 'transfer_shape',
    message,
    ...(line === undefined ? {} : { field: `lines.${line - 1}` }),
})

const notForTransfer = (line: number, account: string) =>
    refused(
        `Line ${line}: ${account} cannot be used in a transfer. Choose a bank, credit card, asset, liability or equity account.`,
        line
    )

const TWO_LINES =
    'A transfer has two lines: the account the money comes from and the account it goes to.'

/** Line 1 credits the account that the money leaves, line 2 debits the one that it enters. */
const move = (from: string, to: string, amount = 100): LineOf[] => [
    [from, 0, amount],
    [to, amount, 0],
]

const transfer = (lines = move(checking, savings), set: Row = {}) =>
    ledger.draft(lines, { ...TRANSFER, ...set })

const posted = async (lines = move(checking, savings), set: Row = {}) => {
    const draft = await transfer(lines, set)
    return { ...draft, ...(await ledger.post(draft)) }
}

const stored = async (id: string) => (await ledger.server.records.get(ENTRIES, id)) as Row

async function expectNoPost(draft: { id: string; revision: number }, refusal: object) {
    await expect(ledger.post(draft)).rejects.toMatchObject(refusal)
    expect(await stored(draft.id)).toMatchObject({ status: 'draft', number: null })
}

/** An account of a type that `ledger.account` has no short name for. */
const accountOf = (type: string, set: Row = {}) => {
    const detail_type = String(ACCOUNT_TYPES.find(each => each.key === type)?.detailTypes[0]?.key)
    return ledger.account('bank', { type, detail_type, ...set })
}

describe('a transfer', () => {
    test('has numbers of its own', async () => {
        const journal = await ledger.draft(move(savings, checking, 1000))
        await expect(ledger.post(journal)).resolves.toMatchObject({ number: '1' })

        await expect(posted(move(checking, savings, 2500))).resolves.toMatchObject({
            number: 'TR-1',
            sequence: 1,
            total: 2500,
        })
        await expect(posted()).resolves.toMatchObject({ number: 'TR-2', sequence: 2 })
    })

    test.each(TRANSFER_ACCOUNT_TYPES)('takes an account of the type %s', async type => {
        const from = await accountOf(type)
        await expect(posted(move(from, savings))).resolves.toMatchObject({ total: 100 })
    })

    test('has two lines', async () => {
        const card = await accountOf('credit_card')
        const three = await transfer([
            [checking, 0, 100],
            [savings, 50, 0],
            [card, 50, 0],
        ])
        await expectNoPost(three, refused(TWO_LINES))
    })

    test('takes the money out of the account of line 1', async () => {
        const draft = await transfer([
            [checking, 100, 0],
            [savings, 0, 100],
        ])
        await expectNoPost(
            draft,
            refused('Line 1: a transfer moves money out of this account, so it takes a credit.', 1)
        )
    })

    // Two lines at one position have the order of their ids
    test('reads its lines by position and then by id', async () => {
        const draft = await transfer()
        const [first, second] = [...draft.lines].sort()
        ledger.raw('UPDATE books_journal_lines SET position = 1 WHERE entry = ?', draft.id)
        const line = (id: string | undefined, account: string, debit: number, credit: number) =>
            ledger.raw(
                'UPDATE books_journal_lines SET account = ?, debit = ?, credit = ? WHERE id = ?',
                account,
                debit,
                credit,
                String(id)
            )
        line(first, savings, 100, 0)
        line(second, checking, 0, 100)
        await expectNoPost(
            draft,
            refused('Line 1: a transfer moves money out of this account, so it takes a credit.', 1)
        )
    })

    test('has two accounts', async () => {
        await expectNoPost(
            await transfer(move(checking, checking)),
            refused('Line 2: choose an account other than the one the money comes from.', 2)
        )
    })

    test('takes no income, expense, receivable or payable account', async () => {
        const rent = await ledger.account('expense', { name: 'Rent', name_key: ':rent' })
        await expectNoPost(await transfer(move(checking, rent)), notForTransfer(2, 'Rent'))
        for (const type of ['accounts_receivable', 'accounts_payable', 'income']) {
            const name = `No ${type}`
            const from = await accountOf(type, { name, name_key: `:${name}` })
            await expectNoPost(await transfer(move(from, savings)), notForTransfer(1, name))
        }
    })

    test('takes accounts of the currency of the book only', async () => {
        const { name, name_key, full_name, ...row } = accountRow(ledger.books.main)
        const euro = (
            await ledger.server.records.create(ACCOUNTS, {
                ...row,
                name: 'Euro',
                name_key: ':euro',
                full_name: 'Euro',
            })
        ).id
        ledger.raw(`UPDATE books_accounts SET currency = 'EUR' WHERE id = ?`, euro)
        await expectNoPost(await transfer(move(checking, euro)), {
            code: 'rejected',
            reason: 'post_line',
            message: 'Line 2: its currency does not match the entry (USD).',
        })
    })

    test('has no auto-reverse day', async () => {
        const draft = await transfer(move(checking, savings), { auto_reverse_on: '2030-06-10' })
        await expectNoPost(draft, refused('A transfer cannot reverse automatically.'))
    })

    test('is no opening entry', async () => {
        await expect(transfer(undefined, { origin: 'opening_balance' })).rejects.toMatchObject({
            code: 'rejected',
            reason: 'entry_start',
            message: 'An opening balance entry cannot be a transfer.',
        })
    })

    test('is voided with its mirror', async () => {
        const entry = await posted(move(checking, savings, 2500))
        const { reversal } = (await ledger.owner.connection.call('books.voidEntry', {
            id: entry.id,
        })) as { reversal: string }

        expect(await stored(entry.id)).toMatchObject({ status: 'void' })
        expect(await stored(reversal)).toMatchObject({
            status: 'posted',
            doc_type: 'transfer',
            origin: 'void_reversal',
            number: entry.number,
        })
    })

    test('keeps its number in a correction, which is a transfer too', async () => {
        const original = await posted()
        const correction = await posted(move(checking, savings, 3000), {
            replaces: original.id,
        })
        expect(correction).toMatchObject({ number: original.number, total: 3000 })
        expect(await stored(original.id)).toMatchObject({ status: 'void' })

        await expect(
            ledger.draft(move(checking, savings), { replaces: correction.id })
        ).rejects.toMatchObject({
            code: 'rejected',
            reason: 'correct_target',
            message: 'A correction must have the same document type as the entry it replaces.',
        })
    })
})
