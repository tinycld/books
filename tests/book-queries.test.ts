import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import * as zod from '@tinycld/core/types/pbZodSchema'
import { describe, expect, it } from 'vitest'

const root = join(__dirname, '../tinycld/books')

// books_foo_bar ↔ booksFooBarSchema
const camel = (name: string) => name.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase())
// The collections and views whose rows carry `book` (the generated zod schemas, so a new
// per-book collection is covered with no edit here).
const PER_BOOK = new Set(
    Object.entries(zod)
        .filter(
            ([key, schema]) =>
                key.startsWith('books') && 'shape' in schema && 'book' in schema.shape
        )
        .map(([key]) => key.replace(/Schema$/, ''))
)
const isPerBook = (collection: string) => PER_BOOK.has(camel(collection))

// Reads that span books on purpose, by file, with the reason. Keep it short.
// Only files with a live query over a per-book collection belong here (books_books has no
// book field, so useReadableBooks needs no entry; nor do the public token pages, whose
// books_invoice_public and books_estimate_public views carry no book).
const CROSS_BOOK_READS: Record<string, string> = {}

// Files whose useStore names its collection with an expression the scanner cannot read.
// Each read of such a store must still filter by the book, unless `readsBook` is false.
const DYNAMIC_STORES: Record<string, { reason: string; readsBook: boolean }> = {
    'hooks/useRouteRecordId.ts': {
        reason: 'a route resolves the number or code of the collection its screen names',
        readsBook: true,
    },
    'hooks/party-read.ts': { reason: 'one factory reads customers or vendors', readsBook: true },
    'hooks/useRecordHistory.ts': {
        reason: 'the header reads the audited record by id, and books_books (no book) is audited',
        readsBook: false,
    },
    'components/lists/DocumentPartyFilter.tsx': {
        reason: 'a list filters by its own party collection (customers or vendors)',
        readsBook: true,
    },
    'components/history/FieldValue.tsx': {
        reason: 'a changed relation field names the record of its target collection',
        readsBook: true,
    },
    'components/history/HistoryEvent.tsx': {
        reason: 'a line event reads the line collection of its record type',
        readsBook: true,
    },
    'forms/record-code-fields.tsx': {
        reason: 'the code field checks the collection of the record it edits',
        readsBook: true,
    },
}

// Files not yet converted (Task 9 lists them, Task 10 empties the list and deletes it).
const PENDING: ReadonlySet<string> = new Set([
    'components/banking/categorize/AddedResultLine.tsx',
    'components/bins/BinPicker.tsx',
    'components/customers/CustomerPicker.tsx',
    'components/customers/DeleteCustomerDialog.tsx',
    'components/entries/EntryRow.tsx',
    'components/history/FieldValue.tsx',
    'components/history/HistoryEvent.tsx',
    'components/history/SendEvent.tsx',
    'components/party/page/ContactPersonDialog.tsx',
    'components/products/ProductPicker.tsx',
    'forms/customer-fields.tsx',
    'forms/document-fields.tsx',
    'forms/document-line-cells.tsx',
    'forms/inventory-fields.tsx',
    'forms/purchase-line-cells.tsx',
    'forms/record-code-fields.tsx',
    'screens/[bookSlug]/entries/new.tsx',
])

