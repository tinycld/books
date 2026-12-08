export type BooksLevel = 'none' | 'read_only' | 'bookkeeper' | 'admin'

export interface BooksAccessState {
    level: BooksLevel
    canRead: boolean
    canWrite: boolean
    isAdmin: boolean
    // False until the caller's books_access row has loaded. Until then the
    // level is 'none', so a screen never offers a write the server refuses.
    isReady: boolean
}

const LEVELS: readonly BooksLevel[] = ['none', 'read_only', 'bookkeeper', 'admin']

function toLevel(value: string | undefined): BooksLevel {
    return LEVELS.find(level => level === value) ?? 'none'
}

export function accessFromRow(
    row: { level?: string } | undefined,
    isReady: boolean
): BooksAccessState {
    const level = isReady ? toLevel(row?.level) : 'none'
    return {
        level,
        canRead: level !== 'none',
        canWrite: level === 'bookkeeper' || level === 'admin',
        isAdmin: level === 'admin',
        isReady,
    }
}

// The server's books_access view caps every level above read_only at read_only in an
// archived book (migration 2100000061). The book row changes in the store at once, the view
// only after its change signal, so the client applies the same cap and offers no write the
// server refuses. The view keeps is_admin, so the flags a caller adds from it (the book
// admin of P16) pass through unchanged.
export function capForArchived<A extends BooksAccessState>(access: A, archived: boolean): A {
    if (!archived || access.level === 'none' || access.level === 'read_only') return access
    return { ...access, level: 'read_only', canWrite: false, isAdmin: false }
}
