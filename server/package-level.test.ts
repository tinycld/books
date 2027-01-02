// A person with the level `none` in Books reads nothing of it, by the rule of each collection. The functions are in
// `ledger-access.test.ts`

import { newId, type Row } from '@ferrobase/client'
import { collection, defineSchema, text } from '@ferrobase/client/schema'
import { type Client, rows } from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'
import schema from '../schema'
import { mayReadPackage } from '../schema/package-level'
import { type Ledger, type LineOf, startLedger } from '../tests/ledger-world'
import type { PersonName } from './test-books'
import { writeMasters } from './test-masters'

const COLLECTIONS = Object.keys(schema.compiled.collections).sort()

const probe = defineSchema({
    probe: collection({
        fields: { name: text() },
        rules: { read: () => mayReadPackage('books') },
    }),
})
const TERM = probe.compiled.collections.probe?.rules.read

describe('the read rules', () => {
    // A later collection cannot forget the term. A collection with no read rule refuses each person
    test.each(COLLECTIONS)('%s: asks the level of the package', name => {
        const read = schema.compiled.collections[name]?.rules.read
        if (read === null) return
        expect(TERM).toBeDefined()
        expect(read).toHaveProperty('_and', expect.arrayContaining([TERM]))
    })
})

let ledger: Ledger
let lines: LineOf[] = []

beforeAll(async () => {
    ledger = await startLedger()
    const { server, books } = ledger
    lines = [
        [await ledger.account('bank'), 100, 0],
        [await ledger.account('bank'), 0, 100],
    ]
    // A row of each collection in `main`
    await writeMasters(server, books.main)
    await ledger.post(await ledger.draft(lines))
    const manager = await ledger.person('manager')
    await server.records.create('books/close_overrides', {
        book: books.main,
        user: manager.id,
        reason: 'A late bill',
        expires_at: Date.now() + 3_600_000,
    })
    await server.records.create('books/repair_runs', { book: books.main, state: 'done' })
})

afterAll(async () => {
    await ledger?.stop()
})

const setLevel = (user: string, access: string) =>
    ledger.server.records.create('core/org_pkg_access', { user, pkg: 'books', access })
const unsetLevel = (id: string) => ledger.server.records.delete('core/org_pkg_access', id)

// The row with no hook, so `book_access` stays as it was: the state before the rows follow, and the rule alone holds
function rawLevel(user: string, access: string) {
    const id = newId()
    ledger.raw(
        'INSERT INTO core_org_pkg_access (id, user, pkg, access) VALUES (?, ?, ?, ?)',
        id,
        user,
        'books',
        access
    )
    return () => ledger.raw('DELETE FROM core_org_pkg_access WHERE id = ?', id)
}

/** The ids that a person reads, of each collection. */
async function readAll(client: Client) {
    const found: Record<string, string[]> = {}
    for (const name of COLLECTIONS) {
        const all = await rows(client, `books/${name}`)
        found[name] = all.map(row => String(row.id)).sort()
    }
    return found
}

const nothing = Object.fromEntries(COLLECTIONS.map(name => [name, []]))

/** Resolves when the client is connected again. Call it before the change that ends the socket. */
const connectedAgain = ({ connection }: Client) =>
    new Promise<void>(resolve => {
        const end = connection.onReady?.(() => {
            end?.()
            resolve()
        })
    })

// A guest has no access to a package until a row gives it
async function guest() {
    const client = await ledger.person('guest')
    const level = await setLevel(client.id, 'full')
    await ledger.server.records.create('books/book_members', {
        book: ledger.books.main,
        user: client.id,
        role: 'admin',
    })
    return { client, level: level.id }
}

const PEOPLE_WITH_A_ROLE = ['reader', 'manager', 'books'] as const satisfies PersonName[]

describe('a person with the level none', () => {
    // The control of the whole: each collection has a row that some person reads
    test('each collection has a row for an admin of the book or of the books', async () => {
        const seen = await readAll(await ledger.person('books'))
        const manager = await readAll(await ledger.person('manager'))
        for (const name of COLLECTIONS) {
            expect([...(seen[name] ?? []), ...(manager[name] ?? [])], name).not.toEqual([])
        }
    })

    test.each(PEOPLE_WITH_A_ROLE)('%s reads nothing, and all again with no row', async name => {
        const client = await ledger.person(name)
        const before = await readAll(client)
        expect(before.books).not.toEqual([])
        const remove = rawLevel(client.id, 'none')
        try {
            expect(await readAll(client)).toEqual(nothing)
        } finally {
            remove()
        }
        expect(await readAll(client)).toEqual(before)
    })

    test('a guest reads nothing', async () => {
        const { client, level } = await guest()
        // The rows of the access can follow with a job
        await vi.waitFor(async () => expect((await readAll(client)).customers).not.toEqual([]))
        ledger.raw('UPDATE core_org_pkg_access SET access = ? WHERE id = ?', 'none', level)
        try {
            expect(await readAll(client)).toEqual(nothing)
        } finally {
            await unsetLevel(level)
        }
    })

    test('an open live query loses its rows, and gets them back', async () => {
        const client = await ledger.person('manager')
        const shown = COLLECTIONS.map(name => {
            const ids = new Set<string>()
            const end = client.connection.subscribe(
                `books/${name}`,
                { where: null },
                {
                    onSnapshot(found: Row[]) {
                        ids.clear()
                        for (const row of found) ids.add(String(row.id))
                    },
                    onDelta() {},
                    onInsert: row => ids.add(String(row.id)),
                    onUpdate() {},
                    onDelete: id => ids.delete(id),
                    onError(error) {
                        throw error
                    },
                }
            )
            return { name, ids, end }
        })
        const filled = () => shown.filter(({ ids }) => ids.size > 0).map(({ name }) => name)
        await vi.waitFor(async () => expect(filled()).toContain('journal_lines'))
        const before = filled()
        const level = await setLevel(client.id, 'none')
        await vi.waitFor(() => expect(filled()).toEqual([]), { timeout: 10_000 })
        await unsetLevel(level.id)
        await vi.waitFor(() => expect(filled()).toEqual(before), { timeout: 10_000 })
        for (const { end } of shown) end()
    })

    test('readonly reads as before', async () => {
        const client = await ledger.person('manager')
        const before = await readAll(client)
        const remove = rawLevel(client.id, 'readonly')
        try {
            expect(await readAll(client)).toEqual(before)
        } finally {
            remove()
        }
    })

    test.each(['owner', 'admin'] as const)('does not stop an %s', async role => {
        const owner = await ledger.person('owner')
        const user = (await ledger.person('keeper')).id
        const client = role === 'owner' ? owner : await ledger.person('keeper')
        if (role === 'admin') {
            // A change of a role ends the socket of the person. The client connects again after up to 1 s, and a read
            // waits for that: do not give the read a time limit of its own
            const again = connectedAgain(client)
            await ledger.server.records.update('users', user, { role })
            await again
        }
        try {
            // An after hook writes the rows of the access of the new role
            expect(await ledger.server.hooks.settled()).toEqual({
                afterFailed: 0,
                afterAttemptsFailed: 0,
            })
            // An owner and an admin read each book
            const before = await readAll(client)
            expect(before.books).toHaveLength(3)
            expect(before.customers).not.toEqual([])
            const remove = rawLevel(client.id, 'none')
            try {
                expect(await readAll(client)).toEqual(before)
            } finally {
                remove()
            }
        } finally {
            if (role === 'admin') {
                await ledger.server.records.update('users', user, { role: 'member' })
            }
        }
    })
})
