import { useUrl } from '@tinycld/core/lib/use-url'
import { BookLoading, BookMissing, BooksLoadError, NoBooks } from '../components/book/BookFrames'
import { useLandingSlug } from '../hooks/useBookRoute'
import { useLandOnHref } from '../hooks/useStackScreens'
import { legacyRedirect } from '../lib/book-routes'

// A slug-less link (the Books prefix, then `invoices/abc`) opens the same screen in the landing book.
// The catch-all also matches a book slug followed by a path no screen has; legacyRedirect
// gives null there, so it shows BookMissing and never puts a second slug in front.
export default function BooksLegacy() {
    const landing = useLandingSlug()
    const href = useUrl().href
    const isReady = landing.kind === 'ready'
    const slug = isReady ? landing.slug : null
    const target = slug ? legacyRedirect(href, slug) : null
    useLandOnHref(target)
    const isMissing = isReady && !!slug && target === null
    return (
        <>
            <BookLoading isVisible={landing.kind === 'loading'} />
            <BooksLoadError isVisible={landing.kind === 'error'} />
            <NoBooks isVisible={isReady && !slug} />
            <BookMissing isVisible={isMissing} />
        </>
    )
}
