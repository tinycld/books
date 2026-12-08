// Shared setup for the account form and panel tests. The mocked
// `@tinycld/core/lib/pocketbase` module in each test file serves `useStore`
// from this registry, so every hook and component under test is the real one
// and reads and writes real TanStack DB local-only collections.
import {
    BasicIndex,
    createCollection,
    createTransaction,
    extractSimpleComparisons,
    localOnlyCollectionOptions,
    type OperationType,
    type SimpleComparison,
} from '@tanstack/db'
import {
    defaultDefinitionFor,
    type FormHostDefInput,
    hostDefSchema,
} from '@tinycld/core/lib/forms/host'
import type {
    BooksBillPaymentLines,
    BooksBillPayments,
    BooksCashBasisLines,
    BooksCashBasisTaxLines,
    BooksPaymentApplications,
    BooksPayments,
    Forms,
    OrgPkgAccess,
} from '@tinycld/core/types/pbSchema'
import { ACCOUNTS, BALANCES } from '../tinycld/books/lib/chart-of-accounts-fixture'
import { FIXTURE_BOOK, FIXTURE_BOOK_ID } from '../tinycld/books/lib/fixture-book'
import type {
    BooksAccess,
    BooksAccountBalances,
    BooksAccounts,
    BooksAdmins,
    BooksAttachments,
    BooksBankCategorizations,
    BooksBankConnections,
    BooksBankFiles,
    BooksBankImports,
    BooksBankMatches,
    BooksBankMatchLines,
    BooksBankMatchSuggestions,
    BooksBankTransactions,
    BooksBillLines,
    BooksBookMembers,
    BooksBooks,
    BooksCloseOverrides,
    BooksCustomers,
    BooksDocSequences,
    BooksExpenseLines,
    BooksExpenses,
    BooksJournalEntries,
    BooksJournalLines,
    BooksReconciledLines,
    BooksReconcileLines,
    BooksReconciliationLines,
    BooksReconciliations,
    BooksSettings,
    BooksTaxAgencies,
    BooksTaxRates,
    BooksVendors,
} from '../tinycld/books/types'
import { refusedLoad } from './silence-log'

export const ME = 'u1'

type Level = 'read_only' | 'bookkeeper' | 'admin'

const state = {
    registry: {} as Record<string, unknown>,
    refusal: null as unknown,
    gate: null as Promise<void> | null,
    // Refuses only the writes that touch these account ids.
    refusalFor: {} as Record<string, unknown>,
    // Ids of every account write that reached the server handler, in order.
    entered: [] as string[],
    // Writes inside refuseSharedWrite now, so refuseAfter can refuse a parallel use.
    sharedInFlight: 0,
    // Bumped by each seedBooks, so a write held by an earlier test that settles later
    // does not change this test's in-flight count.
    seedGeneration: 0,
    // Refuses every write after the first `after` ones that reached the handler.
    refuseAfter: null as { after: number; error: unknown } | null,
    // Refuses every settings write with this error.
    refuseSettings: null as unknown,
    // Refuses every settings write after the first `after` ones that reached the handler.
    refuseSettingsAfter: null as { after: number; error: unknown } | null,
    // Refuses every doc sequence write with this error.
    refuseSequences: null as unknown,
    // Refuses every close override write with this error.
    refuseOverrides: null as unknown,
    // Ids of every close override delete that reached the handler.
    overrideDeletes: [] as string[],
    settingsEntered: 0,
    // Refuses every org_pkg_access or books_admins write after the first `after` ones that reached a handler.
    refuseAccess: null as { after: number; error: unknown } | null,
    accessEntered: 0,
    accessInFlight: 0,
    accessMaxInFlight: 0,
    // Releases the core and admin reads held by holdCoreRead / holdAdminRead.
    releaseReads: [] as (() => void)[],
    // Releases the accounts read held by holdAccountsRead.
    releaseAccounts: [] as (() => void)[],
    // Makes books_access.reload() wait until released.
    reloadGate: null as Promise<void> | null,
    // Makes books_access.reload() reject with this error.
    reloadError: null as unknown,
    // Every write that reached a handler, in order: `account:<id>`, `settings:<id>` or `sequence:<id>`.
    log: [] as string[],
    // Writes waiting for `stepWrites().next()`; null when writes are not stepped.
    steps: null as (() => void)[] | null,
    // Refuses only the write at this position in `entered`, once, so a later write passes.
    refuseAt: [] as { at: number; error: unknown }[],
    // Names passed to useStore, in order, so a test can see which collections a hook reads.
    requested: [] as string[],
    // Names of the seeded collections that received cleanup(), in order.
    cleanups: [] as string[],
    // Runs one time, right after the next batch lands and before its caller goes on.
    afterBatch: null as (() => Promise<void>) | null,
    // Puts the settings source seeded with `settingsFailsLater` in error.
    failSettingsRead: () => {},
}

// The seeded collections that received cleanup() since the last seed, in order, so a retry
// test can prove that no source was cleaned.
export function cleanups() {
    return [...state.cleanups]
}

export function requestedStores() {
    return [...state.requested]
}

export function writeLog() {
    return [...state.log]
}

// Forgets the writes seen so far, so a position given to `refuseAfter` counts
// only the writes a test makes after its own setup (seeding, emptying the chart).
export function resetWriteCounts() {
    state.entered = []
    state.log = []
}

// Lets the next `after` settings writes through and refuses each later one, so a
// test can refuse only the closing write.
export function refuseSettingsAfterNow(after: number, error: unknown) {
    state.settingsEntered = 0
    state.refuseSettingsAfter = { after, error }
}

// Lets the next `after` account writes through and refuses each later one. Unlike
// the `refuseAfter` seed option, the count starts now, so it ignores the writes
// a test made while setting up.
// A refusal by position suits sequential writes only: when writes run in parallel,
// which of them is "after" the count depends on timing. So while this refusal (or the
// seed option's, or refuseAfterMore's) is set, a write that starts while another is
// still in flight throws instead. To refuse some of a parallel batch, refuse chosen
// rows (the `refusalFor` seed option).
export function refuseAfterNow(after: number, error: unknown) {
    resetWriteCounts()
    state.refuseAfter = { after, error }
}

// Makes every account and settings write wait until `next()` lets exactly one
// continue, so a test can look at the world between any two writes.
export function stepWrites() {
    const waiting: (() => void)[] = []
    state.steps = waiting
    return {
        next: () => waiting.shift()?.(),
        stop: () => {
            state.steps = null
            for (const resume of waiting.splice(0)) resume()
        },
    }
}

async function waitForStep() {
    const steps = state.steps
    if (steps) await new Promise<void>(resume => steps.push(resume))
}

// Most org_pkg_access / books_admins writes that were inside a handler at the same moment.
export function maxAccessWritesInFlight() {
    return state.accessMaxInFlight
}

// Holds books_access.reload() open until the returned function is called.
export function holdReload() {
    let release = () => {}
    state.reloadGate = new Promise<void>(resolve => {
        release = resolve
    })
    return () => release()
}

