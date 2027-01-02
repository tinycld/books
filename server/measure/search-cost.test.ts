// What the search index of the journal adds to the save of a draft and to a post; the results are in
// docs/v1-measurements.md. It runs only with BOOKS_MEASURE=1 and with BOOKS_MEASURE_OLD: a directory with `app`, a copy
// of the workspace whose journal entries have no `search` (schema and migration), and `build`, the build of that copy.
// The two servers run side by side and the calls alternate, so that the load of the machine is the same for both

import { loadavg } from 'node:os'
import { join, resolve } from 'node:path'
import { startServer } from '@ferrobase/client/testing'
import { expect, test } from 'vitest'
import {
    type Draft,
    type Ledger,
    type LineOf,
    type StartServer,
    startLedger,
} from '../../tests/ledger-world'

const PAIRS = 30
const WARM = 3
const LIMIT = 1.25
const directory = process.env.BOOKS_MEASURE_OLD

function plainBuild(from: string): StartServer {
    const app = join(from, 'app')
    const prebuilt = join(from, 'build')
    const binary = resolve(import.meta.dirname, '../../../../../ferrobase/ferrobase')
    return (env, settings) => startServer({ app, env, binary, prebuilt, settings })
}

async function side(indexed: boolean, start?: StartServer) {
    const ledger = await startLedger(undefined, start)
    const found = ledger.open(database =>
        database
            .prepare(
                "SELECT count(*) AS n FROM sqlite_schema WHERE name LIKE '_books_journal_entries:fts%'"
            )
            .get()
    )
    // A side that is not what its name says would give a ratio of 1
    expect(Number(found?.n) > 0).toBe(indexed)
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

/** The value at a part of the way through the sorted values: 0.5 is the median. */
function quantile(found: readonly number[], part: number) {
    const sorted = [...found].sort((a, b) => a - b)
    const at = (sorted.length - 1) * part
    const below = sorted[Math.floor(at)] as number
    const above = sorted[Math.ceil(at)] as number
    return below + (above - below) * (at - Math.floor(at))
}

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

test.runIf(process.env.BOOKS_MEASURE === '1' && directory !== undefined)(
    'the search index adds at most a quarter to a save and to a post',
    { timeout: 900_000 },
    async () => {
        const plain = await side(false, plainBuild(directory as string))
        const indexed = await side(true)
        const over: string[] = []
        try {
            for (const lines of [2, 100, 1000]) {
                const times = {
                    plain: { save: [] as number[], post: [] as number[] },
                    indexed: { save: [] as number[], post: [] as number[] },
                }
                const before = loadavg()[0]?.toFixed(1)
                for (let at = 0; at < WARM + PAIRS; at++) {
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
                    const ratios = times.indexed[call].map(
                        (value, at) => value / (times.plain[call][at] as number)
                    )
                    const [low, middle, high] = [0.25, 0.5, 0.75].map(part =>
                        quantile(ratios, part)
                    ) as [number, number, number]
                    const without = quantile(times.plain[call], 0.5).toFixed(1)
                    const withIndex = quantile(times.indexed[call], 0.5).toFixed(1)
                    const text = `${call} of ${lines} lines, ${ratios.length} pairs: without ${without} ms, with ${withIndex} ms, ratio ${middle.toFixed(2)} (quartiles ${low.toFixed(2)} to ${high.toFixed(2)})`
                    process.stdout.write(`${text}, load ${before} to ${loadavg()[0]?.toFixed(1)}\n`)
                    if (middle > LIMIT) over.push(text)
                }
            }
        } finally {
            await plain.ledger.stop()
            await indexed.ledger.stop()
        }
        expect(over).toEqual([])
    }
)
