// The checks of each write of a tax agency, a rate, a group and the rates of a group, also of server code, one default
// for each book, and the one entry of the log of a save. `live.ts` asks before this file whether the caller may write.
// The order of the two `beforeCommit` hooks matters: such a hook cannot write a collection whose hook had its turn, so
// the hook of the rows of a group, which writes the group, comes before the hook of the rates

import { type Change, hooks, reject, type Tx } from 'ferrobase:server'
import { FIELD_FIXED } from '@tinycld/books/shared/messages'
import { nameKey } from '@tinycld/books/shared/name-keys'
import { LINKS_KEPT } from '@tinycld/books/shared/party-messages'
import * as messages from '@tinycld/books/shared/tax-messages'
import { auditEvent, viaOf } from '@tinycld/core/server/audit'
import { keepBook, otherBook, requireName } from './checks'
import { clearDefaultTaxRate, groupsWith, hasCleared, takeCleared } from './uses'

const AGENCIES = 'books/tax_agencies'
const RATES = 'books/tax_rates'
const COMPONENTS = 'books/tax_rate_components'

/** The most rows of a group in one entry of the log: a save replaces at most all of them. */
const NOTED_ROWS = 2 * messages.MAX_GROUP_RATES

const LOGGED = ['name', 'type', 'rate_ppm', 'agency', 'is_default', 'inactive'] as const

interface Agency {
    id: string
    book: string
    name: string
    account: string
    inactive?: boolean | null
    name_key?: string | null
}

interface Rate {
    id: string
    book: string
    type: string
    name: string
    rate_ppm?: number | null
    agency?: string | null
    is_default?: boolean | null
    inactive?: boolean | null
    name_key?: string | null
    default_key?: string | null
}

interface Component {
    id: string
    book: string
    parent: string
    rate: string
    position?: number | null
}

const invalid = (field: string, message: string) => reject('tax_invalid', message, { field })
const kept = (message: string) => reject('tax_in_use', message)
const stays = (message: string) => reject('tax_inactive', message, { field: 'inactive' })

// The unique index holds the names too, but its refusal names a field that no client writes
async function checkName(
    db: Tx,
    collection: typeof AGENCIES | typeof RATES,
    record: Agency | Rate,
    old: Agency | Rate | undefined,
    taken: (name: string) => string
) {
    record.name = requireName('name', record.name, invalid)
    record.name_key = nameKey(record.name)
    if (record.name_key === old?.name_key) return
    const found = await db.find(collection, {
        where: {
            book: { _eq: record.book },
            name_key: { _eq: record.name_key },
            id: { _neq: record.id },
        },
        fields: ['book'],
        limit: 1,
    })
    if (found.length > 0) throw reject('tax_name', taken(record.name), { field: 'name' })
}

// An agency keeps an account that became inactive: the check is of an account that the write sets or changes
async function checkLiabilityAccount(db: Tx, record: Agency, old?: Agency) {
    const field = 'account'
    // The schema refuses a write with no account
    const id = record.account
    if (id === old?.account) return
    const account = await db.get('books/accounts', id, { fields: ['book', 'inactive', 'type'] })
    if (account === null) throw invalid(field, messages.AGENCY_ACCOUNT_MISSING)
    // Before a text that says something of the account
    if (account.book !== record.book) throw otherBook(field)
    if (account.inactive) throw invalid(field, messages.AGENCY_ACCOUNT_INACTIVE)
    if (account.type !== 'other_current_liability') {
        throw invalid(field, messages.AGENCY_ACCOUNT_TYPE)
    }
}

async function checkAgency(db: Tx, record: Agency, old?: Agency) {
    await checkName(db, AGENCIES, record, old, messages.agencyNameTaken)
    await checkLiabilityAccount(db, record, old)
}

// The index is named (G215), so that the count reads only the rates of the agency
async function ratesOfAgency(db: Tx, agency: string) {
    const [found] = await db.sql<{ count: number; active: number | null }>`
        SELECT count(*) AS "count", sum("inactive" IS NOT TRUE) AS "active"
        FROM "books_tax_rates" INDEXED BY "ix_books_tax_rates:agency" WHERE "agency" = ${agency}`
    return { count: found?.count ?? 0, active: found?.active ?? 0 }
}

hooks.before(AGENCIES, 'create', ({ record, db }) => checkAgency(db, record))

hooks.before(AGENCIES, 'update', async ({ record, old, db }) => {
    keepBook(record, old)
    await checkAgency(db, record, old)
    if (record.inactive && !old.inactive) {
        const { active } = await ratesOfAgency(db, record.id)
        if (active > 0) throw stays(messages.agencyActiveRatesMessage(active))
    }
})

hooks.before(AGENCIES, 'delete', async ({ record, db }) => {
    const { count } = await ratesOfAgency(db, record.id)
    if (count > 0) throw kept(messages.agencyHasRatesMessage(count))
})

hooks.beforeCommit(AGENCIES, ({ changes }) => {
    // A delete and a new insert of one id are one change, which runs no update hook
    for (const { record, old } of changes as readonly Change<typeof AGENCIES>[]) {
        if (record !== null && old !== null) keepBook(record, old)
    }
})

