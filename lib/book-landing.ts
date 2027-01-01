import { isUsableSlug } from '../shared/book-slug'

interface ListedBook {
    id: string
    slug: string
    name: string
    sort?: number | null
    archived?: boolean
}

const NO_SORT = Number.MAX_SAFE_INTEGER
const bySort = (a: ListedBook, b: ListedBook) => (a.sort ?? NO_SORT) - (b.sort ?? NO_SORT)

/** The order of the list and of the landing book: a new book comes last, and an id is newer than an older one. */
export function orderedBooks<T extends ListedBook>(books: readonly T[]): T[] {
    return [...books].sort((a, b) => bySort(a, b) || a.id.localeCompare(b.id))
}

/** The last shown book if the user reads it, else the first that is not archived, else the first. */
export function landingBook<T extends ListedBook>(
    books: readonly T[],
    last: string | null
): T | null {
    const shown = books.find(book => book.slug === last)
    return shown ?? books.find(book => !book.archived) ?? books[0] ?? null
}

export function switcherGroups<T extends ListedBook>(books: readonly T[]) {
    const sorted = [...books].sort((a, b) => bySort(a, b) || a.name.localeCompare(b.name))
    return {
        open: sorted.filter(book => !book.archived),
        archived: sorted.filter(book => book.archived),
    }
}

/**
 * A link such as `/books/invoices/new` names no book: the part after the start of Books is a word that no book can have
 * as its slug. It gives the address of the same screen in the book `slug`, or null for a link that stays as it is.
 */
export function bookPathRedirect(home: string, href: string, slug: string): string | null {
    if (!href.startsWith(`${home}/`)) return null
    const rest = href.slice(home.length + 1)
    const [first = ''] = rest.split(/[/?#]/, 1)
    if (first === '' || isUsableSlug(first)) return null
    return `${home}/${slug}/${rest}`
}