// Makes books_access.reload() reject with this error until liftRefusal().
export function failReload(error: unknown) {
    state.reloadError = error
}

// Lets the org_pkg_access and books_admins reads that were seeded with
// holdCoreRead / holdAdminRead finish loading, with their seeded rows.
export function releaseAccessReads() {
    for (const release of state.releaseReads.splice(0)) release()
}

// Lets the accounts read that was seeded with holdAccountsRead finish loading, with its
// seeded rows.
export function releaseAccountsRead() {
    for (const release of state.releaseAccounts.splice(0)) release()
}

export function enteredWrites() {
    return [...state.entered]
}

// Holds every accounts write open until the returned function is called, so a
// test can look at the panel and the hook while a save is still in flight.
export function holdWrites() {
    let release = () => {}
    state.gate = new Promise<void>(resolve => {
        release = resolve
    })
    return () => release()
}

// Stops refusing writes without replacing the stores, so rows written so far stay.
export function liftRefusal() {
    state.refusal = null
    state.refuseAfter = null
    state.refuseAt = []
    state.refusalFor = {}
    state.refuseSettings = null
    state.refuseSettingsAfter = null
    state.refuseSequences = null
    state.refuseOverrides = null
    state.refuseAccess = null
    state.reloadError = null
}

// Starts refusing once `more` further writes have reached the handler, so a test can
// fail a later attempt without replacing the stores.
export function refuseAfterMore(more: number, error: unknown) {
    state.refuseAfter = { after: state.entered.length + more, error }
}

// Refuses only the `nth` further write (1 is the next one) and lets every other write pass, so a
// test can fail one step of a sequence and still see the cleanup write after it succeed.
export function refuseNthWrite(nth: number, error: unknown) {
    state.refuseAt.push({ at: state.entered.length + nth, error })
}

export function useStoreStub(...names: string[]) {
    state.requested.push(...names)
    return names.map(name => state.registry[name])
}

// The `pb` of a signed-out client, for a mocked pocketbase module whose screen reads a file
// token (the Company section's logo): the token query stays off and no file URL is built.
export const signedOutPb = { authStore: { isValid: false, token: '' } }

let counter = 0
const indexed = { autoIndex: 'eager' as const, defaultIndexType: BasicIndex }

function local<T extends { id: string }>(name: string, initialData: T[]) {
    counter += 1
    return createCollection(
        localOnlyCollectionOptions({
            id: `${name}-${counter}`,
            getKey: (row: T) => row.id,
            initialData,
            ...indexed,
        })
    )
}

// A write handler that can be told to refuse with the error shape PocketBase
// rejects with, so a test can see how a server refusal is handled. Passing the
// handlers to the local-only options (not wrapping them afterwards) is what makes
// a write go through them instead of completing at once.
async function refuseSharedWrite({
    transaction,
}: {
    transaction: { mutations: ReadonlyArray<{ key: unknown }> }
}) {
    const keys = transaction.mutations.map(m => String(m.key))
    state.entered.push(...keys)
    const generation = state.seedGeneration
    state.sharedInFlight += 1
    try {
        await settleSharedWrite(keys)
    } finally {
        if (generation === state.seedGeneration) {
            state.sharedInFlight = Math.max(0, state.sharedInFlight - 1)
        }
    }
}

async function settleSharedWrite(keys: string[]) {
    if (state.refuseAfter && state.sharedInFlight > 1) {
        throw new Error('refuseAfter suits sequential writes; refuse a chosen row instead')
    }
    if (state.gate) await state.gate
    await waitForStep()
    const refusedAt = state.refuseAt.find(refusal => refusal.at === state.entered.length)
    if (refusedAt) throw refusedAt.error
    if (state.refuseAfter && state.entered.length > state.refuseAfter.after) {
        throw state.refuseAfter.error
    }
    const refusedKey = keys.find(key => key in state.refusalFor)
    if (refusedKey !== undefined) throw state.refusalFor[refusedKey]
    if (state.refusal) throw state.refusal
}

function accountsCollection(initialData: BooksAccounts[] = ACCOUNTS) {
    counter += 1
    const refuseWhenAsked = async (args: Parameters<typeof refuseSharedWrite>[0]) => {
        state.log.push(...args.transaction.mutations.map(m => `account:${String(m.key)}`))
        await refuseSharedWrite(args)
    }
    return createCollection(
        localOnlyCollectionOptions({
            id: `books_accounts-${counter}`,
            getKey: (row: BooksAccounts) => row.id,
            initialData,
            onInsert: refuseWhenAsked,
            onUpdate: refuseWhenAsked,
            onDelete: refuseWhenAsked,
            ...indexed,
        })
    )
}

// Entries and lines go through the same handler as accounts, so a save test can
// hold, count or refuse their writes. Only a test that asks for a refusal, a
// hold or a count sees a difference.
function guarded<T extends { id: string }>(name: string, initialData: T[]) {
    counter += 1
    return createCollection(
        localOnlyCollectionOptions({
            id: `${name}-${counter}`,
            getKey: (row: T) => row.id,
            initialData,
            onInsert: refuseSharedWrite,
            onUpdate: refuseSharedWrite,
            onDelete: refuseSharedWrite,
            ...indexed,
        })
    )
}

// Like the accounts collection, the settings collection runs its writes through
// handlers so a test can see their order and refuse them.
function settingsCollection(initialData: BooksSettings[]) {
    counter += 1
    const refuseWhenAsked = async ({
        transaction,
    }: {
        transaction: { mutations: ReadonlyArray<{ key: unknown }> }
    }) => {
        state.log.push(...transaction.mutations.map(m => `settings:${String(m.key)}`))
        if (state.gate) await state.gate
        await waitForStep()
        if (state.refuseSettings) throw state.refuseSettings
        state.settingsEntered += 1
        const late = state.refuseSettingsAfter
        if (late && state.settingsEntered > late.after) throw late.error
    }
    return createCollection(
        localOnlyCollectionOptions({
            id: `books_settings-${counter}`,
            getKey: (row: BooksSettings) => row.id,
            initialData,
            onInsert: refuseWhenAsked,
            onUpdate: refuseWhenAsked,
            onDelete: refuseWhenAsked,
            ...indexed,
        })
    )
}

// The doc sequences collection runs its writes through handlers too, logged as
// `sequence:<id>`, so a test can count them and refuse them.
function sequencesCollection(initialData: BooksDocSequences[]) {
    counter += 1
    const refuseWhenAsked = async ({
        transaction,
    }: {
        transaction: { mutations: ReadonlyArray<{ key: unknown }> }
    }) => {
        state.log.push(...transaction.mutations.map(m => `sequence:${String(m.key)}`))
        if (state.gate) await state.gate
        await waitForStep()
        if (state.refuseSequences) throw state.refuseSequences
    }
    return createCollection(
        localOnlyCollectionOptions({
            id: `books_doc_sequences-${counter}`,
            getKey: (row: BooksDocSequences) => row.id,
            initialData,
            onInsert: refuseWhenAsked,
            onUpdate: refuseWhenAsked,
            onDelete: refuseWhenAsked,
            ...indexed,
        })
    )
}

