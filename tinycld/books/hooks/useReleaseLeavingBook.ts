import { useFocusEffect } from 'expo-router'
import { useCallback } from 'react'
import { useBookStore } from '../stores/book-store'

// D6: the move after a delete enters another book, and entering clears leavingSlug. When
// the person leaves Books while the delete is sent, no book is entered, and the mark would
// keep the deleted book's screens held on Books' stack. So the book's layout clears its own
// mark when it loses focus or unmounts. An effect, because it writes an external store.
export function useReleaseLeavingBook(slug: string) {
    useFocusEffect(
        useCallback(
            () => () => {
                const { leavingSlug, markLeaving } = useBookStore.getState()
                if (leavingSlug === slug) markLeaving(null)
            },
            [slug]
        )
    )
}
