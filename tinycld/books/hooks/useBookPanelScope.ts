import { useAuth } from '@tinycld/core/lib/auth'
import { useForm, useWatch } from '@tinycld/core/ui/form'
import { scopeBook } from '../lib/book-routes'
import { useBookStore } from '../stores/book-store'
import { type ReadableBook, useReadableBooks } from './useReadableBooks'

function bookLabel(book: ReadableBook) {
    return book.archived ? `${book.name} (archived)` : book.name
}

// The book a Books panel in core Settings shows, and the picker that changes it. The pick is
// local to the panel: it never moves the user's current book.
export function useBookPanelScope() {
    const { books } = useReadableBooks()
    const { user } = useAuth()
    const hasHydrated = useBookStore(s => s.hasHydrated)
    const lastSlug = useBookStore(s => s.lastSlugByUser[user.id])
    const current = hasHydrated ? scopeBook(books, { lastSlug, pick: 'current' }) : null
    // No zod schema, on purpose: nothing is submitted or validated. The select only chooses
    // which book the panel below shows. keepDirtyValues keeps a pick when the default arrives.
    const { control } = useForm<{ slug: string }>({
        values: { slug: current?.slug ?? '' },
        resetOptions: { keepDirtyValues: true },
    })
    const slug = useWatch({ control, name: 'slug' })
    const book = books.find(candidate => candidate.slug === slug) ?? current
    const options = books.map(candidate => ({ value: candidate.slug, label: bookLabel(candidate) }))
    return { book, control, options, showsPicker: books.length >= 2 }
}