// The close overrides collection logs its writes as `override:<id>` and records
// every delete, so a test can prove an override is never deleted.
function overridesCollection(initialData: BooksCloseOverrides[]) {
    counter += 1
    const refuseWhenAsked = async ({
        transaction,
    }: {
        transaction: { mutations: ReadonlyArray<{ key: unknown; type: string }> }
    }) => {
        state.log.push(...transaction.mutations.map(m => `override:${String(m.key)}`))
        state.overrideDeletes.push(
            ...transaction.mutations.filter(m => m.type === 'delete').map(m => String(m.key))
        )
        if (state.gate) await state.gate
        await waitForStep()
        if (state.refuseOverrides) throw state.refuseOverrides
    }
    return createCollection(
        localOnlyCollectionOptions({
            id: `books_close_overrides-${counter}`,
            getKey: (row: BooksCloseOverrides) => row.id,
            initialData,
            onInsert: refuseWhenAsked,
            onUpdate: refuseWhenAsked,
            onDelete: refuseWhenAsked,
            ...indexed,
        })
    )
}

type AccessMutation = {
    key: unknown
    type: OperationType
    modified: Record<string, unknown>
    changes: Record<string, unknown>
}

async function runAccessWrite(entries: string[]) {
    state.log.push(...entries)
    state.accessInFlight += 1
    state.accessMaxInFlight = Math.max(state.accessMaxInFlight, state.accessInFlight)
    try {
        if (state.gate) await state.gate
        await waitForStep()
        state.accessEntered += 1
        const refuse = state.refuseAccess
        if (refuse && state.accessEntered > refuse.after) throw refuse.error
    } finally {
        state.accessInFlight -= 1
    }
}

// Logged as `core:insert:<user>:<pkg>:<access>` or `core:update:<id>:<access>`.
function describeCoreWrite(m: AccessMutation) {
    if (m.type === 'insert') {
        return `core:insert:${m.modified.user}:${m.modified.pkg}:${m.modified.access}`
    }
    return `core:${m.type}:${String(m.key)}:${m.changes.access ?? m.modified.access}`
}

// Logged as `admin:insert:<user>` or `admin:delete:<id>`.
function describeAdminWrite(m: AccessMutation) {
    return m.type === 'insert'
        ? `admin:insert:${m.modified.user}`
        : `admin:${m.type}:${String(m.key)}`
}

function accessWriteCollection<T extends { id: string }>(
    name: string,
    initialData: T[],
    describe: (m: AccessMutation) => string
) {
    counter += 1
    const handler = async ({ transaction }: { transaction: { mutations: AccessMutation[] } }) =>
        runAccessWrite(transaction.mutations.map(describe))
    return createCollection(
        localOnlyCollectionOptions({
            id: `${name}-${counter}`,
            getKey: (row: T) => row.id,
            initialData,
            onInsert: handler,
            onUpdate: handler,
            onDelete: handler,
            ...indexed,
        })
    )
}

// The real view computes each level from org_pkg_access and books_admins, so a reload after a
// write shows the level those writes produced.
function refreshLevelsFromWrites(collection: ReturnType<typeof local<BooksAccess>>) {
    const core = (state.registry.org_pkg_access as { toArray: OrgPkgAccess[] }).toArray
    const admins = (state.registry.books_admins as { toArray: BooksAdmins[] }).toArray
    for (const row of core.filter(r => r.pkg === 'books')) {
        const isAdmin = admins.some(a => a.user === row.user)
        const level =
            row.access === 'none'
                ? 'none'
                : row.access === 'readonly'
                  ? 'read_only'
                  : isAdmin
                    ? 'admin'
                    : 'bookkeeper'
        // The view's id joins the user and the book.
        const id = `${row.user}${FIXTURE_BOOK_ID}`
        const next = {
            id,
            user: row.user,
            book: FIXTURE_BOOK_ID,
            level,
            can_read: level !== 'none',
            can_write: level === 'bookkeeper' || level === 'admin',
            is_admin: level === 'admin',
            is_books_admin: false,
        } satisfies BooksAccess
        if (collection.has(id)) collection.update(id, draft => Object.assign(draft, next))
        else collection.insert(next)
    }
}

// books_access is a view without realtime, so the screen calls reload(); the stub logs
// it as `access:reload` so a test can see it ran after the writes.
function accessViewCollection(rows: BooksAccess[]) {
    const collection = local<BooksAccess>('books_access', rows)
    const reload = async () => {
        state.log.push('access:reload')
        if (state.reloadGate) await state.reloadGate
        if (state.reloadError) throw state.reloadError
        refreshLevelsFromWrites(collection)
    }
    return Object.assign(collection, { reload })
}

// Like accessWriteCollection, but its first load waits for releaseAccessReads(), so a test
// can act while the hook's own read of the row is not ready yet.
function heldAccessCollection<T extends { id: string }>(
    name: string,
    rows: T[],
    describe: (m: AccessMutation) => string
) {
    counter += 1
    // A synced collection drops its optimistic rows once the handler returns, so a write that
    // succeeds must be applied to the synced rows for a later read to see it.
    let applyWrite: ((m: AccessMutation) => void) | null = null
    const handler = async ({ transaction }: { transaction: { mutations: AccessMutation[] } }) => {
        await runAccessWrite(transaction.mutations.map(describe))
        for (const m of transaction.mutations) applyWrite?.(m)
    }
    return createCollection({
        id: `${name}-held-${counter}`,
        getKey: (row: T) => row.id,
        ...indexed,
        onInsert: handler,
        onUpdate: handler,
        onDelete: handler,
        sync: {
            sync: ({ begin, write, commit, markReady }) => {
                applyWrite = m => {
                    begin()
                    write({ type: m.type, value: m.modified as T })
                    commit()
                }
                state.releaseReads.push(() => {
                    begin()
                    for (const value of rows) write({ type: 'insert', value })
                    commit()
                    markReady()
                })
            },
        },
    })
}

function accessReadCollection<T extends { id: string }>(
    name: string,
    rows: T[],
    describe: (m: AccessMutation) => string,
    mode: { held?: boolean; neverReady?: boolean; errored?: boolean }
) {
    if (mode.errored) return erroredCollection<T>()
    if (mode.neverReady) return neverReady<T>()
    if (mode.held) return heldAccessCollection<T>(name, rows, describe)
    return accessWriteCollection<T>(name, rows, describe)
}

export interface SeedUser {
    id: string
    name: string
    email: string
    role?: 'owner' | 'admin' | 'member' | 'guest'
}

function neverReady<T extends { id: string }>() {
    counter += 1
    return createCollection({
        id: `never-ready-${counter}`,
        getKey: (row: T) => row.id,
        ...indexed,
        sync: { sync: () => {} },
    })
}

