// Many rows for a spec of paging or of a long entry. No screen makes them fast, so a client in Node writes them as the
// owner. The interaction under test goes through the screen
import { randomUUID } from 'node:crypto'
import { expect, newUserId, ownerOf, type TestServer } from '@tinycld/core/e2e-helpers'

type Page = Parameters<typeof import('./journal').openJournal>[0]

interface Op {
    op: 'insert'
    collection: string
    row: Record<string, string | number>
}

// An audited write has a limit of rows, and a large one does not finish in its time on a busy machine (gap G199)
const ROWS_OF_A_WRITE = 40

const chunksOf = (ops: Op[]) =>
    Array.from({ length: Math.ceil(ops.length / ROWS_OF_A_WRITE) }, (_, at) =>
        ops.slice(at * ROWS_OF_A_WRITE, (at + 1) * ROWS_OF_A_WRITE)
    )

/** One write after the other. `also` adds to each write after the first what the server asks of it. */
async function write(server: TestServer, ops: Op[], also: (write: number) => object[] = () => []) {
    const auth = await ownerOf(server)
    for (const [at, chunk] of chunksOf(ops).entries()) {
        const more = at === 0 ? [] : also(at)
        // raw write: a setup of many rows, which is not what the test covers
        const response = await auth.fetch('/api/ferrobase/v1/records/write', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() },
            body: JSON.stringify({ ops: [...chunk, ...more] }),
        })
        expect(response.status, await response.text()).toBe(200)
    }
}

/** Drafts with no lines, on the first day of the year. The entry 000 is the last one of that day in the list. */
export async function manyDrafts(server: TestServer, book: string, stamp: string, count: number) {
    const date = `${new Date().getUTCFullYear()}-01-01`
    // Entries of one day are in the order of their ids, the largest first
    const ids = Array.from({ length: count }, () => newUserId()).sort()
    await write(
        server,
        // The newest first: the entry 000 then comes last, and no list has it before the rows above it
        ids.toReversed().map((id, at) => ({
            op: 'insert',
            collection: 'books/journal_entries',
            row: {
                id,
                book,
                date,
                doc_type: 'journal',
                origin: 'manual',
                memo: `${stamp} ${String(count - 1 - at).padStart(3, '0')}`,
            },
        }))
    )
}

export interface LineSeed {
    book: string
    account: string
}

/**
 * A saved draft that balances, with `count` lines of 12.34, debit and credit in turn. `seeds` are two lines of a saved
 * entry: they say the book and the accounts.
 */
export async function longDraft(
    server: TestServer,
    seeds: readonly LineSeed[],
    memo: string,
    count: number
) {
    const [one, two] = seeds
    if (!one || !two) throw new Error('no saved line says the accounts')
    const entry = newUserId()
    const ids = Array.from({ length: count }, () => newUserId())
    const ops: Op[] = [
        {
            op: 'insert',
            collection: 'books/journal_entries',
            row: {
                id: entry,
                book: one.book,
                date: `${new Date().getUTCFullYear()}-01-01`,
                doc_type: 'journal',
                origin: 'manual',
                memo,
            },
        },
        ...ids.map((id, at): Op => {
            const isDebit = at % 2 === 0
            return {
                op: 'insert',
                collection: 'books/journal_lines',
                row: {
                    id,
                    entry,
                    book: one.book,
                    account: isDebit ? one.account : two.account,
                    debit: isDebit ? 1234 : 0,
                    credit: isDebit ? 0 : 1234,
                    position: at,
                    memo: `line ${at + 1}`,
                },
            }
        }),
    ]
    // A write of lines names the revision of their entry, and each write of lines adds one
    await write(server, ops, revision => [
        { op: 'update', collection: 'books/journal_entries', id: entry, set: { seen: revision } },
    ])
    /** The ids of the lines, in their order */
    return ids
}

/** Collects the lines that this page writes from now on, for `longDraft`. Call it before the save of an entry. */
export function writtenLines(page: Page) {
    const lines: (LineSeed & { id: string })[] = []
    page.on('websocket', socket => {
        socket.on('framesent', ({ payload }) => {
            const frame = JSON.parse(String(payload))
            if (frame.t !== 'write') return
            for (const op of frame.ops) {
                if (op.collection === 'books/journal_lines' && op.row) lines.push(op.row)
            }
        })
    })
    return lines
}
