// The month rows and the totals of the accounts, which a post writes with set SQL

import type { Row } from '@ferrobase/client'
import { untilPasses } from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { expectBalanced, type Ledger, startLedger } from '../tests/ledger-world'

const BALANCES = 'books/account_balances'

let ledger: Ledger

beforeAll(async () => {
    ledger = await startLedger()
})

afterAll(async () => {
    await ledger?.stop()
})

// The ids of the new rows come from SQL. A client must take them as it takes each other id
test('a raw insert with ids from SQL reaches a subscriber', async () => {
    const accounts = [
        await ledger.account('bank'),
        await ledger.account('bank'),
        await ledger.account('bank'),
    ] as const
    const inserted: Row[] = []
    const updated: Row[] = []
    const errors: unknown[] = []
    let isReady = false
    // No other test of this file made a month row yet
    const end = ledger.owner.connection.subscribe(
        BALANCES,
        { where: null },
        {
            onSnapshot: () => {
                isReady = true
            },
            onInsert: row => inserted.push(row as Row),
            onUpdate: row => updated.push(row as Row),
            onDelete: () => {},
            onDelta: () => {},
            onError: error => errors.push(error),
        }
    )
    await untilPasses(() => expect(isReady).toBe(true))

    const post = async () =>
        ledger.post(
            await ledger.draft([
                [accounts[0], 100, 0],
                [accounts[1], 50, 0],
                [accounts[2], 0, 150],
            ])
        )
    await post()
    await untilPasses(() => expect(inserted).toHaveLength(3))
    await post()
    await untilPasses(() => expect(updated).toHaveLength(3))
    end()

    expect(errors).toEqual([])
    for (const row of inserted) expect(row.id).toMatch(/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/)
    expect(new Set(inserted.map(row => row.id)).size).toBe(3)
    expect(updated.map(row => row.debit_total).sort()).toEqual([0, 100, 200])
    expectBalanced(ledger)
})
