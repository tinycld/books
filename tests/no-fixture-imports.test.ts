import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// A fixture module builds sample books when it loads and throws when its sample data does
// not add up. A screen that imports one, even for a single label, loads the whole chain of
// fixtures behind it and runs those checks in the app. Labels, report keys and types that
// a screen and a fixture share live in a production module, and the fixture imports them
// from there.
const SOURCE_DIR = resolve(__dirname, '../tinycld/books')

// The seed writes the fixtures' sample books, so it and its files helper read them.
const MAY_IMPORT_FIXTURES = new Set(['seed.ts', 'lib/attachment-seed-files.ts'])

const FIXTURE_IMPORT = /\bfrom\s+'[^']*-fixture'/

function sourceFiles(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
        const path = join(dir, entry.name)
        if (entry.isDirectory()) return sourceFiles(path)
        return /\.tsx?$/.test(entry.name) ? [path] : []
    })
}

function isFixture(path: string) {
    return /-fixture\.tsx?$/.test(path)
}

describe('fixture modules', () => {
    it('are imported by no production module', () => {
        const importers = sourceFiles(SOURCE_DIR)
            .map(path => relative(SOURCE_DIR, path))
            .filter(path => !isFixture(path) && !MAY_IMPORT_FIXTURES.has(path))
            .filter(path => FIXTURE_IMPORT.test(readFileSync(join(SOURCE_DIR, path), 'utf8')))
        expect(importers).toEqual([])
    })

    it('are found by the scan, so an empty answer is not an empty scan', () => {
        const files = sourceFiles(SOURCE_DIR).map(path => relative(SOURCE_DIR, path))
        expect(files.filter(isFixture).length).toBeGreaterThan(0)
        expect(files).toContain('seed.ts')
    })
})
