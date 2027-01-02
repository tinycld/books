// An entry that another person makes while a register is open. The app has no screen yet that makes an entry, so this is
// a client in Node that is signed in as the owner
import { randomUUID } from 'node:crypto'
import { expect, newUserId, ownerOf, type TestServer } from '@tinycld/core/e2e-helpers'
import { REGISTER_TODAY } from '../../shared/seed-data/register'
import { SOCKET_PROTOCOL } from './protocol'

/** One call of a function of the server on a socket of its own. */
function callAs(server: TestServer, token: string, name: string, args: unknown) {
    const socket = new WebSocket(`${server.url.replace(/^http/, 'ws')}/ws`)
    return new Promise<void>((resolve, reject) => {
        socket.addEventListener('open', () =>
            socket.send(JSON.stringify({ t: 'hello', protocol: SOCKET_PROTOCOL, token }))
        )
        socket.addEventListener('error', () => reject(new Error('the socket failed')))
        socket.addEventListener('message', event => {
            const answer = JSON.parse(String(event.data))
            if (answer.t === 'ready') {
                socket.send(JSON.stringify({ t: 'call', id: '1', name, args }))
            } else if (answer.t === 'callResult' && answer.ok) resolve()
            else if (answer.t === 'callResult' || answer.t === 'error') {
                reject(new Error(`the server refused: ${event.data}`))
            }
        })
    }).finally(() => socket.close())
}

/** A new customer on a line of a draft. */
export async function setCustomer(server: TestServer, lineId: string, name: string) {
    const line = await server.records.get('books/journal_lines', lineId)
    const entry = String(line?.entry)
    const stored = await server.records.get('books/journal_entries', entry)
    const auth = await ownerOf(server)
    const customer = newUserId()
    // raw write: no screen sets the customer of a line yet. A write of a line names the revision of its entry
    const response = await auth.fetch('/api/ferrobase/v1/records/write', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() },
        body: JSON.stringify({
            ops: [
                {
                    op: 'insert',
                    collection: 'books/customers',
                    row: { id: customer, book: line?.book, display_name: name },
                },
                { op: 'update', collection: 'books/journal_lines', id: lineId, set: { customer } },
                {
                    op: 'update',
                    collection: 'books/journal_entries',
                    id: entry,
                    set: { seen: stored?.revision },
                },
            ],
        }),
    })
    expect(response.status, await response.text()).toBe(200)
    return customer
}

export interface Posting {
    debit: string
    credit: string
    amount: number
    /** The day of the clock of the page when it is absent */
    date?: string
    memo?: string
}

/** A draft of another person. The returned calls post it and void it. */
export async function draftElsewhere(server: TestServer, posting: Posting) {
    const { debit, credit, amount, date = REGISTER_TODAY.slice(0, 10), memo = 'Live' } = posting
    const auth = await ownerOf(server)
    const book = String((await server.records.get('books/accounts', debit))?.book)
    const entry = newUserId()
    const line = (account: string, sides: { debit: number; credit: number }, position: number) => ({
        op: 'insert',
        collection: 'books/journal_lines',
        row: { id: newUserId(), book, entry, account, position, ...sides },
    })
    const row = { id: entry, book, date, doc_type: 'journal', origin: 'manual', memo }
    // raw write: no screen makes a journal entry yet
    const response = await auth.fetch('/api/ferrobase/v1/records/write', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() },
        body: JSON.stringify({
            ops: [
                { op: 'insert', collection: 'books/journal_entries', row },
                line(debit, { debit: amount, credit: 0 }, 1),
                line(credit, { debit: 0, credit: amount }, 2),
            ],
        }),
    })
    expect(response.status, await response.text()).toBe(200)
    const token = String(await auth.accessToken())
    return {
        post: async () => {
            const saved = await server.records.get('books/journal_entries', entry)
            await callAs(server, token, 'books.postEntry', {
                id: entry,
                revision: Number(saved?.revision),
            })
        },
        void: () => callAs(server, token, 'books.voidEntry', { id: entry }),
    }
}

/** A posted entry of another person. */
export async function postElsewhere(server: TestServer, posting: Posting) {
    const entry = await draftElsewhere(server, posting)
    await entry.post()
    return entry
}
