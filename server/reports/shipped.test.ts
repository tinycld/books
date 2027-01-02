// The reports that come with books: the server makes them after a build. `server/reports/index.ts`

import { rows } from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { type Ledger, startLedger } from '../../tests/ledger-world'
import { reportCalls } from '../../tests/report-calls'

let ledger: Ledger

beforeAll(async () => {
    ledger = await startLedger()
})

afterAll(async () => {
    await ledger?.stop()
})

test('the General Ledger and the Balance Sheet come with books, published', async () => {
    const { fetch } = await reportCalls(ledger).session('owner')
    // The first read of the reports makes the shipped ones, where the build did not
    expect((await fetch('/api/core/reports/sources')).status).toBe(200)
    await ledger.server.jobs.idle()

    const owner = await ledger.person('owner')
    const shipped = (await rows(owner, 'core/reports'))
        .filter(report => String(report.shipped_key).startsWith('books.'))
        .map(({ shipped_key, title, published }) => ({ shipped_key, title, published }))
        .sort((a, b) => String(a.title).localeCompare(String(b.title)))

    expect(shipped).toEqual([
        { shipped_key: 'books.balance_sheet', title: 'Balance Sheet', published: true },
        { shipped_key: 'books.general_ledger', title: 'General Ledger', published: true },
    ])
})
