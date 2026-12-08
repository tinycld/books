import { useForm, useWatch } from '@tinycld/core/ui/form'
import { showsBookPicker } from '../lib/book-switcher'
import type { ReadableBook } from './useReadableBooks'
import { useScopedBook } from './useScopedBook'

function bookLabel(book: ReadableBook) {
    return book.archived ? `${book.name} (archived)` : book.name
}

// The book a Books panel in core Settings shows, and the picker that changes it. The pick is
// local to the panel: it never moves the user's current book.
export function useBookPanelScope() {
    const { book: current, books, isError } = useScopedBook({ pick: 'current' })
    // No zod schema, on purpose: nothing is submitted or validated. The select only chooses
    // which book the panel below shows. keepDirtyValues keeps a pick when the default arrives.
    const { control } = useForm<{ slug: string }>({
        values: { slug: current?.slug ?? '' },
        resetOptions: { keepDirtyValues: true },
    })
    const slug = useWatch({ control, name: 'slug' })
    const book = books.find(candidate => candidate.slug === slug) ?? current
    const options = books.map(candidate => ({ value: candidate.slug, label: bookLabel(candidate) }))
    return { book, isError, control, options, showsPicker: showsBookPicker(books.length) }
}