function erroredCollection<T extends { id: string }>() {
    counter += 1
    return createCollection({
        id: `errored-${counter}`,
        getKey: (row: T) => row.id,
        ...indexed,
        // On demand, as every pbtsdb collection is. TanStack DB pools a query of an eager
        // source whose filter is only equalities (one book's rows), and that pooled path
        // gives the query no source error report, which no app query ever takes.
        syncMode: 'on-demand',
        sync: {
            // Fails after the subscription is set up, as a failed fetch would.
            sync: ({ collection }) => {
                queueMicrotask(() => collection._lifecycle.markError(new Error('load failed')))
                return { loadSubset: () => Promise.resolve() }
            },
        },
    })
}

// Fails the way a pbtsdb on-demand collection does when a fetch is refused: the
// source is ready at once, and only the first subset load rejects with a 4xx that
// pbtsdb does not retry. That fails the one live query that asked for it while the
// source and its other readers stay healthy. Later loads serve `rows`, so a retry
// that rebuilds the failed query recovers it.
function failsOnceOnDemandCollection<T extends { id: string }>(rows: T[]) {
    return refusingOnDemandCollection(rows, 1)
}

// As failsOnceOnDemandCollection, but the first `refusals` subset loads are refused, so
// the load a retry triggers can be refused again.
function refusingOnDemandCollection<T extends { id: string }>(rows: T[], refusals: number) {
    counter += 1
    const id = `fails-once-on-demand-${counter}`
    let loads = 0
    return createCollection({
        id,
        getKey: (row: T) => row.id,
        ...indexed,
        syncMode: 'on-demand',
        sync: {
            sync: ({ begin, write, commit, markReady }) => {
                markReady()
                return {
                    loadSubset: async () => {
                        loads += 1
                        if (loads <= refusals) throw refusedLoad(id)
                        begin()
                        for (const value of rows) write({ type: 'insert', value })
                        commit()
                    },
                }
            },
        },
    })
}

// Serves `rows` on demand until failSettingsRead() puts the source in error, as a read that
// fails after the screen was drawn. A retry that cleans the source starts its sync again,
// and that sync loads the rows.
function failsLaterCollection<T extends { id: string }>(rows: T[]) {
    counter += 1
    return createCollection({
        id: `fails-later-${counter}`,
        getKey: (row: T) => row.id,
        ...indexed,
        syncMode: 'on-demand',
        sync: {
            sync: ({ collection, begin, write, commit, markReady }) => {
                state.failSettingsRead = () =>
                    collection._lifecycle.markError(new Error('load failed'))
                markReady()
                return {
                    loadSubset: async () => {
                        begin()
                        for (const value of rows) write({ type: 'insert', value })
                        commit()
                    },
                }
            },
        },
    })
}

// Serves no rows on its first load and `rows` on each later load, so only a retry that
// loads the query again finds them.
function emptyOnceCollection<T extends { id: string }>(rows: T[]) {
    counter += 1
    let loads = 0
    return createCollection({
        id: `empty-once-${counter}`,
        getKey: (row: T) => row.id,
        ...indexed,
        syncMode: 'on-demand',
        sync: {
            sync: ({ begin, write, commit, markReady }) => {
                markReady()
                return {
                    loadSubset: async () => {
                        loads += 1
                        if (loads === 1) return
                        begin()
                        for (const value of rows) write({ type: 'insert', value })
                        commit()
                    },
                }
            },
        },
    })
}

// Fails the settings source seeded with `settingsFailsLater`.
export function failSettingsRead() {
    state.failSettingsRead()
}

// The value an equality comparison in a subset load names, by the last part of its field
// path (a live query's alias is not part of the stored row).
function rowMatches(row: object, comparisons: SimpleComparison[]) {
    const values = row as Record<string, unknown>
    return comparisons.every(c => values[String(c.field.at(-1))] === c.value)
}

// Loads journal entries on demand, as pbtsdb does: each subset load gets only the rows its
// equality filter names. With `refuseOnceFor` set, the first load whose filter names that
// entry id is refused with a 4xx that pbtsdb does not retry, so only the live query that
// asked for that entry fails; the source stays ready and a later load of it succeeds.
function onDemandEntriesCollection(rows: BooksJournalEntries[], refuseOnceFor?: string) {
    return onDemandCollection('books_journal_entries', rows, refuseOnceFor)
}

// The one equality a refused load names: a row id, or any field's value.
type RefuseOnceFor = string | { field: string; value: string }

// Any collection loaded on demand as onDemandEntriesCollection describes, by name. A
// `refuseOnceFor` object refuses the first load whose filter names `field = value` (the
// lines of one document, by its parent column).
function onDemandCollection<T extends { id: string }>(
    name: string,
    rows: T[],
    refuseOnceFor?: RefuseOnceFor
) {
    counter += 1
    const id = `${name}-on-demand-${counter}`
    const refused =
        typeof refuseOnceFor === 'string' ? { field: 'id', value: refuseOnceFor } : refuseOnceFor
    let isRefused = refused === undefined
    return createCollection({
        id,
        getKey: (row: T) => row.id,
        ...indexed,
        syncMode: 'on-demand',
        sync: {
            sync: ({ begin, write, commit, markReady }) => {
                markReady()
                return {
                    loadSubset: async options => {
                        const all = extractSimpleComparisons(options.where)
                        const comparisons = all.filter(c => c.operator === 'eq')
                        // An `inArray` filter (a list of ids) names the value too.
                        const namesRefused = all.some(
                            c =>
                                refused !== undefined &&
                                c.field.at(-1) === refused.field &&
                                (c.operator === 'eq'
                                    ? c.value === refused.value
                                    : c.operator === 'in' &&
                                      Array.isArray(c.value) &&
                                      c.value.includes(refused.value))
                        )
                        if (!isRefused && namesRefused) {
                            isRefused = true
                            throw refusedLoad(id)
                        }
                        begin()
                        for (const value of rows) {
                            if (rowMatches(value, comparisons)) write({ type: 'insert', value })
                        }
                        commit()
                    },
                }
            },
        },
    })
}

function entriesCollectionFor(
    opts: { entriesOnDemand?: boolean; entriesReadFailsOnceFor?: string },
    rows: BooksJournalEntries[]
) {
    if (opts.entriesReadFailsOnceFor !== undefined) {
        return onDemandEntriesCollection(rows, opts.entriesReadFailsOnceFor)
    }
    if (opts.entriesOnDemand) return onDemandEntriesCollection(rows)
    return guarded<BooksJournalEntries>('books_journal_entries', rows)
}

function journalLine(account: string, position: number): BooksJournalLines {
    return {
        id: `line_${account}_${position}`,
        book: FIXTURE_BOOK_ID,
        entry: 'entry_1',
        account,
        debit: 100,
        credit: 0,
        memo: '',
        customer: '',
        vendor: '',
        settles: '',
        reverses_line: '',
        position,
        posted: true,
        date: '2026-09-01',
        currency: 'USD',
        card_payment: false,
        doc_type: 'journal',
        created: '2026-01-01 00:00:00.000Z',
        updated: '2026-01-01 00:00:00.000Z',
    }
}

