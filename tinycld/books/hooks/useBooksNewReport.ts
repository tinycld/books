import { useReportCatalog } from '@tinycld/core/reports/hooks/useReportCatalog'
import { router } from 'expo-router'
import { useState } from 'react'
import { BOOKS_NEW_REPORT_ROUTE, BOOKS_SOURCE_PREFIX } from '../lib/books-report-route'
import { useBookHref } from './useBookHref'
import { useBooksAccess } from './useBooksAccess'

// New report on the Books reports screen: core's source dialog, listing only the Books
// sources, then core's builder on the Books route of this book.
export function useBooksNewReport() {
    const { canRead } = useBooksAccess()
    const catalog = useReportCatalog()
    const bookHref = useBookHref()
    // A modal toggle no other component reads.
    const [isChoosing, setChoosing] = useState(false)
    const sources = catalog.sources.filter(source => source.key.startsWith(BOOKS_SOURCE_PREFIX))
    return {
        canCreate: canRead,
        isChoosing,
        sources,
        open: () => setChoosing(true),
        close: () => setChoosing(false),
        pick: (key: string) => {
            setChoosing(false)
            router.push(bookHref(BOOKS_NEW_REPORT_ROUTE, { source: key }))
        },
    }
}