const CALL = /\b(useLiveQuery|useMyLiveQuery|useLiveInfiniteQuery|queryOnce)\s*\(/g
const KEYED_CALLS = new Set(['useLiveQuery', 'useMyLiveQuery', 'useLiveInfiniteQuery'])
// A from or a join of one aliased source: `.from({ row: rowsCollection })`, `{ review }`.
const SOURCE =
    /(?<!Array)\.(from|join|innerJoin|leftJoin|rightJoin|fullJoin)\(\s*\{\s*(\w+)\s*(?::\s*([\w.]+))?\s*\}/g

function callText(source: string, start: number, open = '(', close = ')'): string {
    let depth = 0
    for (let i = source.indexOf(open, start); i >= 0 && i < source.length; i++) {
        if (source[i] === open) depth++
        if (source[i] === close && --depth === 0) return source.slice(start, i + 1)
    }
    return source.slice(start)
}

// The source with its comments made blank (lines kept), so a comment cannot name the book.
function withoutComments(source: string): string {
    let out = ''
    let quote = ''
    for (let i = 0; i < source.length; i++) {
        const c = source[i]
        if (quote) {
            out += c
            if (c === '\\') out += source[++i] ?? ''
            else if (c === quote) quote = ''
            continue
        }
        if (c === "'" || c === '"' || c === '`') {
            quote = c
            out += c
            continue
        }
        if (c === '/' && source[i + 1] === '/') {
            while (i < source.length && source[i] !== '\n') i++
            out += '\n'
            continue
        }
        if (c === '/' && source[i + 1] === '*') {
            const end = source.indexOf('*/', i + 2)
            const comment = source.slice(i, end < 0 ? source.length : end + 2)
            out += comment.replace(/[^\n]/g, ' ')
            i += comment.length - 1
            continue
        }
        out += c
    }
    return out
}

const DYNAMIC = Symbol('dynamic')
type Store = string | typeof DYNAMIC

// The collection of each store variable: a quoted name, or a same-file string const.
function storeNames(source: string): Map<string, Store> {
    const consts = new Map(
        [...source.matchAll(/const\s+(\w+)\s*=\s*'([a-z_]+)'/g)].map(m => [m[1], m[2]])
    )
    const names = new Map<string, Store>()
    for (const m of source.matchAll(/const\s*\[([^\]]+)\]\s*=\s*useStore\(([^)]*)\)/g)) {
        const vars = m[1]
            .split(',')
            .map(v => v.trim())
            .filter(Boolean)
        const args = m[2]
            .split(',')
            .map(a => a.trim())
            .filter(Boolean)
        for (const [i, v] of vars.entries()) {
            const arg = args[i] ?? ''
            const quoted = /^'([a-z_]+)'$/.exec(arg)?.[1]
            names.set(v, quoted ?? consts.get(arg) ?? DYNAMIC)
        }
    }
    return names
}

const lineOf = (source: string, index: number) => source.slice(0, index).split('\n').length

