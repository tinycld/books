import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { connect, type Row } from '@ferrobase/client'
import {
    type Client,
    rows,
    startCoreServer,
    type TestServer,
} from '@tinycld/core/server-test-helpers'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { SEED_BOOKS } from '../shared/seed-data/books'
import { OWNER } from './test-books'

const COLLABORATOR = 'collaborator@tinycld.org'

let server: TestServer
let owner: Client

async function signedIn(email: string): Promise<Client> {
    const { id, token } = await server.signInAs(email)
    const url = `${server.url.replace(/^http/, 'ws')}/ws`
    const connection = connect({ url, auth: () => token })
    await vi.waitFor(() => expect(connection.status()).toBe('open'), { timeout: 5_000 })
    return { id, connection }
}

const slugsOfAccess = (access: readonly Row[], books: readonly Row[], user: string) =>
    access
        .filter(row => row.user === user)
        .map(row => books.find(book => book.id === row.book)?.slug)
        .sort()

describe('the seed of the books', () => {
    beforeAll(async () => {
        server = await startCoreServer()
        owner = await signedIn(OWNER)
    })

    afterAll(async () => {
        owner.connection.close()
        await server.stop()
    })

    test('has its two books and not the first book of the server', async () => {
        const books = await rows(owner, 'books/books')
        expect(books.map(book => [book.slug, book.name]).sort()).toEqual(
            SEED_BOOKS.map(book => [book.slug, book.name]).sort()
        )
        const settings = await rows(owner, 'books/settings')
        expect(settings).toHaveLength(SEED_BOOKS.length)
    })

    test('gives the accounts of core their rows of the access', async () => {
        const books = await rows(owner, 'books/books')
        const collaborator = await signedIn(COLLABORATOR)
        const ownAccess = await rows(owner, 'books/book_access')
        const theirAccess = await rows(collaborator, 'books/book_access')
        collaborator.connection.close()

        expect(slugsOfAccess(ownAccess, books, owner.id)).toEqual(['main', 'second'])
        expect(slugsOfAccess(theirAccess, books, collaborator.id)).toEqual(['main'])
    })
})

const app = resolve(import.meta.dirname, '../../..')
const binary = process.env.FERROBASE_BIN ?? resolve(app, '../ferrobase/ferrobase')

describe('the command `ferrobase seed` with the books', () => {
    let data: string

    beforeEach(() => {
        data = mkdtempSync(join(tmpdir(), 'books-seed-'))
    })

    afterEach(() => {
        rmSync(data, { recursive: true, force: true })
    })

    const seed = (env: string) =>
        spawnSync(binary, ['seed', '--env', env, '--app', app, '--data', data], {
            encoding: 'utf8',
            env: { ...process.env, FERROBASE_HTTP_PUBLIC_URL: 'http://127.0.0.1' },
        })

    test('a second run keeps the next number of a document', () => {
        expect(seed('dev').status).toBe(0)
        const numbers = () => {
            const database = new DatabaseSync(join(data, 'db/data.sqlite'))
            try {
                database.exec('UPDATE books_doc_sequences SET next_number = next_number + 7')
                return database
                    .prepare('SELECT id, next_number FROM books_doc_sequences ORDER BY id')
                    .all()
            } finally {
                database.close()
            }
        }
        const before = numbers()
        expect(seed('dev').status).toBe(0)
        const database = new DatabaseSync(join(data, 'db/data.sqlite'), { readOnly: true })
        try {
            expect(
                database
                    .prepare('SELECT id, next_number FROM books_doc_sequences ORDER BY id')
                    .all()
            ).toEqual(before)
        } finally {
            database.close()
        }
    })

    test('the books of the access tests do not go into a database with other books', () => {
        expect(seed('dev').status).toBe(0)
        const { status, stderr } = seed('test-books-access')
        expect(status).not.toBe(0)
        expect(stderr).toContain('needs a database of its own')
    })

    // The id of a seeded row is of its environment, and a slug is unique
    test('a second run, and a run of another environment, keep one book for each slug', () => {
        for (const env of ['dev', 'dev', 'test', 'test', 'dev']) {
            const { status, stderr } = seed(env)
            expect(status, `${env}: ${stderr}`).toBe(0)
        }
        const database = new DatabaseSync(join(data, 'db/data.sqlite'), { readOnly: true })
        try {
            const books = database.prepare('SELECT slug FROM books_books ORDER BY slug').all()
            expect(books).toEqual(SEED_BOOKS.map(book => ({ slug: book.slug })))
        } finally {
            database.close()
        }
    })
})
