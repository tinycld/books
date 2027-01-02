import { usePackage } from '@ferrobase/client/react'
import { eq } from '@tanstack/db'
import { useLiveQuery } from '@tanstack/react-db'
import { useMemo } from 'react'
import { moneyOf } from '../lib/entry-money'
import schema from '../schema'
import { fiscalStartMonth } from '../shared/register'
import { useBook } from './use-book'

/** The currency of the book on screen, and its amounts. `isReady` is false until the setting is there. */
export function useBookCurrency() {
    const book = useBook()
    const settings = usePackage('books').collection(schema.settings)
    const { data, isReady } = useLiveQuery({
        queryKey: ['books-book-settings', book.id],
        query: q => q.from({ settings }).where(({ settings: row }) => eq(row.book, book.id)),
    })
    const currency = data?.[0]?.currency ?? 'USD'
    // One object for each currency: a form keeps it as a part of its rules
    const money = useMemo(() => moneyOf(currency), [currency])
    return { currency, money, isReady, startMonth: fiscalStartMonth(data?.[0]) }
}
