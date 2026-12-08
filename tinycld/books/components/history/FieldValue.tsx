import { and, eq, inArray } from '@tanstack/db'
import { useLiveQuery } from '@tanstack/react-db'
import { useStore } from '@tinycld/core/lib/pocketbase'
import { useId } from 'react'
import { Text, View } from 'react-native'
import { useBookId } from '../../hooks/useBook'
import {
    type AuditField,
    type BookAuditedCollection,
    fieldValueText,
    isBookAuditedCollection,
    REMOVED_TEXT,
} from '../../lib/audit-fields'
import { recordTypeLabel } from '../../lib/audit-log'
import { bookKey, inBook } from '../../lib/book-query'
import { useReportHistoryRead } from '../../stores/history-reads-store'

const VALUE_CLASS = 'text-sm text-foreground'

// Collections whose records are named by their type and number ("Invoice 1001").
const NUMBERED = new Set([
    'books_invoices',
    'books_sales_receipts',
    'books_credit_memos',
    'books_refund_receipts',
    'books_estimates',
    'books_bills',
    'books_expenses',
    'books_vendor_credits',
    'books_journal_entries',
])

function textField(row: Record<string, unknown>, key: string): string {
    const value = row[key]
    return typeof value === 'string' ? value.trim() : ''
}

// A related record's current name, as the Books screens name it: an account "<number>
// <name>", a document or entry its type and number, a person or party its name.
function relatedRecordName(target: string, row: Record<string, unknown>): string {
    const name = textField(row, 'name')
    const number = textField(row, 'number')
    if (target === 'books_accounts') return number ? `${number} ${name}` : name
    if (NUMBERED.has(target)) {
        return number ? `${recordTypeLabel(target)} ${number}` : recordTypeLabel(target)
    }
    const named =
        textField(row, 'display_name') ||
        name ||
        textField(row, 'institution') ||
        textField(row, 'reason')
    return named || recordTypeLabel(target)
}

function relationIds(value: unknown): string[] {
    const list = Array.isArray(value) ? value : [value]
    return list.filter((item): item is string => typeof item === 'string' && item !== '')
}

// The stored ids in their stored order, each by its record's current name, or "Removed
// record" for one the read did not return (gone, or not readable).
function relationNames(target: string, ids: readonly string[], rows: Record<string, unknown>[]) {
    return ids
        .map(id => {
            const row = rows.find(record => record.id === id)
            return row ? relatedRecordName(target, row) : REMOVED_TEXT
        })
        .join(', ')
}

interface FieldValueProps {
    field: AuditField
    value: unknown
    currency: string
    // The history this value is shown in (historyKey): a failed read reports to it.
    history: string
}

// Core's users: the one relation target with no book.
function useUserRows(ids: string[]) {
    const [users] = useStore('users')
    const [only] = ids
    const read = useLiveQuery({
        query: query => {
            if (ids.length === 1 && only) {
                return query.from({ u: users }).where(({ u }) => eq(u.id, only))
            }
            return query.from({ u: users }).where(({ u }) => inArray(u.id, ids))
        },
        queryKey: ['books.history.relation', 'users', ...ids],
    })
    return { ...read, source: users }
}

// The current book's rows of an audited Books collection.
function useBookRows(target: BookAuditedCollection, ids: string[]) {
    const bookId = useBookId()
    const [records] = useStore(target)
    const [only] = ids
    const read = useLiveQuery({
        query: query => {
            if (ids.length === 1 && only) {
                return query
                    .from({ record: records })
                    .where(({ record }) => and(eq(record.id, only), inBook(record.book, bookId)))
            }
            return query
                .from({ record: records })
                .where(({ record }) => and(inArray(record.id, ids), inBook(record.book, bookId)))
        },
        queryKey: bookKey(bookId, 'books.history.relation', target, ...ids),
    })
    return { ...read, source: records }
}

type RowsRead = ReturnType<typeof useUserRows> | ReturnType<typeof useBookRows>

interface RelationTextProps extends FieldValueProps {
    target: string
    ids: readonly string[]
    rows: RowsRead
}

// A relation's value: its target's current name, read through its own live query, or
// "Removed record" once the read answers with no row (gone, or not readable) or fails. A
// failed read is reported to the history, whose Retry recovers it.
function RelationText({ field, value, currency, history, target, ids, rows }: RelationTextProps) {
    const read = useId()
    const { isReady, isError, collection, source } = rows
    const failed = isError && collection ? { query: collection, source } : null
    useReportHistoryRead(history, read, failed)
    if (!isReady && !isError) return <View className="h-4 w-24 rounded bg-muted" />
    const found: Record<string, unknown>[] = rows.data ?? []
    const relationName = isError ? null : relationNames(target, ids, found)
    const text = fieldValueText(field, value, { currency, relationName })
    return <Text className={VALUE_CLASS}>{text}</Text>
}

function UserRelationValue(props: FieldValueProps) {
    const ids = relationIds(props.value)
    const rows = useUserRows(ids)
    return <RelationText {...props} target="users" ids={ids} rows={rows} />
}

function BookRelationValue({
    target,
    ...props
}: FieldValueProps & { target: BookAuditedCollection }) {
    const ids = relationIds(props.value)
    const rows = useBookRows(target, ids)
    return <RelationText {...props} target={target} ids={ids} rows={rows} />
}

/** One value of an event's table in words (spec §3 Events). */
export function FieldValue({ field, value, currency, history }: FieldValueProps) {
    const isRelation = field.kind === 'relation' && relationIds(value).length > 0
    const props = { field, value, currency, history }
    if (isRelation && field.target === 'users') return <UserRelationValue {...props} />
    if (isRelation && field.target && isBookAuditedCollection(field.target)) {
        return <BookRelationValue {...props} target={field.target} />
    }
    if (isRelation) {
        // A target the history cannot read: the value names no record.
        const text = fieldValueText(field, value, { currency, relationName: null })
        return <Text className={VALUE_CLASS}>{text}</Text>
    }
    const text = fieldValueText(field, value, { currency })
    return <Text className={VALUE_CLASS}>{text}</Text>
}
