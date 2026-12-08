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
    // The book a search hit opens in, set when it is not the book on screen, so that book
    // says which book it is when it is entered (useEnterBook). Entering a book clears it. A
    // hit into a book that cannot open leaves it set, but it can only match that book, so a
    // later switch to another book shows no false notice.
    searchTargetSlug: string | null
    markSearchTarget: (slug: string) => void
    // The book on screen while its delete is sent: its screens stay up through the delete
    // and the move to another book (lib/book-route-state.ts holdLeavingBook), so the person
    // never sees the "cannot be opened" frame. Entering a book, or the leaving book's layout
    // losing focus (hooks/useReleaseLeavingBook.ts), clears it.
    leavingSlug: string | null
    markLeaving: (slug: string | null) => void
    // The books each user deleted on this device in this session. A layout of one of them,
    // still on Books' outer stack or brought back by Back, goes to another book instead of
    // showing the "cannot be opened" frame (lib/book-route-state.ts deletedBookTarget). Keyed
    // by user: core's sign-out keeps Zustand, and another user's link to a new book that
    // reuses the slug must still show that frame.
    deletedSlugsByUser: Record<string, readonly string[]>
    markDeleted: (userId: string, slug: string) => void
    enter: (userId: string, book: { id: string; slug: string }) => void
}

export const useBookStore = create<BookState>()(
    persist(
        set => ({
            lastSlugByUser: {},
            current: null,
            hasHydrated: false,
            searchTargetSlug: null,
            markSearchTarget: slug => set({ searchTargetSlug: slug }),
            leavingSlug: null,
            markLeaving: slug => set({ leavingSlug: slug }),
            deletedSlugsByUser: {},
            markDeleted: (userId, slug) =>
                set(state => ({
                    deletedSlugsByUser: {
                        ...state.deletedSlugsByUser,
                        [userId]: [...(state.deletedSlugsByUser[userId] ?? []), slug],
                    },
                })),
            enter: (userId, book) =>
                set(state => ({
                    current: { id: book.id, slug: book.slug, userId },
                    searchTargetSlug: null,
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
