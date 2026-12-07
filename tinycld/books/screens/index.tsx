import { NoBooks } from '../components/book/BookFrames'
import { useLandingSlug } from '../hooks/useBookRoute'
import { useLandOnHref } from '../hooks/useStackScreens'
import { bookPath } from '../lib/book-routes'

/**
 * The bare `/a/books` lands on the landing book's dashboard. The move is a
 * replace from a focus effect instead of a global `<Redirect>`: since expo-router 58
 * a router call is queued and runs after the next effects, so a `<Redirect>`
 * could land after the user had already moved to another package and pull them
 * back into Books. useLandOnHref replaces only while the URL is still this one.
 */
export default function BooksIndex() {
    const { isReady, slug } = useLandingSlug()
    useLandOnHref(slug ? bookPath(slug, 'dashboard') : null)
    return <NoBooks isVisible={isReady && !slug} />
}
