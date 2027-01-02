// `books.registerStart`: the sums that the running balance of a register starts from, for a caller who reads the book

import { newId } from '@ferrobase/client'
import { type Client, insert, testClients } from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import type { RegisterSums } from '../shared/register'
import { type Ledger, type LineOf, startLedger } from '../tests/ledger-world'

let ledger: Ledger
let clients: ReturnType<typeof testClients>
let other = ''

beforeAll(async () => {
    ledger = await startLedger()
    clients = testClients(ledger.server)
    other = await ledger.account('equity')
})

afterAll(async () => {
    clients?.close()
    await ledger?.stop()
})

const noAccess = {
    code: 'rejected',
    reason: 'book_no_access',
    message: 'You do not have access to this book.',
}

const start = async (account: string, range: { from: string; to: string }, by?: Client) =>
    (await (by ?? ledger.owner).connection.call('books.registerStart', {
        account,
        ...range,
    })) as RegisterSums

/** A posted entry on `date`: `amount` on the debit of the account, or on its credit when it is negative. */
async function post(account: string, date: string, amount: number) {
    const side = (of: string, value: number): LineOf =>
        value > 0 ? [of, value, 0] : [of, 0, -value]
    const draft = await ledger.draft([side(account, amount), side(other, -amount)], { date })
    await ledger.post(draft)
    return draft
}

const MAY = { from: '2030-05-01', to: '2030-05-20' }

describe('the sums of a register', () => {
    let account = ''

    beforeAll(async () => {
        account = await ledger.account('bank')
        for (const [date, amount] of [
            ['2029-12-31', 1],
            ['2030-04-30', 10],
            ['2030-05-01', 100],
            ['2030-05-10', 1_000],
            ['2030-05-10', 10_000],
            ['2030-05-20', -100_000],
            ['2030-05-21', 1_000_000],
        ] as const) {
            await post(account, date, amount)
        }
        // A draft counts in no sum
        await ledger.draft(
            [
                [account, 7, 0],
                [other, 0, 7],
            ],
            { date: '2030-05-05' }
        )
    })

    test('the opening and the ending balance of the range', async () => {
        expect(await start(account, MAY)).toEqual({ opening: '11', ending: '-88889' })
    })

    test('the first and the last day of the range are in it', async () => {
        const day = { from: '2030-05-10', to: '2030-05-10' }
        expect(await start(account, day)).toEqual({ opening: '111', ending: '11111' })
    })

    test('a parent counts its own lines only', async () => {
        const parent = await ledger.account('bank')
        const child = await ledger.account('bank', { parent })
        await post(parent, '2030-05-02', 5)
        await post(child, '2030-05-02', 500)
        expect((await start(parent, MAY)).ending).toBe('5')
    })

    test('an earlier post and an earlier void change the sums', async () => {
        const own = await ledger.account('bank')
        await post(own, '2030-05-15', 100)
        const earlier = await post(own, '2030-04-02', 40)
        expect(await start(own, MAY)).toEqual({ opening: '40', ending: '140' })
        await ledger.owner.connection.call('books.voidEntry', { id: earlier.id })
        // The reversal has the day of its original
        expect(await start(own, MAY)).toEqual({ opening: '0', ending: '100' })
    })

    test('an account with no line gives zero', async () => {
        const own = await ledger.account('bank')
        expect(await start(own, MAY)).toEqual({ opening: '0', ending: '0' })
    })

    test('a request that is not valid is refused', async () => {
        const call = (args: object) =>
            ledger.owner.connection.call('books.registerStart', args as never)
        for (const args of [
            { account, from: 'May', to: MAY.to },
            { account: 'x', ...MAY },
            { account, from: MAY.from, to: "' OR 1=1" },
        ]) {
            await expect(call(args)).rejects.toMatchObject({ reason: 'bad_arguments' })
        }
    })

    test('a reader reads them, and so does a guest who reads the book', async () => {
        const reader = await ledger.person('reader')
        expect((await start(account, MAY, reader)).opening).toBe('11')
        const guest = await clients.signIn('guest')
        await expect(start(account, MAY, guest)).rejects.toMatchObject(noAccess)
        await insert(await ledger.person('owner'), 'books/book_members', {
            id: newId(),
            book: ledger.books.main,
            user: guest.id,
            role: 'read_only',
        })
        expect((await start(account, MAY, guest)).opening).toBe('11')
    })

    test('a person with no access gets nothing', async () => {
        // The default level of the third book is none, and no person here is its member
        const hidden = await ledger.account('bank', {}, ledger.books.third)
        const stranger = await ledger.person('other')
        await expect(start(hidden, MAY, stranger)).rejects.toMatchObject(noAccess)
        await expect(start(newId(), MAY)).rejects.toMatchObject(noAccess)
        const reader = await ledger.person('reader')
        await ledger.server.records.create('core/org_pkg_access', {
            user: reader.id,
            pkg: 'books',
            access: 'none',
        })
        await expect(start(account, MAY, reader)).rejects.toMatchObject(noAccess)
    })

    // No screen asks for such a range. It is not refused: each sum is that of its own day
    test('a range that ends before it starts gives the sum at each of its days', async () => {
        expect(await start(account, { from: MAY.to, to: MAY.from })).toEqual({
            opening: '11111',
            ending: '111',
        })
    })

    test('a large sum keeps each cent', async () => {
        const own = await ledger.account('bank')
        for (let at = 0; at < 9; at++) await post(own, '2030-05-02', 1_000_000_000_000_000)
        await post(own, '2030-05-03', 1)
        expect((await start(own, MAY)).ending).toBe('9000000000000001')
    })
})