// An accounts collection whose first load waits for releaseAccountsRead(). It takes no
// writes: a test that holds the read only reads accounts.
function heldAccountsView(rows: BooksAccounts[]) {
    counter += 1
    return createCollection({
        id: `books_accounts-held-${counter}`,
        getKey: (row: BooksAccounts) => row.id,
        ...indexed,
        sync: {
            sync: ({ begin, write, commit, markReady }) => {
                state.releaseAccounts.push(() => {
                    begin()
                    for (const value of rows) write({ type: 'insert', value })
                    commit()
                    markReady()
                })
            },
        },
    })
}

function accountsCollectionFor(opts: {
    accountsNeverReady?: boolean
    accountsErrored?: boolean
    accountsFailsOnce?: boolean
    holdAccountsRead?: boolean
    ledger?: { accounts?: BooksAccounts[] }
}) {
    if (opts.accountsErrored) return erroredCollection<BooksAccounts>()
    if (opts.accountsNeverReady) return neverReady<BooksAccounts>()
    if (opts.holdAccountsRead) return heldAccountsView(opts.ledger?.accounts ?? ACCOUNTS)
    if (opts.accountsFailsOnce) {
        return failsOnceOnDemandCollection<BooksAccounts>(opts.ledger?.accounts ?? ACCOUNTS)
    }
    return accountsCollection(opts.ledger?.accounts)
}

function taxAgenciesCollectionFor(
    opts: { taxAgenciesFailsOnce?: boolean },
    rows: BooksTaxAgencies[]
) {
    if (opts.taxAgenciesFailsOnce) return failsOnceOnDemandCollection<BooksTaxAgencies>(rows)
    return guarded<BooksTaxAgencies>('books_tax_agencies', rows)
}

function taxRatesCollectionFor(opts: { taxRatesFailsOnce?: boolean }, rows: BooksTaxRates[]) {
    if (opts.taxRatesFailsOnce) return failsOnceOnDemandCollection<BooksTaxRates>(rows)
    return guarded<BooksTaxRates>('books_tax_rates', rows)
}

function linesCollectionFor(opts: { linesNeverReady?: boolean }, rows: BooksJournalLines[]) {
    if (opts.linesNeverReady) return neverReady<BooksJournalLines>()
    return guarded<BooksJournalLines>('books_journal_lines', rows)
}

function balancesCollectionFor(
    opts: { balancesNeverReady?: boolean },
    rows: BooksAccountBalances[]
) {
    if (opts.balancesNeverReady) return neverReady<BooksAccountBalances>()
    return local<BooksAccountBalances>('books_account_balances', rows)
}

// Records each cleanup() a seeded collection receives under its registry name, then runs it.
function recordCleanups(registry: Record<string, { cleanup(): Promise<void> }>) {
    for (const [name, collection] of Object.entries(registry)) {
        const cleanup = collection.cleanup.bind(collection)
        collection.cleanup = () => {
            state.cleanups.push(name)
            return cleanup()
        }
    }
    return registry
}

function settingsCollectionFor(
    opts: {
        settingsNeverReady?: boolean
        settingsFailsOnce?: boolean
        settingsErrored?: boolean
        settingsFailsLater?: boolean
        settingsEmptyOnce?: boolean
    },
    rows: BooksSettings[]
) {
    if (opts.settingsErrored) return erroredCollection<BooksSettings>()
    if (opts.settingsFailsLater) return failsLaterCollection<BooksSettings>(rows)
    if (opts.settingsEmptyOnce) return emptyOnceCollection<BooksSettings>(rows)
    if (opts.settingsNeverReady) return neverReady<BooksSettings>()
    if (opts.settingsFailsOnce) return failsOnceOnDemandCollection<BooksSettings>(rows)
    return settingsCollection(rows)
}

function sequencesCollectionFor(
    opts: {
        sequencesNeverReady?: boolean
        sequencesFailsOnce?: boolean
        // A doc sequences collection whose sync fails, so the sequences query errors.
        sequencesErrored?: boolean
    },
    rows: BooksDocSequences[]
) {
    if (opts.sequencesErrored) return erroredCollection<BooksDocSequences>()
    if (opts.sequencesNeverReady) return neverReady<BooksDocSequences>()
    if (opts.sequencesFailsOnce) return failsOnceOnDemandCollection<BooksDocSequences>(rows)
    return sequencesCollection(rows)
}

function overridesCollectionFor(
    opts: {
        overridesNeverReady?: boolean
        overridesFailsOnce?: boolean
        overridesErrored?: boolean
    },
    rows: BooksCloseOverrides[]
) {
    if (opts.overridesErrored) return erroredCollection<BooksCloseOverrides>()
    if (opts.overridesNeverReady) return neverReady<BooksCloseOverrides>()
    if (opts.overridesFailsOnce) return failsOnceOnDemandCollection<BooksCloseOverrides>(rows)
    return overridesCollection(rows)
}

function usersCollectionFor(
    opts: { usersNeverReady?: boolean; usersFailsOnce?: boolean; usersErrored?: boolean },
    rows: SeedUser[]
) {
    if (opts.usersErrored) return erroredCollection<SeedUser>()
    if (opts.usersNeverReady) return neverReady<SeedUser>()
    if (opts.usersFailsOnce) return failsOnceOnDemandCollection<SeedUser>(rows)
    return local<SeedUser>('users', rows)
}

function accessCollectionFor(
    opts: { accessNeverReady?: boolean; accessFailsOnce?: boolean },
    rows: BooksAccess[]
) {
    if (opts.accessNeverReady) return neverReady<BooksAccess>()
    if (opts.accessFailsOnce) return failsOnceOnDemandCollection<BooksAccess>(rows)
    return accessViewCollection(rows)
}

// Bank files are local with an `evict`, because core `evictRows` calls collection.evict(ids)
// and a TanStack local-only collection has none. A local delete with no write handler
// completes at once and reaches no refusal hook.
function bankFilesCollection(rows: BooksBankFiles[]) {
    const files = local<BooksBankFiles>('books_bank_files', rows)
    const evict = async (ids: readonly string[]) => {
        const present = ids.filter(id => files.has(id))
        if (present.length > 0) await files.delete(present).isPersisted.promise
    }
    return Object.assign(files, { evict })
}

