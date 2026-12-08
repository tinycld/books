type SwitcherBook = { slug: string; name: string; archived: boolean; sort: number }

function bySortThenName(a: SwitcherBook, b: SwitcherBook): number {
    return a.sort - b.sort || a.name.localeCompare(b.name)
}

// The switcher lists the open books, then the archived ones under their own heading: an
// archived book is read only, and mixed in with the others it looks like a book to work in.
export function switcherGroups<B extends SwitcherBook>(
    books: readonly B[]
): { open: B[]; archived: B[] } {
    const sorted = [...books].sort(bySortThenName)
    return {
        open: sorted.filter(book => !book.archived),
        archived: sorted.filter(book => book.archived),
    }
}

// With one book there is nothing to switch to.
export function isSwitcherVisible(bookCount: number): boolean {
    return bookCount > 1
}

// A Books panel in core Settings has no book in its URL. With one book it shows that book,
// so a picker would offer no choice.
export function showsBookPicker(bookCount: number): boolean {
    return bookCount > 1
}
