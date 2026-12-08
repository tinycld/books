import { asyncStorage, create, persist } from '@tinycld/core/lib/store'

// The URL names the book a Books screen shows (screens/[bookSlug]). This keeps what the
// URL cannot: the book each user last opened on this device (keyed by user, because core's
// sign-out does not clear Zustand), and the current book's id for code that runs outside the
// Books routes and has no React context (core's report registry).
interface BookState {
    lastSlugByUser: Record<string, string>
    // With the user who entered it: core's sign-out keeps Zustand, so another user who signs
    // in on this device and opens the same book must still enter it (useEnterBook).
    current: { id: string; slug: string; userId: string } | null
    // False until the persisted last books are read from storage. A choice made before then
    // sees no last book, picks the oldest, and switches book once storage arrives.
    hasHydrated: boolean
    // Set by a search hit that opens in a book other than the one on screen, so the book it
    // enters says which book it is (useEnterBook). Entering a book clears it.
    openedFromSearch: boolean
    markOpenedFromSearch: () => void
    // The book on screen while its delete is sent: its screens stay up through the delete
    // and the move to another book (lib/book-route-state.ts holdLeavingBook), so the person
    // never sees the "cannot be opened" frame. Entering a book clears it.
    leavingSlug: string | null
    markLeaving: (slug: string | null) => void
    enter: (userId: string, book: { id: string; slug: string }) => void
}

export const useBookStore = create<BookState>()(
    persist(
        set => ({
            lastSlugByUser: {},
            current: null,
            hasHydrated: false,
            openedFromSearch: false,
            markOpenedFromSearch: () => set({ openedFromSearch: true }),
            leavingSlug: null,
            markLeaving: slug => set({ leavingSlug: slug }),
            enter: (userId, book) =>
                set(state => ({
                    current: { id: book.id, slug: book.slug, userId },
                    openedFromSearch: false,
                    leavingSlug: null,
                    lastSlugByUser: { ...state.lastSlugByUser, [userId]: book.slug },
                })),
        }),
        {
            name: 'tinycld_books_book',
            storage: asyncStorage,
            partialize: state => ({ lastSlugByUser: state.lastSlugByUser }),
            // Also runs after a failed read, so a broken storage cannot hold Books blank.
            onRehydrateStorage: () => () => useBookStore.setState({ hasHydrated: true }),
        }
    )
)