function keepType(record: Rate, old: Rate) {
    if (record.type !== old.type) throw invalid('type', messages.TAX_TYPE_FIXED)
}

// A rate keeps an agency that became inactive
async function checkRateAgency(db: Tx, record: Rate, old?: Rate) {
    const field = 'agency'
    const id = record.agency
    if (!id) throw invalid(field, messages.RATE_AGENCY_REQUIRED)
    if (id === old?.agency) return
    const agency = await db.get(AGENCIES, id, { fields: ['book', 'inactive'] })
    if (agency === null) throw invalid(field, messages.RATE_AGENCY_MISSING)
    if (agency.book !== record.book) throw otherBook(field)
    if (agency.inactive) throw invalid(field, messages.RATE_AGENCY_INACTIVE)
}

/** The default of a book before this write loses the mark. The one writer runs the hook: no write comes between. */
async function clearOtherDefault(db: Tx, record: Rate) {
    const found = await db.find(RATES, {
        where: {
            book: { _eq: record.book },
            default_key: { _eq: record.book },
            id: { _neq: record.id },
        },
        fields: ['book'],
        limit: 1,
    })
    for (const other of found) await db.update(RATES, other.id, { is_default: false })
}

async function setDefault(db: Tx, record: Rate, old?: Rate) {
    if (!record.is_default) {
        record.default_key = null
        return
    }
    if (old?.is_default) return
    if (record.inactive) throw invalid('is_default', messages.DEFAULT_INACTIVE)
    await clearOtherDefault(db, record)
    record.default_key = record.book
}

async function checkRate(db: Tx, record: Rate, old?: Rate) {
    // An empty choice is none: the database takes null for none, and no empty text
    record.agency ||= null
    if (old) keepType(record, old)
    if (record.type === 'group') {
        if (record.rate_ppm || record.agency) throw invalid('type', messages.GROUP_HAS_OWN)
    } else {
        await checkRateAgency(db, record, old)
    }
    await checkName(db, RATES, record, old, messages.taxNameTaken)
}

async function checkEndOfUse(db: Tx, record: Rate, old: Rate) {
    if (!record.inactive || old.inactive) return
    if (old.is_default && record.is_default) throw stays(messages.TAX_IS_DEFAULT)
    const groups = await groupsWith(db, record.id, { activeOnly: true })
    if (groups.count > 0) {
        throw stays(messages.rateInActiveGroupsMessage(groups.count, groups.name))
    }
}

hooks.before(RATES, 'create', async ({ record, db }) => {
    await checkRate(db, record)
    await setDefault(db, record)
})

hooks.before(RATES, 'update', async ({ record, old, db }) => {
    keepBook(record, old)
    await checkRate(db, record, old)
    await checkEndOfUse(db, record, old)
    await setDefault(db, record, old)
})

// Each area of documents adds its own refusal before the last statement
hooks.before(RATES, 'delete', async ({ record, db }) => {
    if (record.is_default) throw kept(messages.TAX_IS_DEFAULT)
    const groups = await groupsWith(db, record.id, { activeOnly: false })
    if (groups.count > 0) throw kept(messages.rateInGroupsMessage(groups.count, groups.name))
    await clearDefaultTaxRate(db, record.id)
})

function keepComponent(record: Component, old: Component) {
    keepBook(record, old)
    if (record.parent !== old.parent) {
        throw reject('field_fixed', FIELD_FIXED, { field: 'parent' })
    }
}

async function checkParent(db: Tx, record: Component) {
    const field = 'parent'
    const group = await db.get(RATES, record.parent, { fields: ['book', 'type'] })
    if (group === null) throw invalid(field, messages.GROUP_MISSING)
    if (group.book !== record.book) throw otherBook(field)
    if (group.type !== 'group') throw invalid(field, messages.RATE_HAS_COMPONENTS)
}

// Whether the rate is active is a check of the whole write: a save can write a rate that the group has as a new row
async function checkMember(db: Tx, record: Component, old?: Component) {
    const field = 'components'
    if (record.rate === old?.rate) return
    const rate = await db.get(RATES, record.rate, { fields: ['book', 'type'] })
    if (rate === null) throw invalid(field, messages.COMPONENT_MISSING)
    if (rate.book !== record.book) throw otherBook('rate')
    if (rate.type !== 'rate') throw invalid(field, messages.COMPONENT_IS_GROUP)
    const found = await db.find(COMPONENTS, {
        where: {
            parent: { _eq: record.parent },
            rate: { _eq: record.rate },
            id: { _neq: record.id },
        },
        fields: ['book'],
        limit: 1,
    })
    if (found.length > 0) throw invalid(field, messages.GROUP_REPEATED)
}

hooks.before(COMPONENTS, 'create', async ({ record, db }) => {
    await checkParent(db, record)
    await checkMember(db, record)
})

hooks.before(COMPONENTS, 'update', async ({ record, old, db }) => {
    keepComponent(record, old)
    await checkMember(db, record, old)
})

