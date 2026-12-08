import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = join(__dirname, '../tinycld/books')
// The two files that spell the Books route prefix; everything else builds paths through them.
const ALLOWED = new Set(['lib/book-routes.ts', 'lib/book-slug.ts'])
// A quoted or template string that starts with books/, /books/ or /a/books/, and a regex
// literal that matches one. /api/books/, /p/books/ and @tinycld/books/ start otherwise.
const BARE = [/(['"`])(\/a)?\/?books\//, /\/\^?(\\\/)?(a\\\/)?books\\\//]

function sources(dir: string): string[] {
    return readdirSync(dir).flatMap(name => {
        const path = join(dir, name)
        if (statSync(path).isDirectory()) return sources(path)
        return /\.(ts|tsx)$/.test(name) ? [path] : []
    })
}

describe('Books paths', () => {
    it('go through the book helpers', () => {
        const offenders = sources(root).flatMap(path => {
            const file = relative(root, path)
            if (ALLOWED.has(file)) return []
            return readFileSync(path, 'utf8')
                .split('\n')
                .flatMap((line, i) =>
                    BARE.some(re => re.test(line)) ? [`${file}:${i + 1}: ${line.trim()}`] : []
                )
        })
        expect(offenders).toEqual([])
    })
})
