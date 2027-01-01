// The accounts that Books makes when it needs one and the chart has none. `seed.ts` of a test imports this file too, so
// it registers no hook

import type { Tx } from 'ferrobase:server'
import { nameKey } from '@tinycld/books/shared/name-keys'

interface Kind {
    name: string
    number: string
    type: string
    detail_type: string
    /** Which of the two a present account has to be of */
    match: 'type' | 'detail_type'
}

const KINDS = {
    retained_earnings: {
        name: 'Retained earnings',
        number: '3900',
        type: 'equity',
        detail_type: 'retained_earnings',
        match: 'detail_type',
    },
    accounts_receivable: {
        name: 'Accounts receivable',
        number: '1100',
        type: 'accounts_receivable',
        detail_type: 'accounts_receivable',
        match: 'type',
    },
    accounts_payable: {
        name: 'Accounts payable',
        number: '2000',
        type: 'accounts_payable',
        detail_type: 'accounts_payable',
        match: 'type',
    },
    undeposited_funds: {
        name: 'Undeposited funds',
        number: '1200',
        type: 'other_current_asset',
        detail_type: 'undeposited_funds',
        match: 'detail_type',
    },
    inventory_asset: {
        name: 'Inventory asset',
        number: '1300',
        type: 'other_current_asset',
        detail_type: 'inventory',
        match: 'detail_type',
    },
    cost_of_goods_sold: {
        name: 'Cost of goods sold',
        number: '5000',
        type: 'cost_of_goods_sold',
        detail_type: 'supplies_materials',
        match: 'type',
    },
    inventory_shrinkage: {
        name: 'Inventory shrinkage',
        number: '5100',
        type: 'cost_of_goods_sold',
        detail_type: 'inventory_shrinkage',
        match: 'detail_type',
    },
    opening_balance_equity: {
        name: 'Opening Balance Equity',
        number: '3000',
        type: 'equity',
        detail_type: 'opening_balance_equity',
        match: 'detail_type',
    },
} satisfies Record<string, Kind>

export type AccountKind = keyof typeof KINDS

/** The first active account of the kind in chart order. There is one Retained earnings account, active or not. */
async function present(tx: Tx, book: string, kind: Kind) {
    const active = kind.detail_type === 'retained_earnings' ? {} : { inactive: { _eq: false } }
    const [found] = await tx.find('books/accounts', {
        where: { book: { _eq: book }, [kind.match]: { _eq: kind[kind.match] }, ...active },
        orderBy: [
            { field: 'number', direction: 'asc', nulls: 'last' },
            { field: 'id', direction: 'asc' },
        ],
        fields: ['book'],
        limit: 1,
    })
    return found?.id
}

async function isTaken(tx: Tx, book: string, field: 'number' | 'name_key', value: string) {
    const found = await tx.find('books/accounts', {
        where: { book: { _eq: book }, [field]: { _eq: value } },
        fields: ['book'],
        limit: 1,
    })
    return found.length > 0
}

// The name at the top of the chart that no account has: "Name", and then "Name 2", "Name 3"
async function freeName(tx: Tx, book: string, name: string) {
    for (let n = 1; ; n += 1) {
        const next = n === 1 ? name : `${name} ${n}`
        if (!(await isTaken(tx, book, 'name_key', `:${nameKey(next)}`))) return next
    }
}

// A corporation numbers its equity in another block
async function numberOf(tx: Tx, book: string, kind: Kind) {
    if (kind.detail_type !== 'retained_earnings') return kind.number
    const [settings] = await tx.find('books/settings', {
        where: { book: { _eq: book } },
        fields: ['ownership'],
        limit: 1,
    })
    return settings?.ownership === 'corporation' ? '3500' : kind.number
}

/** The id of the account of this kind of the book. In the transaction of the caller. */
export async function ensureAccount(tx: Tx, book: string, key: AccountKind): Promise<string> {
    const kind: Kind = KINDS[key]
    const there = await present(tx, book, kind)
    if (there !== undefined) return there
    const number = await numberOf(tx, book, kind)
    const made = await tx.create('books/accounts', {
        book,
        name: await freeName(tx, book, kind.name),
        number: (await isTaken(tx, book, 'number', number)) ? null : number,
        type: kind.type,
        detail_type: kind.detail_type,
    })
    return made.id
}
