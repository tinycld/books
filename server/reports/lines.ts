// What a report of lines says about one line. The report starts at `books.journal_lines`

import { ENTRY_TYPE_LABELS } from '@tinycld/books/shared/entry-type-labels'
import { fld, lit, lookup, type Node, op, outer, rec } from './build'

/**
 * The label of the type of the entry: that of the document type, unless the entry is a reversal; "<label> of <number>"
 * for a reversal of an entry with a number; else the label of the origin.
 */
function entryTypeLabel(): Node {
    const origin = fld('entry', 'origin')
    const reversed = fld('entry', 'reverses', 'number')
    const reversals: readonly string[] = ENTRY_TYPE_LABELS.reversalOrigins
    const notReversal = op('not', op('in', origin, lit(reversals)))
    const ofDocTypes = Object.entries(ENTRY_TYPE_LABELS.docTypes).flatMap(([type, label]) => [
        op('and', op('eq', fld('entry', 'doc_type'), lit(type)), notReversal),
        lit(label),
    ])
    const ofOrigins = Object.entries(ENTRY_TYPE_LABELS.origins).flatMap(([key, label]) => [
        op('eq', origin, lit(key)),
        reversals.includes(key)
            ? op(
                  'if',
                  op('isEmpty', reversed),
                  lit(label),
                  op('concat', lit(`${label} of `), reversed)
              )
            : lit(label),
    ])
    return op('case', ...ofDocTypes, ...ofOrigins, lit(ENTRY_TYPE_LABELS.origins.manual))
}

export const lineType = entryTypeLabel()

/** The memo of the line, else that of the entry. */
export const lineDescription = op(
    'if',
    op('isEmpty', fld('memo')),
    fld('entry', 'memo'),
    fld('memo')
)

/** The other account of an entry with two lines, "-Split-" for an entry with more. */
export function lineSplit(): Node {
    const sameEntry = op('eq', fld('entry', 'id'), outer('entry', 'id'))
    const count = lookup('books.journal_lines', 'count', fld('id'), sameEntry)
    const other = lookup(
        'books.journal_lines',
        'min',
        fld('account', 'full_name'),
        sameEntry,
        op('ne', fld('id'), outer('id'))
    )
    return op(
        'case',
        op('eq', count, lit(2)),
        other,
        op('gt', count, lit(2)),
        lit('-Split-'),
        lit(null)
    )
}

/** The screen of the transaction of a line. Each entry opens on the screen of the entry, until the others are there. */
export const entryOpen = op('concat', lit('books/entries/'), fld('entry', 'id'))

/** "<number> <full name>" of the account of a group, or the full name alone. */
export const accountLabel = (group: string) =>
    op(
        'if',
        op('isEmpty', rec(group, 'number')),
        rec(group, 'full_name'),
        op('concat', rec(group, 'number'), lit(' '), rec(group, 'full_name'))
    )
