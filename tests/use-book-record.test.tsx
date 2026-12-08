// @vitest-environment happy-dom
import { BasicIndex, createCollection, localOnlyCollectionOptions } from '@tanstack/db'
import { renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { useBookRecord } from '../tinycld/books/hooks/useBookRecord'
import { FIXTURE_BOOK_ID } from '../tinycld/books/lib/fixture-book'
import { InTestBook } from './book-fixture'

type Row = { id: string; book: string; name: string }

// A row of the test book and a row of another book, both in the store, as a URL id or a
// start param can name either.
function rows() {
    return createCollection(
        localOnlyCollectionOptions({
            id: `book-record-${Math.random()}`,
            getKey: (row: Row) => row.id,
            initialData: [
                { id: 'ownrow000000001', book: FIXTURE_BOOK_ID, name: 'Own' },
                { id: 'otherrow0000001', book: 'otherbook000001', name: 'Other' },
            ],
            autoIndex: 'eager',
            defaultIndexType: BasicIndex,
        })
    )
}

function renderRecord(id: string) {
    const collection = rows()
    return renderHook(() => useBookRecord(collection, id), { wrapper: InTestBook })
}

describe('useBookRecord', () => {
    it('reads a record of the current book', async () => {
        const { result } = renderRecord('ownrow000000001')
        await waitFor(() => expect(result.current.record?.name).toBe('Own'))
    })

    it("reads another book's record as no record, so the screen shows not found", async () => {
        const { result } = renderRecord('otherrow0000001')
        await waitFor(() => expect(result.current.isLoading).toBe(false))
        expect(result.current.record).toBeUndefined()
    })

    it('reads nothing for an empty id', () => {
        const { result } = renderRecord('')
        expect(result.current).toEqual({ record: undefined, isLoading: false })
    })
})
