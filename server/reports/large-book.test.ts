// The raw SQL of the large book, with few lines: a change of the schema breaks it here, and not only in the measure

import { afterAll, beforeAll, expect, test } from 'vitest'
import { expectCleanBooks, startWithDatabase } from '../../tests/ledger-world'
import { LARGE_ENV } from './large-book'

const LINES = 1000

let world: Awaited<ReturnType<typeof startWithDatabase>>

beforeAll(async () => {
    world = await startWithDatabase(undefined, undefined, `${LARGE_ENV}-${LINES}`)
})

afterAll(async () => {
    await world?.stop()
})

const raw = <T>(text: string) => world.open(database => database.prepare(text).all() as T[])

test('the seed of a large book writes the lines, and each book balances', async () => {
    const [found] = raw<{ lines: number }>(
        'SELECT count(*) AS lines FROM books_journal_lines WHERE posted = 1'
    )
    expect(found?.lines).toBe(LINES)
    await expectCleanBooks({ database: world.path, raw: raw as never })
})
