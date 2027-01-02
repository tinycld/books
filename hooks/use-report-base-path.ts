import { useFocusEffect } from 'one'
import { useCallback } from 'react'
import { useBookStore } from '../stores/book-store'
import { useBook } from './use-book'

/**
 * For a screen of core's report view: the route of the reports of the shown book, or null before the runs name that
 * book. Core asks for the book with no hook, so a screen sets it when it gets the focus. A screen behind it, of another
 * book, then leaves the view, and no run names the wrong book.
 */
export function useReportBasePath() {
    const { id, slug } = useBook()
    const setReportBook = useBookStore(s => s.setReportBook)
    const isSet = useBookStore(s => s.reportBook?.id === id)
    useFocusEffect(useCallback(() => setReportBook({ id, slug }), [id, slug, setReportBook]))
    return isSet ? `books/${slug}/reports` : null
}
