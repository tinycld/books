// What the search index of the journal adds to the save of a draft and to a post; the results are in
// docs/v1-measurements.md. It runs only with BOOKS_MEASURE=1. Two servers run side by side, one of them with the index
// removed from its database, and the calls alternate, so that the load of the machine is the same for both

import { loadavg } from 'node:os'
import { expect, test } from 'vitest'
import { type Draft, type Ledger, type LineOf, startLedger } from '../../tests/ledger-world'

const TIMED = 30
const WARM = 3
const LIMIT = 1.25

const DROP = [
    'DROP TRIGGER "_books_journal_entries:fts_ai"',
    'DROP TRIGGER "_books_journal_entries:fts_ad"',
    'DROP TRIGGER "_books_journal_entries:fts_au"',
    'DROP TABLE "_books_journal_entries:fts"',
]

async function side(indexed: boolean) {
    const ledger = await startLedger()
    if (!indexed) ledger.open(database => database.exec(DROP.join(';')))
    const accounts: string[] = []
    for (let at = 0; at < 50; at++) accounts.push(await ledger.account('bank'))
    return { ledger, accounts }
}

type Side = Awaited<ReturnType<typeof side>>

const linesOf = (accounts: readonly string[], count: number): LineOf[] =>
    Array.from({ length: count }, (_, at) => {
        const account = accounts[at % accounts.length] as string
        return at % 2 === 0 ? [account, 100, 0] : [account, 0, 100]
    })

const timed = async (run: () => Promise<unknown>) => {
    const started = performance.now()
    await run()
    return performance.now() - started
}

const middle = (times: number[]) => [...times].sort((a, b) => a - b)[times.length >> 1] as number

async function callsOf({ ledger, accounts }: Side, lines: number, at: number) {
    let made: Draft | undefined
    const save = await timed(async () => {
        made = await ledger.draft(linesOf(accounts, lines), {
            memo: `Office supplies for the month of May, order ${at}`,
        })
    })
    const post = await timed(() => (ledger as Ledger).post(made as Draft))
    return { save, post }
}

test.runIf(process.env.BOOKS_MEASURE === '1')(
    'the search index adds at most a quarter to a save and to a post',
    { timeout: 900_000 },
    async () => {
        const plain = await side(false)
        const indexed = await side(true)
        const over: string[] = []
        try {
            for (const lines of [2, 100, 1000]) {
                const times = {
                    plain: { save: [] as number[], post: [] as number[] },
                    indexed: { save: [] as number[], post: [] as number[] },
                }
                for (let at = 0; at < WARM + TIMED; at++) {
                    const order =
                        at % 2 === 0
                            ? (['plain', 'indexed'] as const)
                            : (['indexed', 'plain'] as const)
                    for (const name of order) {
                        const took = await callsOf(name === 'plain' ? plain : indexed, lines, at)
                        if (at < WARM) continue
                        times[name].save.push(took.save)
                        times[name].post.push(took.post)
                    }
                }
                for (const call of ['save', 'post'] as const) {
                    const without = middle(times.plain[call])
                    const withIndex = middle(times.indexed[call])
                    const ratio = withIndex / without
                    const text = `${call} of ${lines} lines: without ${without.toFixed(1)} ms, with ${withIndex.toFixed(1)} ms, ratio ${ratio.toFixed(2)}`
                    process.stdout.write(`${text}, load ${loadavg()[0]?.toFixed(1)}\n`)
                    if (ratio > LIMIT) over.push(text)
                }
            }
        } finally {
            await plain.ledger.stop()
            await indexed.ledger.stop()
        }
        expect(over).toEqual([])
    }
)
