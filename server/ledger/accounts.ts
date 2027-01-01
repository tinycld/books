// The checks of each write of an account, also of server code, and the fields that only the server writes.
// `live.ts` asks before this file whether the caller may write

import { hooks, reject, type Tx } from 'ferrobase:server'
import {
    ACCOUNT_CURRENCY_FIXED,
    ACCOUNT_CYCLE,
    ACCOUNT_NAME_REQUIRED,
    ACCOUNT_NAME_TAKEN,
    ACCOUNT_NUMBER_TAKEN,
    ACCOUNT_PARENT_ACTIVE_FIRST,
    ACCOUNT_PARENT_INACTIVE,
    ACCOUNT_PARENT_MISSING,
    accountDepthMessage,
    accountDetailTypeMessage,
    accountParentTypeMessage,
    accountSubAccountsMessage,
    accountTypeMessage,
    BOX_NEEDS_EXPENSE_TYPE,
    inactiveRefusalMessage,
    NEEDS_RETAINED_EARNINGS,
    SECOND_RETAINED_EARNINGS,
    typeLockMessage,
} from '@tinycld/books/shared/account-messages'
import { maxAccountDepth } from '@tinycld/books/shared/account-tree'
import { accountTypeDef } from '@tinycld/books/shared/account-types'
import { FIELD_FIXED } from '@tinycld/books/shared/messages'
import { hasVisibleText, nameKey } from '@tinycld/books/shared/name-keys'
import { accountUses, countLines } from './account-uses'
import { levelsFrom, setFullNames } from './sql'

const RETAINED = 'retained_earnings'

interface Keys {
    name_key?: string | null
    number?: string | null
}

interface Account {
    id: string
    book: string
    parent?: string | null
    name: string
    number?: string | null
    type: string
    detail_type: string
    inactive?: boolean | null
    form_1099_box?: string | null
    currency?: string | null
}

const refuse = (code: string, message: string, field: string) =>
    reject(`account_${code}`, message, { field })

async function countChildren(db: Tx, parent: string, activeOnly = false) {
    const [found] = await db.aggregate('books/accounts', {
        where: { parent: { _eq: parent }, ...(activeOnly && { inactive: { _eq: false } }) },
        measures: [{ fn: 'count', as: 'count' }],
    })
    return Number(found?.values.count ?? 0)
}

function checkKind(record: Account) {
    const type = accountTypeDef(record.type)
    if (!type) throw refuse('type', accountTypeMessage(record.type), 'type')
    if (!type.detailTypes.some(detail => detail.key === record.detail_type)) {
        const message = accountDetailTypeMessage(record.detail_type, type.label)
        throw refuse('detail_type', message, 'detail_type')
    }
    if (record.form_1099_box && type.group !== 'expense') {
        throw refuse('form_1099_box', BOX_NEEDS_EXPENSE_TYPE, 'form_1099_box')
    }
}

const needsRetained = () => refuse('detail_type', NEEDS_RETAINED_EARNINGS, 'detail_type')

// A chart has at most one Retained earnings account, and it stays one
async function checkRetained(db: Tx, record: Account, old?: Account) {
    if (old?.detail_type === RETAINED) {
        const changed = record.type !== old.type || record.detail_type !== old.detail_type
        if (changed || (record.inactive && !old.inactive)) throw needsRetained()
        return
    }
    if (record.detail_type !== RETAINED) return
    if (record.inactive) throw needsRetained()
    const other = await db.find('books/accounts', {
        where: { book: { _eq: record.book }, detail_type: { _eq: RETAINED } },
        fields: ['book'],
        limit: 1,
    })
    if (other.length > 0) {
        throw refuse('detail_type', SECOND_RETAINED_EARNINGS, 'detail_type')
    }
}

/** The parent and the accounts above it. Refuses a parent that is not of the book, and a loop. */
async function ancestorsOf(db: Tx, record: Account) {
    const chain: { type: string; inactive?: boolean | null }[] = []
    let next = record.parent
    while (next) {
        if (next === record.id) throw refuse('parent', ACCOUNT_CYCLE, 'parent')
        if (chain.length >= maxAccountDepth) {
            throw refuse('parent', accountDepthMessage(maxAccountDepth), 'parent')
        }
        const above = await db.get('books/accounts', next, {
            fields: ['book', 'parent', 'type', 'inactive'],
        })
        if (above === null || above.book !== record.book) {
            throw refuse('parent', ACCOUNT_PARENT_MISSING, 'parent')
        }
        chain.push(above)
        next = above.parent
    }
    return chain
}

// The type and the place in the chart, of a write that changes one of them
async function checkParent(db: Tx, record: Account, old?: Account) {
    const moved = !old || (record.parent ?? null) !== (old.parent ?? null)
    if (!record.parent || (!moved && record.type === old?.type)) return
    const chain = await ancestorsOf(db, record)
    const parentType = chain[0]?.type ?? ''
    if (parentType !== record.type) {
        const label = accountTypeDef(parentType)?.label ?? parentType
        throw refuse('parent', accountParentTypeMessage(label), 'parent')
    }
    if (!moved) return
    const below = old ? await levelsFrom(db, record.id, maxAccountDepth) : 1
    if (chain.length + below > maxAccountDepth) {
        throw refuse('parent', accountDepthMessage(maxAccountDepth), 'parent')
    }
}