function offenders(file: string, raw: string): string[] {
    const source = withoutComments(raw)
    const names = storeNames(source)
    const dynamic = DYNAMIC_STORES[file]
    const found: string[] = []
    if ([...names.values()].includes(DYNAMIC) && !dynamic) {
        found.push(`${file} names a store by an expression; list it in DYNAMIC_STORES`)
    }
    // A source is per book when it names a per-book collection, a store the scanner cannot
    // name (unless its file says it reads none), or a parameter or member it cannot follow.
    // A local const is a subquery, whose own from is checked.
    const needsBook = (name: string) => {
        const store = names.get(name)
        if (store === DYNAMIC) return dynamic?.readsBook ?? true
        if (store !== undefined) return isPerBook(store)
        return !new RegExp(`(?:const|let)\\s+${name.replace('.', '\\.')}\\s*=`).test(source)
    }
    const reads = [...source.matchAll(SOURCE)].map(m => ({
        index: m.index ?? 0,
        alias: m[2],
        perBook: needsBook(m[3] ?? m[2]),
    }))
    // Each per-book from or join needs its own inBook on its alias.
    const byAlias = Map.groupBy(
        reads.filter(r => r.perBook),
        r => r.alias
    )
    for (const [alias, aliasReads] of byAlias) {
        const terms = source.match(new RegExp(`\\binBook\\(\\s*${alias}\\.book\\b`, 'g'))
        const count = terms?.length ?? 0
        if (count < aliasReads.length) {
            const lines = aliasReads.map(r => lineOf(source, r.index)).join(',')
            found.push(
                `${file}:${lines} ${aliasReads.length} per-book read(s) of ${alias} have ${count} inBook(${alias}.book)`
            )
        }
    }
    for (const m of source.matchAll(CALL)) {
        if (!KEYED_CALLS.has(m[1])) continue
        const text = callText(source, m.index ?? 0)
        const start = m.index ?? 0
        const readsBook =
            /\bbookId\b/.test(text) ||
            reads.some(r => r.perBook && r.index > start && r.index < start + text.length)
        if (readsBook && !/\bbookKey\(\s*[^'"`)\s]/.test(text)) {
            found.push(`${file}:${lineOf(source, start)} lacks bookKey(bookId, …)`)
        }
    }
    return found
}

// A query builder module takes its collections as arguments; each exported builder must
// take the book (its reads are checked by offenders, as unknown sources need inBook).
function builderOffenders(file: string, source: string): string[] {
    const starts = [...source.matchAll(/^export (?:function|const) (\w+)/gm)]
    return starts.flatMap((m, i) => {
        const body = source.slice(m.index ?? 0, starts[i + 1]?.index ?? source.length)
        if (!body.includes('.from(')) return []
        return /\bbookId: string\b/.test(body)
            ? []
            : [`${file} ${m[1]} lacks a bookId: string parameter`]
    })
}

function sources(dir: string): string[] {
    return readdirSync(dir).flatMap(name => {
        const path = join(dir, name)
        if (statSync(path).isDirectory()) return sources(path)
        return /\.(ts|tsx)$/.test(name) ? [path] : []
    })
}

describe('Books queries', () => {
    const all = sources(root).map(path => {
        const file = relative(root, path)
        const source = readFileSync(path, 'utf8')
        const builders = /^lib\/[\w-]+-query\.ts$/.test(file) ? builderOffenders(file, source) : []
        return { file, found: [...offenders(file, source), ...builders] }
    })
    it('name their book in the filter and the key', () => {
        const bad = all
            .filter(f => !CROSS_BOOK_READS[f.file] && !PENDING.has(f.file))
            .flatMap(f => f.found)
        expect(bad).toEqual([])
    })
    it('list no converted file as pending', () => {
        expect(
            all.filter(f => PENDING.has(f.file) && f.found.length === 0).map(f => f.file)
        ).toEqual([])
    })
    it('finds the per-book collections', () => {
        expect(isPerBook('books_vendors')).toBe(true)
        expect(isPerBook('books_access')).toBe(true)
        expect(isPerBook('books_books')).toBe(false)
    })
})

describe('Books queries scanner', () => {
    const hook = (body: string) => `
const VENDORS = 'books_vendors'
function useX() {
    const [vendors, users] = useStore('books_vendors', 'users')
    ${body}
}`
    const filtered = `useLiveQuery(q => q.from({ v: vendors }).where(({ v }) => inBook(v.book, bookId)), { queryKey: bookKey(bookId, 'v') })`

    it('passes a query that filters and keys by the book', () => {
        expect(offenders('x.ts', hook(filtered))).toEqual([])
    })
    it('flags a top-level read whose only inBook is in a subquery', () => {
        const source = hook(`useLiveQuery(q => q.from({ v: vendors }).select(({ v }) => ({
            other: materialize(q.from({ w: vendors }).where(({ w }) => inBook(w.book, bookId)).findOne()),
        })), { queryKey: bookKey(bookId, 'v') })`)
        expect(offenders('x.ts', source)).toEqual([
            'x.ts:5 1 per-book read(s) of v have 0 inBook(v.book)',
        ])
    })
    it('flags a subquery with no inBook of its own', () => {
        const source =
            hook(`useLiveQuery(q => q.from({ v: vendors }).where(({ v }) => inBook(v.book, bookId)).select(({ v }) => ({
            other: materialize(q.from({ v: vendors }).where(({ v }) => eq(v.id, 'x')).findOne()),
        })), { queryKey: bookKey(bookId, 'v') })`)
        expect(offenders('x.ts', source)).toEqual([
            'x.ts:5,6 2 per-book read(s) of v have 1 inBook(v.book)',
        ])
    })
    it('does not count an inBook in a comment', () => {
        const source = hook(`// inBook(v.book, bookId)
        useLiveQuery(q => q.from({ v: vendors }), { queryKey: bookKey(bookId, 'v') })`)
        expect(offenders('x.ts', source)).toEqual([
            'x.ts:6 1 per-book read(s) of v have 0 inBook(v.book)',
        ])
    })
    it('flags a key without the book', () => {
        const source = hook(filtered.replace('bookKey(bookId,', "bookKey('',"))
        expect(offenders('x.ts', source)).toEqual(['x.ts:5 lacks bookKey(bookId, …)'])
    })
    it('reads queryOnce and a store named by a const', () => {
        const source = `
const VENDORS = 'books_vendors'
function load() {
    const [vendors] = useStore(VENDORS)
    return queryOnce(q => q.from({ v: vendors }))
}`
        expect(offenders('x.ts', source)).toEqual([
            'x.ts:5 1 per-book read(s) of v have 0 inBook(v.book)',
        ])
    })
    it('passes a read of a collection with no book', () => {
        expect(offenders('x.ts', hook('useLiveQuery(q => q.from({ u: users }))'))).toEqual([])
    })
    it('flags a store named by an expression in a file not listed', () => {
        const source = 'const [rows] = useStore(name)\nqueryOnce(q => q.from({ r: rows }))'
        expect(offenders('x.ts', source)).toEqual([
            'x.ts names a store by an expression; list it in DYNAMIC_STORES',
            'x.ts:2 1 per-book read(s) of r have 0 inBook(r.book)',
        ])
    })
})
