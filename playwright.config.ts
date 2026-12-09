import path from 'node:path'
import { defineConfig } from '@playwright/test'
import appConfig from '@tinycld/core/playwright-config'

// Package-scoped Playwright: inherit the app shell's webServer + browser config,
// then point testDir at THIS package's tests/e2e through the app shell's
// node_modules symlink. Routing via node_modules (not this repo's real path)
// keeps node resolution walking up into the app shell's install, so
// @playwright/test and other deps resolve there — not from a (nonexistent)
// local node_modules.
// The @tinycld/books symlink lives in the workspace-root node_modules (deps
// hoist there in this layout). Routing testDir through it keeps node resolution
// walking up into the install where @playwright/test lives.
const WS_ROOT = path.resolve(import.meta.dirname, '..')
const TEST_DIR = path.join(WS_ROOT, 'node_modules', '@tinycld', 'books', 'tests', 'e2e')

// The Purchase lines setting is one value on the shared e2e database. The bill and the
// expense tests that change it run first, in their own project, so no form test that
// needs both line tables runs while another worker has the setting changed. The project
// runs on one worker: its tests are in two files (bill-form, expense-form), and two
// workers would run them side by side, each changing the setting under the other's form.
const PURCHASE_LINES_SETTING = /: (bill|purchase) lines setting/

// The collaborator's Books level is one row of the shared e2e database too. A test that
// changes it, or signs in as the collaborator and expects a level, ends its title in
// "(collaborator level)" and runs here, on one worker, before the rest: a test signed in as
// the collaborator while another worker sets them to None would fail at random. Both setup
// projects save the one shared books_settings row, so this one waits for the other.
const COLLABORATOR_LEVEL = /\(collaborator level\)/

// The costing method is one value of the shared books_settings row too. The inventory
// test that changes it saves the row two times, the second to put the stored method back;
// a books-settings.spec.ts setup wizard that finishes between the two saves writes the
// method it read at open, and the second save finds nothing to save. So that test runs
// here, on one worker, after the other setup projects (each saves the same row) and before
// the rest.
const COSTING_METHOD_SETTING = /: costing method setting/

// The book logo is on the shared books_settings row too, and the public estimate and
// invoice pages and the PDFs draw it: a test on another worker that expects no logo would
// see the one the logo test uploads. So that test runs here, on one worker, after the other
// setup projects (each saves the same row) and before the rest, and removes its logo.
const BOOK_LOGO_SETTING = /: book logo setting/

// The lifecycle tests create, archive and delete books. A third book, even for a moment,
// changes what other specs see (the book switcher, the core Settings book picker, search
// meta), so these tests run here, on one worker, after every other Books test. The project
// is the teardown of the first setup project, which every other project depends on, so
// Playwright starts it after all of them finish. It is not a dependent of `books`: a run
// that names a lifecycle file would then run every `books` test, whatever files it names
// (Playwright does not filter a dependency project by the files on the command line).
const BOOK_LIFECYCLE = /books-lifecycle\.spec\.ts$/

export default defineConfig({
    ...appConfig,
    testDir: TEST_DIR,
    projects: [
        {
            name: 'purchase-lines-setting',
            grep: PURCHASE_LINES_SETTING,
            workers: 1,
            teardown: 'book-lifecycle',
        },
        {
            name: 'books-access-level',
            grep: COLLABORATOR_LEVEL,
            workers: 1,
            dependencies: ['purchase-lines-setting'],
        },
        {
            name: 'costing-method-setting',
            grep: COSTING_METHOD_SETTING,
            workers: 1,
            dependencies: ['books-access-level'],
        },
        {
            name: 'book-logo-setting',
            grep: BOOK_LOGO_SETTING,
            workers: 1,
            dependencies: ['costing-method-setting'],
        },
        {
            name: 'books',
            testIgnore: BOOK_LIFECYCLE,
            grepInvert: [
                PURCHASE_LINES_SETTING,
                COLLABORATOR_LEVEL,
                COSTING_METHOD_SETTING,
                BOOK_LOGO_SETTING,
            ],
            dependencies: [
                'purchase-lines-setting',
                'books-access-level',
                'costing-method-setting',
                'book-logo-setting',
            ],
        },
        {
            name: 'book-lifecycle',
            testMatch: BOOK_LIFECYCLE,
            workers: 1,
        },
    ],
})
