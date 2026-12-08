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
// Files not yet converted (Task 9 lists them, Task 10 empties the list and deletes it).
const PENDING: ReadonlySet<string> = new Set([
    'components/banking/categorize/AddedResultLine.tsx',
    'components/bins/BinPicker.tsx',
    'components/customers/CustomerPicker.tsx',
    'components/customers/DeleteCustomerDialog.tsx',
    'components/entries/EntryRow.tsx',
    'components/party/page/ContactPersonDialog.tsx',
    'components/products/ProductPicker.tsx',
    'forms/customer-fields.tsx',
    'forms/document-fields.tsx',
    'forms/inventory-fields.tsx',
    'screens/[bookSlug]/entries/new.tsx',
])

const CALL = /\b(useLiveQuery|useMyLiveQuery|useLiveInfiniteQuery)\s*\(/g

function callText(source: string, start: number, open = '(', close = ')'): string {
    let depth = 0
    for (let i = source.indexOf(open, start); i >= 0 && i < source.length; i++) {
        if (source[i] === open) depth++
        if (source[i] === close && --depth === 0) return source.slice(start, i + 1)
    }
    return source.slice(start)
}

// The functions of a file whose body names the book (a query builder the live query calls,
// such as the list rows a plain and a lined query share): a call to one names the book.
function bookBuilders(source: string): string[] {
    const declarations =
        /(?:function\s+(\w+)\s*(?:<[^(]*?>)?|const\s+(\w+)\s*=\s*(?:<[^(]*?>)?)\s*\(/g
    return [...source.matchAll(declarations)].flatMap(m => {
        const paramsStart = (m.index ?? 0) + m[0].length - 1
        const bodyStart = paramsStart + callText(source, paramsStart).length
        const body = callText(source, bodyStart, '{', '}')
        return body.includes('inBook(') ? [m[1] ?? m[2]] : []
    })
}

function storeNames(source: string): Map<string, string> {
    const names = new Map<string, string>()
    for (const m of source.matchAll(/const\s*\[([^\]]+)\]\s*=\s*useStore\(([^)]*)\)/g)) {
        const vars = m[1].split(',').map(v => v.trim())
        const cols = [...m[2].matchAll(/'([a-z_]+)'/g)].map(c => c[1])
        for (const [i, v] of vars.entries()) if (cols[i]) names.set(v, cols[i])
    }
    return names
}

function offenders(file: string, source: string): string[] {
    const names = storeNames(source)
    const builders = bookBuilders(source)
    return [...source.matchAll(CALL)].flatMap(m => {
        const text = callText(source, m.index ?? 0)
        const reads = [...text.matchAll(/\.from\(\{\s*\w+\s*:\s*(\w+)\s*\}\)/g)]
            .map(f => names.get(f[1]))
            .filter((c): c is string => !!c && isPerBook(c))
        if (reads.length === 0) return []
        const line = source.slice(0, m.index).split('\n').length
        const namesBook =
            text.includes('inBook(') || builders.some(name => text.includes(`${name}(`))
        const missing = [!namesBook && 'inBook', !text.includes('bookKey(') && 'bookKey'].filter(
            Boolean
        )
        return missing.length
            ? [`${file}:${line} ${reads.join(',')} lacks ${missing.join(' and ')}`]
            : []
    })
}

// A query builder module takes its collections as arguments, so the scanner above cannot
// name them; each exported builder must take the book and filter by it instead.
function builderOffenders(file: string, source: string): string[] {
    const starts = [...source.matchAll(/^export function (\w+)/gm)]
    return starts.flatMap((m, i) => {
        const body = source.slice(m.index ?? 0, starts[i + 1]?.index ?? source.length)
        if (!body.includes('.from(')) return []
        const missing = [
            !/\bbookId: string\b/.test(body) && 'a bookId: string parameter',
            !body.includes('inBook(') && 'inBook',
        ].filter(Boolean)
        return missing.length ? [`${file} ${m[1]} lacks ${missing.join(' and ')}`] : []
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