export function seedBooks(
    opts: {
        level?: Level
        linesOn?: Record<string, number>
        refusal?: unknown
        // Refuses only the writes on these account ids, by id.
        refusalFor?: Record<string, unknown>
        // Lets the first `after` writes through and refuses each later one. For
        // sequential writes only: a write that starts while another is in flight
        // throws (see refuseAfterNow); refuse a parallel batch's rows by `refusalFor`.
        refuseAfter?: { after: number; error: unknown }
        // Refuses every write to the settings row with this error.
        refuseSettings?: unknown
        // Refuses every write to a doc sequence row with this error.
        refuseSequences?: unknown
        // The doc sequence rows to seed; none by default.
        sequences?: BooksDocSequences[]
        // A journal-lines collection that never finishes loading, so the usage
        // query stays not ready.
        linesNeverReady?: boolean
        // An accounts collection that never finishes loading, so the accounts
        // query stays not ready.
        accountsNeverReady?: boolean
        // An accounts collection whose sync fails, so the accounts query errors.
        accountsErrored?: boolean
        // An accounts collection whose first subset load is refused with a 403, as pbtsdb
        // refuses it, and whose later loads succeed; the source itself stays ready.
        accountsFailsOnce?: boolean
        // An accounts collection whose first load waits for releaseAccountsRead(), so a test
        // can act while the account names are not loaded yet.
        holdAccountsRead?: boolean
        // A balances collection that never finishes loading.
        balancesNeverReady?: boolean
        // A settings collection that never finishes loading.
        settingsNeverReady?: boolean
        // A settings collection whose first load fails and whose reload succeeds.
        settingsFailsOnce?: boolean
        // A settings collection whose sync fails, so the settings query errors.
        settingsErrored?: boolean
        // A settings collection that loads its rows and fails only when failSettingsRead() is
        // called, as a later read fails; a retry that cleans it loads the rows again.
        settingsFailsLater?: boolean
        // A settings collection whose first load finds no row and whose reload finds the rows.
        settingsEmptyOnce?: boolean
        // Refuses every write to a close override row with this error.
        refuseOverrides?: unknown
        // A close overrides collection that never finishes loading.
        overridesNeverReady?: boolean
        // A close overrides collection whose first load fails and whose reload succeeds.
        overridesFailsOnce?: boolean
        // A close overrides collection whose sync fails, so its query errors.
        overridesErrored?: boolean
        // The close override rows to seed; none by default.
        overrides?: BooksCloseOverrides[]
        // The users the overrides and access rows point at; none by default.
        users?: SeedUser[]
        // The bank connection rows to seed; none by default. Their writes go through the
        // shared handler, so refuseAfterNow, holdWrites and enteredWrites see them.
        bankConnections?: BooksBankConnections[]
        // The bank file rows to seed; none by default.
        bankFiles?: BooksBankFiles[]
        // The bank import rows to seed; none by default. Read only.
        bankImports?: BooksBankImports[]
        // The bank transaction rows, loaded on demand as pbtsdb loads them (each read gets
        // the rows its equality filter names); none by default. Read only: a write test
        // registers its own with guardedStore.
        bankTransactions?: BooksBankTransactions[]
        // The first read whose filter names this transaction id is refused with a 403, as
        // pbtsdb refuses it; later reads of it succeed.
        bankTransactionReadFailsOnceFor?: string
        // The tax agency and tax rate (and group) rows to seed; none by default. Their
        // writes go through the shared handler, so the refusal and hold helpers reach them.
        taxAgencies?: BooksTaxAgencies[]
        taxRates?: BooksTaxRates[]
        // A tax agencies collection whose first subset load is refused with a 403, as pbtsdb
        // refuses it, and whose later loads serve `taxAgencies`; it takes no writes.
        taxAgenciesFailsOnce?: boolean
        // As taxAgenciesFailsOnce, for the tax rates (and groups) collection and `taxRates`.
        taxRatesFailsOnce?: boolean
        // Replaces the signed-in user's single access row with these rows.
        accessRows?: BooksAccess[]
        // The org_pkg_access rows to seed; none by default.
        coreAccess?: OrgPkgAccess[]
        // The books_admins rows to seed; none by default.
        bookAdmins?: BooksAdmins[]
        // The books_book_members rows to seed; none by default.
        bookMembers?: BooksBookMembers[]
        // Lets the first `after` org_pkg_access / books_admins writes through and refuses each later one.
        refuseAccess?: { after: number; error: unknown }
        // The org_pkg_access read never finishes loading.
        coreAccessNeverReady?: boolean
        // The org_pkg_access read fails.
        coreAccessErrored?: boolean
        // The org_pkg_access read waits for releaseAccessReads().
        holdCoreRead?: boolean
        // The books_admins read never finishes loading.
        adminsNeverReady?: boolean
        // The books_admins read fails.
        adminsErrored?: boolean
        // The books_admins read waits for releaseAccessReads().
        holdAdminRead?: boolean
        // The users read never finishes loading.
        usersNeverReady?: boolean
        // The users read fails once, then loads after a retry.
        usersFailsOnce?: boolean
        // The users read fails.
        usersErrored?: boolean
        // A doc sequences collection that never finishes loading.
        sequencesNeverReady?: boolean
        // A doc sequences collection whose first load fails and whose reload succeeds.
        sequencesFailsOnce?: boolean
        // A doc sequences collection whose sync fails, so the sequences query errors.
        sequencesErrored?: boolean
        // An access collection that never finishes loading, so the Books level stays unknown.
        accessNeverReady?: boolean
        // An access collection whose first subset load is refused with a 403, as pbtsdb
        // refuses it, and whose later loads succeed; the source itself stays ready.
        accessFailsOnce?: boolean
        // A journal-entries collection loaded on demand, as pbtsdb loads it: each read gets
        // the rows its equality filter names. It takes no writes.
        entriesOnDemand?: boolean
        // As entriesOnDemand, but the first read whose filter names this entry id is refused
        // with a 403, as pbtsdb refuses it; later reads of it succeed.
        entriesReadFailsOnceFor?: string
        // The books the signed-in user can read; the one fixture book by default. An empty
        // list stands for books not loaded yet, so a write has no book to file under.
        books?: BooksBooks[]
        // Replaces the journal lines, entries, balances and settings rows, for the register tests.
        // `accounts`, when given, replaces the seeded accounts.
        ledger?: {
            accounts?: BooksAccounts[]
            lines: BooksJournalLines[]
            entries: BooksJournalEntries[]
            balances: BooksAccountBalances[]
            settings?: BooksSettings[]
        }
    } = {}
) {
    const level = opts.level ?? 'bookkeeper'
    const lines = Object.entries(opts.linesOn ?? {}).flatMap(([account, count]) =>
        Array.from({ length: count }, (_, i) => journalLine(account, i))
    )
    const access: BooksAccess = {
        id: 'access_1',
        user: ME,
        book: FIXTURE_BOOK_ID,
        level,
        can_read: true,
        can_write: level !== 'read_only',
        is_admin: level === 'admin',
        is_books_admin: false,
    }
    state.refusal = opts.refusal ?? null
    // A held write of an earlier test may never settle, or settle later; it must not count
    // as in flight here, nor lower this test's count when it does settle.
    state.seedGeneration += 1
    state.sharedInFlight = 0
    state.refusalFor = opts.refusalFor ?? {}
    state.refuseAfter = opts.refuseAfter ?? null
    state.refuseSettings = opts.refuseSettings ?? null
    state.refuseSequences = opts.refuseSequences ?? null
    state.refuseOverrides = opts.refuseOverrides ?? null
    state.refuseAccess = opts.refuseAccess ?? null
    state.accessEntered = 0
    state.accessInFlight = 0
    state.accessMaxInFlight = 0
    state.reloadGate = null
    state.reloadError = null
    state.releaseReads = []
    state.releaseAccounts = []
    state.overrideDeletes = []
    state.log = []
    state.refuseAt = []
    state.entered = []
    state.requested = []
    state.cleanups = []
    state.gate = null
    state.steps = null
    state.afterBatch = null
    state.registry = recordCleanups({
        books_books: local<BooksBooks>('books_books', opts.books ?? [FIXTURE_BOOK]),
        books_book_members: local<BooksBookMembers>('books_book_members', opts.bookMembers ?? []),
        books_accounts: accountsCollectionFor(opts),
        books_account_balances: balancesCollectionFor(opts, opts.ledger?.balances ?? BALANCES),
        books_journal_lines: linesCollectionFor(opts, opts.ledger?.lines ?? lines),
        books_journal_entries: entriesCollectionFor(opts, opts.ledger?.entries ?? []),
        books_settings: settingsCollectionFor(opts, opts.ledger?.settings ?? []),
        books_doc_sequences: sequencesCollectionFor(opts, opts.sequences ?? []),
        books_access: accessCollectionFor(opts, opts.accessRows ?? [access]),
        org_pkg_access: accessReadCollection<OrgPkgAccess>(
            'org_pkg_access',
            opts.coreAccess ?? [],
            describeCoreWrite,
            {
                held: opts.holdCoreRead,
                neverReady: opts.coreAccessNeverReady,
                errored: opts.coreAccessErrored,
            }
        ),
        books_admins: accessReadCollection<BooksAdmins>(
            'books_admins',
            opts.bookAdmins ?? [],
            describeAdminWrite,
            {
                held: opts.holdAdminRead,
                neverReady: opts.adminsNeverReady,
                errored: opts.adminsErrored,
            }
        ),
        books_close_overrides: overridesCollectionFor(opts, opts.overrides ?? []),
        users: usersCollectionFor(opts, opts.users ?? []),
        books_bank_connections: guarded<BooksBankConnections>(
            'books_bank_connections',
            opts.bankConnections ?? []
        ),
        books_bank_files: bankFilesCollection(opts.bankFiles ?? []),
        books_bank_imports: local<BooksBankImports>('books_bank_imports', opts.bankImports ?? []),
        // Read by the Banking screens' match queries; empty unless a test replaces them.
        books_bank_matches: local<BooksBankMatches>('books_bank_matches', []),
        // Read by the Banking screens' Added to Books and Reviewed queries; empty unless a
        // test replaces it.
        books_bank_categorizations: local<BooksBankCategorizations>(
            'books_bank_categorizations',
            []
        ),
        books_bank_match_lines: local<BooksBankMatchLines>('books_bank_match_lines', []),
        books_bank_match_suggestions: local<BooksBankMatchSuggestions>(
            'books_bank_match_suggestions',
            []
        ),
        // Read by the Reconcile screens and the register's Status column; empty unless a
        // test replaces them.
        books_reconciliations: local<BooksReconciliations>('books_reconciliations', []),
        books_reconciliation_lines: local<BooksReconciliationLines>(
            'books_reconciliation_lines',
            []
        ),
        books_reconcile_lines: local<BooksReconcileLines>('books_reconcile_lines', []),
        // Read by the reconciliation report and the history; empty unless a test replaces it.
        books_reconciled_lines: local<BooksReconciledLines>('books_reconciled_lines', []),
        books_bank_transactions: onDemandCollection<BooksBankTransactions>(
            'books_bank_transactions',
            opts.bankTransactions ?? [],
            opts.bankTransactionReadFailsOnceFor
        ),
        books_tax_agencies: taxAgenciesCollectionFor(opts, opts.taxAgencies ?? []),
        books_tax_rates: taxRatesCollectionFor(opts, opts.taxRates ?? []),
        // Read by the register and entry queries for a line's Name; empty unless a test
        // replaces them.
        books_customers: local<BooksCustomers>('books_customers', []),
        books_vendors: local<BooksVendors>('books_vendors', []),
        // Read by the delete dialog's document usage; no bill or expense holds an
        // account unless a test replaces them.
        books_bill_lines: local<BooksBillLines>('books_bill_lines', []),
        books_expense_lines: local<BooksExpenseLines>('books_expense_lines', []),
        books_expenses: local<BooksExpenses>('books_expenses', []),
        // Read by a bill's or an expense's screen for its Attachments section; empty
        // unless a test replaces it.
        books_attachments: local<BooksAttachments>('books_attachments', []),
        // No hook under these tests reads them today; they are here so a hook that asks
        // useStore for them gets an empty collection, not undefined. The deposit-account
        // check of an account delete runs on the server (checkAccountDelete).
        books_payments: local<BooksPayments>('books_payments', []),
        books_payment_applications: local<BooksPaymentApplications>(
            'books_payment_applications',
            []
        ),
        books_bill_payments: local<BooksBillPayments>('books_bill_payments', []),
        books_bill_payment_lines: local<BooksBillPaymentLines>('books_bill_payment_lines', []),
        books_cash_basis_lines: local<BooksCashBasisLines>('books_cash_basis_lines', []),
        books_cash_basis_tax_lines: local<BooksCashBasisTaxLines>('books_cash_basis_tax_lines', []),
    })
}

