import { asyncStorage, create, persist } from '@tinycld/core/lib/store'

// The URL names the book a Books screen shows (screens/[bookSlug]). This keeps what the
// URL cannot: the book each user last opened on this device (keyed by user, because core's
// sign-out does not clear Zustand), and the current book's id for code that runs outside the
// Books routes and has no React context (core's report registry).
interface BookState {
    lastSlugByUser: Record<string, string>
    current: { id: string; slug: string } | null
    // False until the persisted last books are read from storage. A choice made before then
    // sees no last book, picks the oldest, and switches book once storage arrives.
    hasHydrated: boolean
    enter: (userId: string, book: { id: string; slug: string }) => void
}

export const useBookStore = create<BookState>()(
    persist(
        set => ({
            lastSlugByUser: {},
            current: null,
            hasHydrated: false,
            enter: (userId, book) =>
                set(state => ({
                    current: { id: book.id, slug: book.slug },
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
