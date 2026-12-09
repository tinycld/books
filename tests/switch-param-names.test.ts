import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isRecordIdName } from '~/tinycld/books/lib/switch-target'

// The book switcher drops every route param named like a record id (`id`, `…Id`) and keeps
// the others (lib/switch-target.ts). So a param that holds a record id of the book must be
// named like one, and a param named like one must hold one. These lists name the params
// that hold no record of the book, with the reason. Keep them short.

// Dynamic segments under screens/[bookSlug] that are the same in every book.
const BOOK_NEUTRAL_SEGMENTS: Record<string, string> = {
    section: 'a fixed Settings section',
    collection: 'the name of a table',
    report: 'a report row, which all books share',
}

// Query params that Books screens read and that are the same in every book.
const BOOK_NEUTRAL_QUERY: Record<string, string> = {
    tab: 'a tab of the page',
    type: 'the kind of a new product',
    low: 'the low-stock filter of the products list',
    source: 'the report source of a new report',
    fresh: 'a new key that starts a new form',
    edit: 'the edit mode of the page',
}

const books = join(__dirname, '../tinycld/books')
const screens = join(books, 'screens/[bookSlug]')

function files(dir: string): string[] {
    return readdirSync(dir).flatMap(name => {
        const path = join(dir, name)
        if (statSync(path).isDirectory()) return files(path)
        return /\.(ts|tsx)$/.test(name) ? [path] : []
    })
}

function dynamicSegments(): { file: string; name: string }[] {
    return files(screens).flatMap(path => {
        const file = relative(screens, path)
        return [...file.matchAll(/\[(?:\.\.\.)?(\w+)\]/g)].map(m => ({ file, name: m[1] }))
    })
}

// A search-params read the scanner reads: `useLocalSearchParams<{ a?: string; … }>()` or the
// same of useGlobalSearchParams, with one flat object literal as its type. Any other form (no
// type, a type alias, a nested object) hides its keys, so the scanner names it unread.
const READ = /\buse(?:Local|Global)SearchParams\b(<\{([^{}]*)\}>\(\))?/g

// The keys of each read in `source`; null for a read the scanner cannot read.
function readsOf(source: string): (string[] | null)[] {
    return [...source.matchAll(READ)]
        .filter(m => !/^\s*(import|export)\b/.test(lineAt(source, m.index ?? 0)))
        .map(m => (m[1] ? [...m[2].matchAll(/(\w+)\??\s*:/g)].map(key => key[1]) : null))
}

function reads(): { file: string; keys: string[] | null }[] {
    return files(books).flatMap(path => {
        const file = relative(books, path)
        return readsOf(readFileSync(path, 'utf8')).map(keys => ({ file, keys }))
    })
}

function lineAt(source: string, index: number): string {
    const start = source.lastIndexOf('\n', index) + 1
    const end = source.indexOf('\n', index)
    return source.slice(start, end === -1 ? undefined : end)
}

// The keys of each search-params read in the Books source.
function queryKeys(): { file: string; name: string }[] {
    return reads().flatMap(({ file, keys }) => (keys ?? []).map(name => ({ file, name })))
}

const segmentNames = new Set(dynamicSegments().map(segment => segment.name))

describe('Books route params', () => {
    it('name each dynamic segment like a record id, or list it as book-neutral', () => {
        const bad = dynamicSegments()
            .filter(({ name }) => !isRecordIdName(name) && !BOOK_NEUTRAL_SEGMENTS[name])
            .map(({ file, name }) => `${file}: [${name}]`)
        expect(bad).toEqual([])
    })

    it('name each query param like a record id, or list it as book-neutral', () => {
        const bad = queryKeys()
            .filter(({ file }) => !file.startsWith('public-screens/'))
            .filter(({ name }) => name !== 'bookSlug' && !segmentNames.has(name))
            .filter(({ name }) => !isRecordIdName(name) && !BOOK_NEUTRAL_QUERY[name])
            .map(({ file, name }) => `${file}: ?${name}=`)
        expect(bad).toEqual([])
    })

    it('read the search params only in a form the scanner can read', () => {
        const unread = reads()
            .filter(({ file }) => !file.startsWith('public-screens/'))
            .filter(({ keys }) => keys === null)
            .map(({ file }) => file)
        expect(unread).toEqual([])
    })

    it('reads an inline object type, and names any other form unread', () => {
        const source = [
            "import { useLocalSearchParams } from 'expo-router'",
            'const a = useLocalSearchParams<{ id: string; tab?: string }>()',
            'const b = useLocalSearchParams<Params>()',
            'const c = useLocalSearchParams()',
            'const d = useGlobalSearchParams<{ x: { y: string } }>()',
        ].join('\n')
        expect(readsOf(source)).toEqual([['id', 'tab'], null, null, null])
    })

    it('list no book-neutral name that reads as a record id', () => {
        const names = [...Object.keys(BOOK_NEUTRAL_SEGMENTS), ...Object.keys(BOOK_NEUTRAL_QUERY)]
        expect(names.filter(isRecordIdName)).toEqual([])
    })

    it('find the dynamic segments and the query params', () => {
        expect(segmentNames).toContain('id')
        expect(segmentNames).toContain('section')
        expect(queryKeys().map(key => key.name)).toContain('tab')
    })
})
