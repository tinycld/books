import { connect, type Row } from '@ferrobase/client'
import {
    type Client,
    rows,
    startCoreServer,
    type TestServer,
} from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'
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
