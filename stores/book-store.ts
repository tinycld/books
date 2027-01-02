import { asyncStorage, create, persist } from '@tinycld/core/client/lib/store'
import { resetOnUserChange } from '@tinycld/core/client/lib/store-reset'

interface BookState {
    /** The slug of the book that was shown last: Books opens it. */
    lastSlug: string | null
    /** A book that this device made, and whose row is not here yet. */
    arrivingSlug: string | null
    /** The book whose delete is sent: its screens stay until the answer, though its row can be gone. */
    leavingSlug: string | null
    /** The books deleted here. A Back can still come to the address of one. */
    deletedSlugs: string[]
    /** The book of the report screen that had the focus last: each run of a report names it. */
    reportBook: { id: string; slug: string } | null
    setReportBook: (book: { id: string; slug: string }) => void
    show: (slug: string) => void
    arrive: (slug: string) => void
    leave: (slug: string | null) => void
    remove: (slug: string) => void
}

export const useBookStore = create<BookState>()(
    persist(
        set => ({
            lastSlug: null,
            arrivingSlug: null,
            leavingSlug: null,
            deletedSlugs: [],
            reportBook: null,
            setReportBook: reportBook => set({ reportBook }),
            // A book that shows is here, also when an earlier one of its slug was deleted
            show: slug =>
                set(state => ({
                    lastSlug: slug,
                    arrivingSlug: state.arrivingSlug === slug ? null : state.arrivingSlug,
                    deletedSlugs: state.deletedSlugs.filter(deleted => deleted !== slug),
                })),
            arrive: slug =>
                set(state => ({
                    arrivingSlug: slug,
                    deletedSlugs: state.deletedSlugs.filter(deleted => deleted !== slug),
                })),
            leave: leavingSlug => set({ leavingSlug }),
            remove: slug =>
                set(state => ({
                    leavingSlug: null,
                    deletedSlugs: [...state.deletedSlugs, slug],
                    lastSlug: state.lastSlug === slug ? null : state.lastSlug,
                })),
        }),
        {
            name: 'tinycld_books_book',
            storage: asyncStorage,
            partialize: state => ({ lastSlug: state.lastSlug }),
        }
    )
)
resetOnUserChange(useBookStore)
