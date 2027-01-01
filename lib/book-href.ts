import { packageHref } from '@tinycld/core/client/lib/org-routes'
import type { Href } from 'one'

export const booksHome = () => packageHref('books') as string

/** The address of a screen of a book: `bookHref('main', 'settings/access')`. */
export const bookHref = (slug: string, path: string): Href =>
    `${booksHome()}/${slug}/${path}` as Href
