import { LoadingState } from '@tinycld/core/client/components/LoadingState'
import { PageStack } from '@tinycld/core/client/components/PageStack'
import { PackageSidebar } from '@tinycld/core/client/components/workspace/PackageSidebar'
import { useLandingRedirect } from '@tinycld/core/client/lib/landing-redirect'
import { useUrl } from '@tinycld/core/client/lib/use-url'
import { type Href, useParams } from 'one'
import { useEffect, useRef } from 'react'
import { View } from 'react-native'
import {
    BookMissing,
    BooksLoadError,
    BooksReloadError,
    NoBooks,
} from '../../components/book/BookFrames'
import { BookScope } from '../../components/book/BookScope'
import { BookSidebar } from '../../components/book/BookSidebar'
import { type Book, useBooks } from '../../hooks/use-books'
import { booksHome } from '../../lib/book-href'
import { bookPathRedirect, landingBook } from '../../lib/book-landing'
import { isUsableSlug } from '../../shared/book-slug'
import { useBookStore } from '../../stores/book-store'

export { AppErrorBoundary as ErrorBoundary } from '@tinycld/core/client/components/AppErrorBoundary'

/**
 * A link with no slug, such as `settings` right below the start of Books: it opens the same screen in the current book.
 * The navigator below must be there at once: without it, `useUrl` gives `<name>?rest=…` and no query, and the screen is
 * lost.
 */
function SlugLessLink({ books }: { books: Book[] }) {
    const { pathname, href } = useUrl()
    const last = useBookStore(s => s.lastSlug)
    const book = landingBook(books, last)
    const target = book ? bookPathRedirect(booksHome(), String(href), book.slug) : null
    useLandingRedirect(pathname, target as Href | null)
    if (!book) return <NoBooks />
    return (
        <BookScope book={book}>
            <View className="flex-1">
                <PageStack />
            </View>
        </BookScope>
    )
}

/** The book on screen was deleted here: Books then opens another one. Only while the address is still of that book. */
function DeletedBook({ slug }: { slug: string }) {
    const { pathname } = useUrl()
    // Without a navigator below, the address can end at the slug
    const base = `${booksHome()}/${slug}`
    const isHere = pathname === base || pathname.startsWith(`${base}/`)
    useLandingRedirect(isHere ? pathname : '', isHere ? (booksHome() as Href) : null)
    return <LoadingState />
}

function useShownBook(slug: string, books: Book[]) {
    const found = books.find(book => book.slug === slug)
    const held = useRef<Book>(undefined)
    if (found) held.current = found
    const isLeaving = useBookStore(s => s.leavingSlug === slug)
    const isDeleted = useBookStore(s => s.deletedSlugs.includes(slug))
    const show = useBookStore(s => s.show)
    const isArriving = useBookStore(s => s.arrivingSlug === slug)
    const shownSlug = found?.slug
    useEffect(() => {
        if (shownSlug !== undefined) show(shownSlug)
    }, [shownSlug, show])

    const kept = held.current?.slug === slug ? held.current : undefined
    return {
        book: found ?? (isLeaving ? kept : undefined),
        isDeleted,
        isArriving,
    }
}

export default function BookLayout() {
    const { bookSlug = '' } = useParams<{ bookSlug: string }>()
    const { books, isReady, isError, retry } = useBooks()
    const { book, isDeleted, isArriving } = useShownBook(bookSlug, books)

    if (book) {
        return (
            <BookScope book={book}>
                <View className="flex-1" testID={`books-book-stack-${book.slug}`}>
                    <BooksReloadError isVisible={isError} onRetry={retry} />
                    <PackageSidebar sidebar={<BookSidebar />}>
                        <PageStack key={book.id} />
                    </PackageSidebar>
                </View>
            </BookScope>
        )
    }
    if (isError) return <BooksLoadError onRetry={retry} />
    if (!isReady) return <LoadingState />
    if (!isUsableSlug(bookSlug)) return <SlugLessLink books={books} />
    if (isDeleted) return <DeletedBook slug={bookSlug} />
    if (isArriving) return <LoadingState />
    return <BookMissing />
}