// Only a write that makes an active account below an inactive one is refused, and not each later write of such a row
async function checkActiveParent(db: Tx, record: Account, old?: Account) {
    if (record.inactive || !record.parent) return
    const moved = !old || record.parent !== old.parent
    if (!moved && !old.inactive) return
    const parent = await db.get('books/accounts', record.parent, { fields: ['inactive'] })
    if (!parent?.inactive) return
    if (moved) throw refuse('inactive', ACCOUNT_PARENT_INACTIVE, 'parent')
    throw refuse('inactive', ACCOUNT_PARENT_ACTIVE_FIRST, 'inactive')
}

async function checkChange(db: Tx, record: Account, old: Account) {
    if (record.type !== old.type) {
        const usage = {
            lines: await countLines(db, record.id),
            children: await countChildren(db, record.id),
        }
        const message = typeLockMessage(usage)
        if (message !== null) throw refuse('type', message, 'type')
        for (const use of accountUses) {
            const locked = await use.typeLock?.(db, record.id)
            if (locked) throw refuse('type', locked, 'type')
        }
    }
    if (record.inactive && !old.inactive) {
        const active = await countChildren(db, record.id, true)
        if (active > 0) throw refuse('inactive', inactiveRefusalMessage(active), 'inactive')
        for (const use of accountUses) {
            const locked = await use.inactiveLock?.(db, record.id)
            if (locked) throw refuse('inactive', locked, 'inactive')
        }
    }
}

// An empty number and an empty parent are none: the unique index of the numbers holds no two empty texts
function normalize(record: Account) {
    if (!record.number) record.number = null
    if (!record.parent) record.parent = null
}

// `required` of the schema permits a name that nobody sees
function requireName(record: Account) {
    if (!hasVisibleText(record.name)) throw refuse('name', ACCOUNT_NAME_REQUIRED, 'name')
}

/** One name is once below one parent, in each case of the letters. The index of `name_key` holds that. */
const setNameKey = (record: Account & { name_key?: string | null }) => {
    record.name_key = `${record.parent ?? ''}:${nameKey(record.name)}`
}

async function isOfAnother(db: Tx, record: Account, field: 'name_key' | 'number', value: string) {
    const found = await db.find('books/accounts', {
        where: { book: { _eq: record.book }, [field]: { _eq: value }, id: { _neq: record.id } },
        fields: ['book'],
        limit: 1,
    })
    return found.length > 0
}

// The unique indexes hold this too, but their refusal names a field that no client writes. The one writer runs the
// hook, so no other write comes between the read and the write
async function checkTaken(db: Tx, record: Account & { name_key?: string | null }, old?: Keys) {
    const key = record.name_key
    if (key && key !== old?.name_key && (await isOfAnother(db, record, 'name_key', key))) {
        throw refuse('name', ACCOUNT_NAME_TAKEN, 'name')
    }
    const { number } = record
    if (number && number !== old?.number && (await isOfAnother(db, record, 'number', number))) {
        throw refuse('number', ACCOUNT_NUMBER_TAKEN, 'number')
    }
}

hooks.before('books/accounts', 'create', async ({ record, db }) => {
    normalize(record)
    const [settings] = await db.find('books/settings', {
        where: { book: { _eq: record.book } },
        fields: ['currency'],
        limit: 1,
    })
    if (settings) record.currency = settings.currency
    // The `beforeCommit` hook sets the path of a sub-account, after the last write of its parents
    record.full_name = record.name
    requireName(record)
    checkKind(record)
    await checkRetained(db, record)
    await checkParent(db, record)
    await checkActiveParent(db, record)
    setNameKey(record)
    await checkTaken(db, record)
})

hooks.before('books/accounts', 'update', async ({ record, old, db }) => {
    // The update rule asks for the right in the old and the new book, and an account stays in its book
    if (record.book !== old.book) throw reject('field_fixed', FIELD_FIXED, { field: 'book' })
    normalize(record)
    if (record.currency !== old.currency) {
        throw refuse('currency', ACCOUNT_CURRENCY_FIXED, 'currency')
    }
    requireName(record)
    checkKind(record)
    await checkRetained(db, record, old)
    await checkParent(db, record, old)
    await checkActiveParent(db, record, old)
    await checkChange(db, record, old)
    setNameKey(record)
    await checkTaken(db, record, old)
})

hooks.before('books/accounts', 'delete', async ({ record, db }) => {
    if (record.detail_type === RETAINED) throw needsRetained()
    for (const use of accountUses) {
        const count = await use.count(db, record.id)
        if (count > 0) throw reject('account_in_use', count === 1 ? use.one : use.many(count))
    }
    const children = await countChildren(db, record.id)
    if (children > 0) throw reject('account_in_use', accountSubAccountsMessage(children))
})

// One statement for each book of the write, after its last change
hooks.beforeCommit('books/accounts', async ({ changes, db }) => {
    const books = new Set<string>()
    for (const { operation, record, old } of changes) {
        if (record === null) continue
        const moved = record.name !== old?.name || record.parent !== old?.parent
        if (operation === 'create' || moved) books.add(record.book)
    }
    for (const book of books) await setFullNames(db, book)
})
