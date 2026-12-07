import { BookLoading, BooksLoadError, NoBooks } from '../components/book/BookFrames'
import { useLandingSlug } from '../hooks/useBookRoute'
import { useLandOnBook } from '../hooks/useStackScreens'

/**
 * The bare `/a/books` lands on the landing book's dashboard, from a focus effect
 * instead of a global `<Redirect>`: since expo-router 58 a router call is queued
 * and runs after the next effects, so a `<Redirect>` could land after the user had
 * already moved to another package and pull them back into Books. The move runs
 * only while the URL is still this one.
 *
 * A second navigation to `/a/books` while the first is still landing (a Books tap
 * during the post-login redirect) pushes this screen over the book that is already
 * there; it then pops back to that book, so the outer stack never holds two.
 */
export default function BooksIndex() {
    const landing = useLandingSlug()
    const slug = landing.kind === 'ready' ? landing.slug : null
    useLandOnBook(slug)
    return (
        <>
            <BookLoading isVisible={landing.kind === 'loading'} />
            <BooksLoadError isVisible={landing.kind === 'error'} />
            <NoBooks isVisible={landing.kind === 'ready' && !slug} />
        </>
    )
}