export function bankConnectionsStore() {
    return state.registry.books_bank_connections as ReturnType<typeof guarded<BooksBankConnections>>
}

export function bankTransactionsStore() {
    return state.registry.books_bank_transactions as ReturnType<
        typeof onDemandCollection<BooksBankTransactions>
    >
}

export function bankFilesStore() {
    return state.registry.books_bank_files as ReturnType<typeof bankFilesCollection>
}

// Registers `forms` holding one default form per host, as core's seed writes it, so core
// `useFormCreate` / `useFormEdit` load a host's form from the store. Call after seedBooks,
// which replaces the registry.
export function seedFormRecords(hosts: readonly FormHostDefInput[]) {
    const rows: Forms[] = hosts.map((input, index) => {
        const host = hostDefSchema.parse(input)
        return {
            id: `form_${index + 1}`,
            host: host.key,
            name: host.label,
            slug: host.key.replace(/[^a-z0-9]+/g, '-'),
            definition: defaultDefinitionFor(host),
            is_default: true,
            archived: false,
            order: 0,
            created: '2026-01-01 00:00:00.000Z',
            updated: '2026-01-01 00:00:00.000Z',
        }
    })
    state.registry.forms = local<Forms>('forms', rows)
}

// Registers a collection under `name` whose writes go through the shared handler, so
// enteredWrites, refuseNthWrite, holdWrites and the other refusal helpers see them. Call
// after seedBooks, which replaces the registry.
export function guardedStore<T extends { id: string }>(name: string, rows: T[]) {
    const collection = guarded<T>(name, rows)
    state.registry[name] = collection
    return collection
}

// Registers a read-only collection under `name` loaded on demand, as pbtsdb loads it: each
// subset load gets the rows its equality filters name. With `refuseOnceFor`, the first
// load whose filter names that row id (or `field = value`) is refused with a 403, as
// pbtsdb refuses it; later loads succeed, so a retry that rebuilds the failed query
// recovers it. Returns the collection, whose id expectLiveQueryError takes. Call after
// seedBooks, which replaces the registry.
export function onDemandStore<T extends { id: string }>(
    name: string,
    rows: T[],
    refuseOnceFor?: RefuseOnceFor
) {
    const collection = onDemandCollection<T>(name, rows, refuseOnceFor)
    state.registry[name] = collection
    return collection
}

