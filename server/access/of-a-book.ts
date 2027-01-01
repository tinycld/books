// The collections with a relation to a book. Each one is in exactly one of the two lists: its rows go with the book, or
// they block its delete. `server/lifecycle.test.ts` fails for a collection that is in neither. No hook is registered
// here, so that the test can read the lists

import type { Tx } from 'ferrobase:server'

type DeleteRows = (db: Tx, book: string) => Promise<{ id: string }[]>

/**
 * The rows that each book can have from its start. One set statement deletes the rows of one collection, and gives
 * their ids. Raw SQL runs no hook and writes no log entry for a row. The cascade of the delete of the book would run
 * the hooks for each row, and a book with many rows is then past the 100 ms of the hooks of one collection. That is
 * safe here: the caller is verified as an admin of the books, each row goes with its book, no number of another record
 * comes from these rows, and the log gets one entry for the book
 */
export const ROWS_OF_A_BOOK = {
    book_access: (db, book) =>
        db.sql`DELETE FROM "books_book_access" WHERE "book" = ${book} RETURNING "id"`,
    book_members: (db, book) =>
        db.sql`DELETE FROM "books_book_members" WHERE "book" = ${book} RETURNING "id"`,
    close_overrides: (db, book) =>
        db.sql`DELETE FROM "books_close_overrides" WHERE "book" = ${book} RETURNING "id"`,
    doc_sequences: (db, book) =>
        db.sql`DELETE FROM "books_doc_sequences" WHERE "book" = ${book} RETURNING "id"`,
    settings: (db, book) =>
        db.sql`DELETE FROM "books_settings" WHERE "book" = ${book} RETURNING "id"`,
} satisfies Record<string, DeleteRows>

/** Whether the book has a record of one kind, with one static `EXISTS`. */
type HasRecords = (db: Tx, book: string) => Promise<boolean>

// Each area adds its collections of records here, by the name of the collection
export const RECORDS_OF_A_BOOK: Readonly<Record<string, HasRecords>> = {}