const valuesOf = (row: Component) => ({ rate: row.rate, position: row.position ?? 0 })

/** What the log says of one changed row, or null when no value that it names changed. */
function noteOf({ record, old }: Change<typeof COMPONENTS>) {
    const is = record && valuesOf(record)
    const was = old && valuesOf(old)
    if (is === null) return was && { op: 'delete', ...was }
    if (was === null) return { op: 'create', ...is }
    const same = is.rate === was.rate && is.position === was.position
    return same ? null : { op: 'update', ...is, old: was }
}

// An inactive rate stays in a group that has it, and no group takes one
async function checkNewMembers(db: Tx, changes: readonly Change<typeof COMPONENTS>[]) {
    const had = new Set(changes.flatMap(({ old }) => (old === null ? [] : [old.rate])))
    for (const { record } of changes) {
        if (record === null || had.has(record.rate)) continue
        const rate = await db.get(RATES, record.rate, { fields: ['inactive', 'name'] })
        if (rate?.inactive) throw invalid('components', messages.componentInactive(rate.name))
    }
}

// One run for all rows of a write, so that its cost is one time for each group. It notes the rows on the group, so that
// the hook of the rates counts them and writes them in the entry of the log, also when only the rows change
hooks.beforeCommit(COMPONENTS, async ({ changes, db }) => {
    const ofGroup = new Map<string, Change<typeof COMPONENTS>[]>()
    for (const change of changes as readonly Change<typeof COMPONENTS>[]) {
        // A delete and a new insert of one id are one change, which runs no update hook
        if (change.record !== null && change.old !== null) keepComponent(change.record, change.old)
        const row = change.record ?? change.old
        if (row === null) continue
        const group = ofGroup.get(row.parent)
        if (group) group.push(change)
        else ofGroup.set(row.parent, [change])
    }
    for (const [parent, group] of ofGroup) {
        // A group that is gone takes its rows with it
        if ((await db.get(RATES, parent, { fields: ['book'] })) === null) continue
        await checkNewMembers(db, group)
        const notes = group
            .flatMap(change => noteOf(change) ?? [])
            .sort((a, b) => a.position - b.position)
        if (notes.length === 0) continue
        const items_note = {
            rows: notes.slice(0, NOTED_ROWS),
            others: Math.max(0, notes.length - NOTED_ROWS),
        }
        await db.update(RATES, parent, { items_note }, { record: false })
    }
})

// The index is named (G215), so that the count reads only the rows of the group
async function checkRateCount(db: Tx, group: string) {
    const [found] = await db.sql<{ count: number }>`
        SELECT count(*) AS "count"
        FROM "books_tax_rate_components" INDEXED BY "ix_books_tax_rate_components:parent,rate"
        WHERE "parent" = ${group}`
    const count = found?.count ?? 0
    if (count < messages.MIN_GROUP_RATES) throw invalid('components', messages.GROUP_TOO_FEW)
    if (count > messages.MAX_GROUP_RATES) throw invalid('components', messages.GROUP_TOO_MANY)
}

/** The fields that differ, each with its two values. A new or a deleted record has no empty values. */
function changesOf(record: object | null, old: object | null) {
    const is = new Map(Object.entries(record ?? {}))
    const was = new Map(Object.entries(old ?? {}))
    return Object.fromEntries(
        LOGGED.flatMap(field => {
            const before = was.get(field) ?? null
            const after = is.get(field) ?? null
            if (before === after || (!before && !after)) return []
            return [[field, { old: before, new: after }] as const]
        })
    )
}

function verbOf(old: object | null, record: object | null) {
    if (old === null) return 'created'
    return record === null ? 'deleted' : 'updated'
}

// One save of a person is one entry of the log, with the rows of a group
hooks.beforeCommit(RATES, async ({ changes, user, db }) => {
    for (const { id, record, old } of changes as readonly Change<typeof RATES>[]) {
        // A delete and a new insert of one id are one change, which runs no update hook
        if (record !== null && old !== null) {
            keepBook(record, old)
            keepType(record, old)
        }
        if (record !== null && (await hasCleared(RATES, id))) {
            throw reject('cleared_links', LINKS_KEPT)
        }
        if (record !== null && record.type === 'group') await checkRateCount(db, id)
        const items = record?.items_note ?? null
        if (items !== null) await db.update(RATES, id, { items_note: null }, { record: false })
        const cleared = await takeCleared(RATES, id)
        const row = record ?? old
        if (user === null || row === null) continue
        const fields = changesOf(record, old)
        const isUnchanged = record !== null && old !== null && items === null
        if (isUnchanged && Object.keys(fields).length === 0) continue
        await auditEvent(db, {
            key: null,
            verb: verbOf(old, record),
            resourceType: RATES,
            resourceId: id,
            label: row.name,
            actor: user.id,
            via: viaOf(user.session),
            // The history of a deleted record finds the book here
            metadata: { book: row.book, changes: fields, items, ...cleared },
        })
    }
})