// The equalities a load names, for a filter that `extractSimpleComparisons` can read; a
// filter it cannot read (an `or`, an `ilike`) names none, so the load serves every row and
// the live query filters them on the client.
function loadEqualities(where: Parameters<typeof extractSimpleComparisons>[0]) {
    try {
        return extractSimpleComparisons(where).filter(c => c.operator === 'eq')
    } catch {
        return []
    }
}

// Registers a read-only collection under `name` loaded on demand, as onDemandStore does, that
// also takes the list filters (`or`, `ilike`), counts its loads, can refuse its first load
// with a 403 as pbtsdb refuses it, and can hold its loads: after `hold()` each load waits
// until `release()`, so a test sees what a hook shows while the next rows load. Call after
// seedBooks, which replaces the registry.
export function heldOnDemandStore<T extends { id: string }>(
    name: string,
    rows: T[],
    opts: { refuseFirstLoad?: boolean } = {}
) {
    counter += 1
    const id = `${name}-held-on-demand-${counter}`
    let refusals = opts.refuseFirstLoad ? 1 : 0
    let loads = 0
    let gate: { promise: Promise<void>; open: () => void } | null = null
    const collection = createCollection({
        id,
        getKey: (row: T) => row.id,
        ...indexed,
        syncMode: 'on-demand',
        sync: {
            sync: ({ begin, write, commit, markReady }) => {
                markReady()
                return {
                    loadSubset: async options => {
                        loads += 1
                        if (refusals > 0) {
                            refusals -= 1
                            throw refusedLoad(id)
                        }
                        const comparisons = loadEqualities(options.where)
                        if (gate !== null) await gate.promise
                        begin()
                        for (const value of rows) {
                            if (rowMatches(value, comparisons)) write({ type: 'insert', value })
                        }
                        commit()
                    },
                }
            },
        },
    })
    state.registry[name] = collection
    return Object.assign(collection, {
        hold() {
            let open = () => {}
            const promise = new Promise<void>(resolve => {
                open = resolve
            })
            gate = { promise, open }
        },
        release() {
            const held = gate
            gate = null
            held?.open()
        },
        loads: () => loads,
    })
}

// Registers a collection under `name` that never finishes its first load, so every live
// query over it stays loading. Call after seedBooks, which replaces the registry.
export function neverReadyStore<T extends { id: string }>(name: string) {
    const collection = neverReady<T>()
    state.registry[name] = collection
    return collection
}

export function accountsStore() {
    return state.registry.books_accounts as ReturnType<typeof accountsCollection>
}

// Seeded collections a register test writes to after the first render.
export function lineStore() {
    return state.registry.books_journal_lines as ReturnType<typeof guarded<BooksJournalLines>>
}

export function entryStore() {
    return state.registry.books_journal_entries as ReturnType<typeof guarded<BooksJournalEntries>>
}

export function balanceStore() {
    return state.registry.books_account_balances as ReturnType<typeof local<BooksAccountBalances>>
}

export function settingsStore() {
    return state.registry.books_settings as ReturnType<typeof settingsCollection>
}

export function sequencesStore() {
    return state.registry.books_doc_sequences as ReturnType<typeof sequencesCollection>
}

export function overridesStore() {
    return state.registry.books_close_overrides as ReturnType<typeof overridesCollection>
}

export function accessStore() {
    return state.registry.books_access as ReturnType<typeof accessViewCollection>
}

export function adminsStore() {
    return state.registry.books_admins as ReturnType<typeof accessWriteCollection<BooksAdmins>>
}

export function usersStore() {
    return state.registry.users as ReturnType<typeof local<SeedUser>>
}

export function coreAccessStore() {
    return state.registry.org_pkg_access as ReturnType<typeof accessWriteCollection<OrgPkgAccess>>
}

export function taxAgenciesStore() {
    return state.registry.books_tax_agencies as ReturnType<typeof guarded<BooksTaxAgencies>>
}

export function taxRatesStore() {
    return state.registry.books_tax_rates as ReturnType<typeof guarded<BooksTaxRates>>
}

export function overrideDeletes() {
    return [...state.overrideDeletes]
}

export function storedAccounts(): BooksAccounts[] {
    return accountsStore().toArray
}

// Shaped like the PocketBase SDK's ClientResponseError: an Error whose
// `response.data` maps field names to messages. TanStack DB re-wraps anything
// that is not an Error, so a plain object would lose the field map.
export function serverRefusal(field: string, message: string) {
    return Object.assign(new Error(message), { response: { data: { [field]: { message } } } })
}

// Shaped like the refusal the real server sends for a rule that belongs to no
// field (a depth or inactive-parent rule): a message and an empty data map.
export function messageRefusal(message: string) {
    return Object.assign(new Error(message), {
        status: 400,
        response: { message, data: {} },
    })
}

// The harness's `atomic` (core's batch): every mutation made in `fn` lands together,
// or none. pbtsdb's own batch refuses a collection it did not build, so a hook test
// mocks `@tinycld/core/lib/mutations` to serve `atomic` from here, as it serves
// `useStore` from `useStoreStub`. The batch goes through the same handler as a single
// write, so a test holds, counts or refuses it with the same controls; a refused batch
// changes no row.
export async function atomicStub(fn: () => void): Promise<void> {
    const transaction = createTransaction({
        autoCommit: false,
        mutationFn: async ({ transaction: tx }) => {
            await refuseSharedWrite({ transaction: tx })
            const stores = new Set(tx.mutations.map(mutation => mutation.collection))
            for (const store of stores) {
                const utils = store.utils as { acceptMutations?: (t: typeof tx) => void }
                utils.acceptMutations?.(tx)
            }
        },
    })
    try {
        transaction.mutate(fn)
    } catch (error) {
        transaction.rollback()
        throw error
    }
    await transaction.commit()
    const afterBatch = state.afterBatch
    state.afterBatch = null
    await afterBatch?.()
}

// Runs `fn` one time, right after the next batch lands and before the code that awaits
// the batch goes on: the only place a test can put a change between a save's batch and
// the request the save sends after it.
export function afterNextBatch(fn: () => Promise<void>) {
    state.afterBatch = fn
}

// A change another session made, as realtime delivers it: `fn`'s mutations land in the
// stores and no write handler sees them, so they are no write of the code under test.
export async function arriveFromServer(fn: () => void): Promise<void> {
    const transaction = createTransaction({
        autoCommit: false,
        mutationFn: async ({ transaction: tx }) => {
            const stores = new Set(tx.mutations.map(mutation => mutation.collection))
            for (const store of stores) {
                const utils = store.utils as { acceptMutations?: (t: typeof tx) => void }
                utils.acceptMutations?.(tx)
            }
        },
    })
    transaction.mutate(fn)
    await transaction.commit()
}
