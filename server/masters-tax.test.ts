// Sales tax: the checks of each write of an agency, a rate, a group and its rates, one default for each book, what a
// delete of a rate clears, and the one entry of the log for a save

import { newId, type Row } from '@ferrobase/client'
import { insert, remove, rows, update } from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { type Ledger, startLedger } from '../tests/ledger-world'
import { accountRow } from './test-ledger'
import {
    componentRow,
    customerRow,
    liabilityAccount,
    ownRateRow,
    rateRow,
    writeGroup,
} from './test-masters'

const AGENCIES = 'books/tax_agencies'
const RATES = 'books/tax_rates'
const COMPONENTS = 'books/tax_rate_components'
const CUSTOMERS = 'books/customers'
const ACCOUNTS = 'books/accounts'
const LOG = 'core/audit_logs'

let ledger: Ledger
let main = ''
let second = ''
let liability = ''
let agency = ''

const refused = (reason: string, message: string, field?: string) => ({
    code: 'rejected',
    reason,
    message,
    ...(field && { field }),
})
const invalid = (message: string, field: string) => refused('tax_invalid', message, field)
const kept = (message: string) => refused('tax_in_use', message)
const stays = (message: string) => refused('tax_inactive', message, 'inactive')
const otherBook = (field: string) => ({ code: 'rejected', reason: 'book_link', field })
const fixed = (field: string) => ({ code: 'rejected', reason: 'field_fixed', field })

// A name of a test belongs to one test only
const word = () => `T${newId().slice(-14)}`

const agencyOf = (set: Row = {}) => ({
    id: newId(),
    book: main,
    name: word(),
    account: liability,
    ...set,
})
const rateOf = (set: Row = {}) => ({
    id: newId(),
    book: main,
    type: 'rate',
    name: word(),
    rate_ppm: 29_000,
    agency,
    ...set,
})

const add = async (address: string, row: Row & { id: string }) => {
    await insert(ledger.owner, address, row)
    return row.id
}
const addAgency = (set: Row = {}) => add(AGENCIES, agencyOf(set))
const addRate = (set: Row = {}) => add(RATES, rateOf(set))
const change = (address: string, id: string, set: Row) => update(ledger.owner, address, id, set)
const changeRate = (id: string, set: Row) => change(RATES, id, set)
const drop = (address: string, id: string) => remove(ledger.owner, address, id)
const stored = async (address: string, id: string) =>
    (await ledger.server.records.get(address, id)) as Row | null

type Write = Parameters<Ledger['owner']['connection']['write']>[0][number]
const write = async (ops: Write[]) => ledger.owner.connection.write(ops)
const inserted = (collection: string, row: Row & { id: string }): Write => ({
    op: 'insert',
    collection,
    row,
})
const updated = (collection: string, id: string, set: Row): Write => ({
    op: 'update',
    collection,
    id,
    set,
})
const deleted = (collection: string, id: string): Write => ({ op: 'delete', collection, id })

interface Group {
    id: string
    parts: string[]
}

/** A group and its rows in one write, as a form saves it. */
async function saveGroup(rates: string[], set: Row = {}): Promise<Group> {
    const head = rateOf({ type: 'group', rate_ppm: 0, agency: null, ...set })
    const parts = rates.map((rate, at) => componentRow(String(head.book), head.id, rate, at + 1))
    await write([inserted(RATES, head), ...parts.map(part => inserted(COMPONENTS, part))])
    return { id: head.id, parts: parts.map(part => part.id) }
}
const part = (group: string, rate: string, set: Row = {}) => ({
    ...componentRow(main, group, rate),
    ...set,
})
const ratesOf = async (group: string) =>
    (await rows(ledger.owner, COMPONENTS))
        .filter(row => row.parent === group)
        .sort((a, b) => Number(a.position) - Number(b.position))
        .map(row => row.rate)

/** The ids of the defaults of a book, so that a test sees both none and two. */
const defaultsOf = async (book: string) =>
    (await rows(ledger.owner, RATES))
        .filter(row => row.book === book && (row.is_default || row.default_key))
        .map(row => row.id)

const logOf = async (...resources: string[]) =>
    (await rows(ledger.owner, LOG)).filter(row => resources.includes(String(row.resource_id)))
const metadataOf = (entry: Row | undefined) => entry?.metadata as Row

beforeAll(async () => {
    ledger = await startLedger()
    main = ledger.books.main
    second = ledger.books.second
    liability = await liabilityAccount(ledger.server.records, main)
    agency = await addAgency()
})

afterAll(async () => {
    await ledger?.stop()
})

describe('a tax agency', () => {
    test('has a trimmed name that is once in its book', async () => {
        const name = word()
        const id = await addAgency({ name: `  ${name}  ` })
        expect((await stored(AGENCIES, id))?.name).toBe(name)
        const lower = name.toLowerCase()
        await expect(addAgency({ name: lower })).rejects.toMatchObject(
            refused('tax_name', `An agency named “${lower}” already exists.`, 'name')
        )
        // It does not meet its own name
        await change(AGENCIES, id, { name: name.toUpperCase() })
        const account = await liabilityAccount(ledger.server.records, second)
        await addAgency({ name, book: second, account })
        await expect(addAgency({ name: '  ' })).rejects.toMatchObject(
            invalid('Enter a name.', 'name')
        )
    })

    test('names an active liability account of its book', async () => {
        const field = 'account'
        // The schema refuses no account, before the hook
        for (const account of [null, '']) {
            await expect(addAgency({ account })).rejects.toMatchObject({ field })
        }
        await expect(addAgency({ account: newId() })).rejects.toMatchObject(
            invalid('The liability account does not exist.', field)
        )
        const closed = await liabilityAccount(ledger.server.records, main)
        await ledger.server.records.update(ACCOUNTS, closed, { inactive: true })
        await expect(addAgency({ account: closed })).rejects.toMatchObject(
            invalid('The liability account is inactive.', field)
        )
        const rent = await ledger.account('expense')
        await expect(addAgency({ account: rent })).rejects.toMatchObject(
            invalid('The liability account must be an Other current liability account.', field)
        )
        // The owner is an admin of both books
        const elsewhere = await liabilityAccount(ledger.server.records, second)
        await expect(addAgency({ account: elsewhere })).rejects.toMatchObject(otherBook(field))
        const id = await addAgency()
        await expect(change(AGENCIES, id, { account: elsewhere })).rejects.toMatchObject(
            otherBook(field)
        )
    })

    test('keeps an account that became inactive', async () => {
        const account = await liabilityAccount(ledger.server.records, main)
        const id = await addAgency({ account, inactive: true })
        await ledger.server.records.update(ACCOUNTS, account, { inactive: true })
        await change(AGENCIES, id, { inactive: false, name: word() })
        expect(await stored(AGENCIES, id)).toMatchObject({ account, inactive: false })
    })

    test('stays in its book, also by a delete and an insert', async () => {
        const id = await addAgency()
        const account = await liabilityAccount(ledger.server.records, second)
        const moved = agencyOf({ id, book: second, account })
        await expect(
            write([deleted(AGENCIES, id), inserted(AGENCIES, moved)])
        ).rejects.toMatchObject(fixed('book'))
    })

    test('is kept while a rate names it', async () => {
        const held = await addAgency()
        const first = await addRate({ agency: held })
        await expect(drop(AGENCIES, held)).rejects.toMatchObject(
            kept('This agency has 1 tax rate. Delete it or move it to another agency first.')
        )
        const others = [await addRate({ agency: held }), await addRate({ agency: held })]
        await changeRate(others[1] as string, { inactive: true })
        await expect(drop(AGENCIES, held)).rejects.toMatchObject(
            kept('This agency has 3 tax rates. Delete them or move them to another agency first.')
        )
        for (const id of [first, ...others]) await drop(RATES, id)
        await drop(AGENCIES, held)
    })

    test('is not inactive while an active rate names it', async () => {
        const held = await addAgency()
        const first = await addRate({ agency: held })
        const other = await addRate({ agency: held })
        const inactive = () => change(AGENCIES, held, { inactive: true })
        await expect(inactive()).rejects.toMatchObject(
            stays('Make its 2 active rates inactive first.')
        )
        await changeRate(first, { inactive: true })
        await expect(inactive()).rejects.toMatchObject(
            stays('Make its 1 active rate inactive first.')
        )
        await changeRate(other, { inactive: true })
        await inactive()
        await change(AGENCIES, held, { inactive: false })
    })
})

describe('the shape of a rate and of a group', () => {
    test('a rate has an active agency of its book', async () => {
        const field = 'agency'
        await expect(addRate({ agency: null })).rejects.toMatchObject(
            invalid('Choose an agency.', field)
        )
        await expect(addRate({ agency: newId() })).rejects.toMatchObject(
            invalid('The agency does not exist.', field)
        )
        const old = await addAgency({ inactive: true })
        await expect(addRate({ agency: old })).rejects.toMatchObject(
            invalid('The agency is inactive.', field)
        )
        const account = await liabilityAccount(ledger.server.records, second)
        const elsewhere = await addAgency({ book: second, account })
        await expect(addRate({ agency: elsewhere })).rejects.toMatchObject(otherBook(field))
    })

    test('a rate keeps an agency that became inactive', async () => {
        const held = await addAgency()
        const id = await addRate({ agency: held })
        await changeRate(id, { inactive: true })
        await change(AGENCIES, held, { inactive: true })
        await changeRate(id, { name: word(), inactive: false })
    })

    test('a rate holds no rates', async () => {
        const id = await addRate()
        const other = await addRate()
        await expect(add(COMPONENTS, part(id, other))).rejects.toMatchObject(
            invalid('A tax rate holds no other rates.', 'parent')
        )
    })

    test('a group has no rate or agency of its own', async () => {
        const two = [await addRate(), await addRate()]
        const own = invalid('A group has no rate or agency of its own.', 'type')
        await expect(saveGroup(two, { rate_ppm: 10_000 })).rejects.toMatchObject(own)
        await expect(saveGroup(two, { agency })).rejects.toMatchObject(own)
    })

    test('a group has two to ten rates', async () => {
        const few = invalid('Choose at least two rates.', 'components')
        const one = await addRate()
        await expect(saveGroup([])).rejects.toMatchObject(few)
        await expect(saveGroup([one])).rejects.toMatchObject(few)
        const eleven: string[] = []
        for (let at = 0; at < 11; at++) eleven.push(await addRate())
        await expect(saveGroup(eleven)).rejects.toMatchObject(
            invalid('A group holds at most ten rates.', 'components')
        )
        const ten = await saveGroup(eleven.slice(1))
        await expect(add(COMPONENTS, part(ten.id, eleven[0] as string))).rejects.toMatchObject(
            invalid('A group holds at most ten rates.', 'components')
        )
    })

    test('a group keeps two rates, also when only its rows change', async () => {
        const group = await saveGroup([await addRate(), await addRate()])
        const few = invalid('Choose at least two rates.', 'components')
        await expect(drop(COMPONENTS, group.parts[0] as string)).rejects.toMatchObject(few)
        expect(await ratesOf(group.id)).toHaveLength(2)
    })

    test('a group has each rate one time, and only rates of its book', async () => {
        const [first, second_] = [await addRate(), await addRate()]
        await expect(saveGroup([first, first, second_])).rejects.toMatchObject(
            invalid('Each rate can be in a group once.', 'components')
        )
        const pair = await saveGroup([first, second_])
        await expect(saveGroup([first, pair.id])).rejects.toMatchObject(
            invalid('A group cannot contain another group.', 'components')
        )
        await expect(saveGroup([first, newId()])).rejects.toMatchObject(
            invalid('A rate in this group does not exist.', 'components')
        )
        const elsewhere = (
            await ledger.server.records.create(
                RATES,
                await ownRateRow(ledger.server.records, second)
            )
        ).id
        // The owner is an admin of both books
        await expect(saveGroup([first, elsewhere])).rejects.toMatchObject(otherBook('rate'))
        const there = await writeGroup(ledger.server, second, [
            elsewhere,
            (
                await ledger.server.records.create(
                    RATES,
                    await ownRateRow(ledger.server.records, second)
                )
            ).id,
        ])
        await expect(add(COMPONENTS, part(there.group.id, first))).rejects.toMatchObject(
            otherBook('parent')
        )
    })

    test('a group keeps an inactive rate and takes none', async () => {
        const [a, b, c, d] = [await addRate(), await addRate(), await addRate(), await addRate()]
        const group = await saveGroup([a, b])
        const name = String((await stored(RATES, d))?.name)
        await changeRate(group.id, { inactive: true })
        await changeRate(b, { inactive: true })
        await changeRate(d, { inactive: true })
        await changeRate(group.id, { inactive: false })
        await changeRate(group.id, { name: word() })
        await add(COMPONENTS, part(group.id, c, { position: 3 }))
        const inactive = invalid(`“${name}” is inactive.`, 'components')
        await expect(add(COMPONENTS, part(group.id, d))).rejects.toMatchObject(inactive)
        await expect(saveGroup([a, d])).rejects.toMatchObject(inactive)
        // A save that writes a kept rate again as a new row
        await write([
            deleted(COMPONENTS, group.parts[1] as string),
            inserted(COMPONENTS, part(group.id, b, { position: 2 })),
        ])
        expect(await ratesOf(group.id)).toEqual([a, b, c])
    })

    test('a row of a group stays in its group and its book', async () => {
        const [a, b] = [await addRate(), await addRate()]
        const group = await saveGroup([a, b])
        const other = await saveGroup([a, b])
        const id = group.parts[0] as string
        await expect(change(COMPONENTS, id, { parent: other.id })).rejects.toMatchObject(
            fixed('parent')
        )
        // A rate that the other group does not have, so that no other check refuses first
        const c = await addRate()
        await expect(
            write([deleted(COMPONENTS, id), inserted(COMPONENTS, part(other.id, c, { id }))])
        ).rejects.toMatchObject(fixed('parent'))
    })

    test('a rate stays a rate and a group stays a group', async () => {
        const id = await addRate()
        const group = await saveGroup([await addRate(), await addRate()])
        const same = invalid('A tax rate stays a rate and a group stays a group.', 'type')
        await expect(changeRate(id, { type: 'group' })).rejects.toMatchObject(same)
        await expect(changeRate(group.id, { type: 'rate' })).rejects.toMatchObject(same)
        const again = rateOf({ id, type: 'group', rate_ppm: 0, agency: null })
        await expect(write([deleted(RATES, id), inserted(RATES, again)])).rejects.toMatchObject(
            same
        )
    })

    test('rates and groups have one set of names', async () => {
        const [city, transit, combined] = [word(), word(), word()]
        const a = await addRate({ name: city })
        const b = await addRate({ name: transit })
        await saveGroup([a, b], { name: combined })
        const taken = (name: string) =>
            refused('tax_name', `A tax rate or group named “${name}” already exists.`, 'name')
        const upper = city.toUpperCase()
        await expect(saveGroup([a, b], { name: upper })).rejects.toMatchObject(taken(upper))
        await expect(addRate({ name: combined })).rejects.toMatchObject(taken(combined))
        await expect(changeRate(b, { name: city })).rejects.toMatchObject(taken(city))
    })

    test.each([1_000_001, -1])('takes no rate of %i ppm', async rate_ppm => {
        await expect(addRate({ rate_ppm })).rejects.toMatchObject(
            refused('field_limit', 'Enter a rate from 0% to 100%.', 'rate_ppm')
        )
    })
})

describe('the default of a book', () => {
    const onlyActive = invalid('Only an active rate or group can be the default.', 'is_default')
    const isDefault = 'This is the default for new sales. Choose another default first.'
    const makeDefault = (id: string) => changeRate(id, { is_default: true })

    test('a new default clears the old one', async () => {
        const a = await addRate({ is_default: true })
        const b = await addRate()
        expect(await defaultsOf(main)).toEqual([a])
        await makeDefault(b)
        expect(await defaultsOf(main)).toEqual([b])
        const group = await saveGroup([a, b], { is_default: true })
        expect(await defaultsOf(main)).toEqual([group.id])
        const retired = await addRate({ inactive: true })
        await expect(makeDefault(retired)).rejects.toMatchObject(onlyActive)
        await expect(addRate({ is_default: true, inactive: true })).rejects.toMatchObject(
            onlyActive
        )
        expect(await defaultsOf(main)).toEqual([group.id])
        await changeRate(group.id, { is_default: false })
        expect(await defaultsOf(main)).toEqual([])
    })

    test('each book has its own default', async () => {
        const a = await addRate()
        await makeDefault(a)
        const row = await ownRateRow(ledger.server.records, second, { is_default: true })
        const other = (await ledger.server.records.create(RATES, row)).id
        expect(await defaultsOf(main)).toEqual([a])
        expect(await defaultsOf(second)).toEqual([other])
    })

    test('two writes at one time leave one default', async () => {
        const [a, b, c] = [await addRate(), await addRate(), await addRate()]
        await Promise.all([makeDefault(a), makeDefault(b)])
        expect(await defaultsOf(main)).toHaveLength(1)
        await write([
            updated(RATES, a, { is_default: true }),
            updated(RATES, b, { is_default: true }),
            updated(RATES, c, { is_default: true }),
        ])
        expect(await defaultsOf(main)).toEqual([c])
    })

    test('a delete and an insert of the default is refused', async () => {
        const a = await addRate()
        await makeDefault(a)
        await expect(
            write([deleted(RATES, a), inserted(RATES, rateOf({ id: a }))])
        ).rejects.toMatchObject(kept(isDefault))
        expect(await defaultsOf(main)).toEqual([a])
    })

    test('a default that a delete and an insert make clears the old one', async () => {
        const a = await addRate()
        const b = await addRate()
        await makeDefault(a)
        await write([deleted(RATES, b), inserted(RATES, rateOf({ id: b, is_default: true }))])
        expect(await defaultsOf(main)).toEqual([b])
    })

    test('a default group that loses a rate stays as it was', async () => {
        const group = await saveGroup([await addRate(), await addRate()], { is_default: true })
        await expect(drop(COMPONENTS, group.parts[1] as string)).rejects.toMatchObject(
            invalid('Choose at least two rates.', 'components')
        )
        expect(await defaultsOf(main)).toEqual([group.id])
        expect(await ratesOf(group.id)).toHaveLength(2)
    })

    // A write past the hooks: the unique index holds one default too
    test('the database holds one default of a book', async () => {
        const first = await addRate()
        const other = await addRate()
        await makeDefault(first)
        expect(() =>
            ledger.raw('UPDATE books_tax_rates SET default_key = ? WHERE id = ?', main, other)
        ).toThrow(/UNIQUE constraint failed: books_tax_rates.default_key/)
    })

    test('the default is not inactive and not deleted', async () => {
        const a = await addRate()
        await makeDefault(a)
        await expect(changeRate(a, { inactive: true })).rejects.toMatchObject(stays(isDefault))
        await expect(drop(RATES, a)).rejects.toMatchObject(kept(isDefault))
        const group = await saveGroup([await addRate(), await addRate()], { is_default: true })
        await expect(changeRate(group.id, { inactive: true })).rejects.toMatchObject(
            stays(isDefault)
        )
        await expect(drop(RATES, group.id)).rejects.toMatchObject(kept(isDefault))
        // A write that also takes the default away
        await changeRate(group.id, { inactive: true, is_default: false })
    })
})

describe('the delete and the end of use of a rate', () => {
    test('a rate in a group is not deleted', async () => {
        const [a, b, c] = [await addRate(), await addRate(), await addRate()]
        const name = word()
        const metro = await saveGroup([a, b, c], { name })
        await expect(drop(RATES, a)).rejects.toMatchObject(
            kept(`This rate is in the group “${name}”. Remove it from the group first.`)
        )
        await saveGroup([b, c], { inactive: true })
        await expect(drop(RATES, b)).rejects.toMatchObject(
            kept('This rate is in 2 groups. Remove it from them first.')
        )
        expect(await ratesOf(metro.id)).toEqual([a, b, c])
    })

    test('a group is deleted with its rows', async () => {
        const group = await saveGroup([await addRate(), await addRate()])
        await drop(RATES, group.id)
        expect(await stored(COMPONENTS, group.parts[0] as string)).toBeNull()
    })

    test('a rate of an active group is not inactive', async () => {
        const [a, b, c, old] = [await addRate(), await addRate(), await addRate(), await addRate()]
        const name = word()
        await saveGroup([a, b], { name })
        await saveGroup([b, c])
        await saveGroup([c, old], { inactive: true })
        const inactive = (id: string) => changeRate(id, { inactive: true })
        await expect(inactive(a)).rejects.toMatchObject(
            stays(`Remove it from the group “${name}” or make the group inactive first.`)
        )
        await expect(inactive(b)).rejects.toMatchObject(
            stays('Remove it from its 2 active groups or make them inactive first.')
        )
        // In an inactive group only
        await inactive(old)
    })

    const addCustomer = async (set: Row) => {
        const { name_key: _, ...row } = customerRow(main, set) as Row & { id: string }
        const { code: __, ...client } = row as Row & { id: string }
        return add(CUSTOMERS, client)
    }
    const taxOfCustomer = async (id: string) => (await stored(CUSTOMERS, id))?.default_tax_rate

    test('a delete clears the default of customers, with its count in the log', async () => {
        const id = await addRate()
        const stays_ = await addRate()
        const first = await addCustomer({ default_tax_rate: id })
        const other = await addCustomer({ default_tax_rate: id })
        const control = await addCustomer({ default_tax_rate: stays_ })
        await drop(RATES, id)
        expect(await taxOfCustomer(first)).toBeNull()
        expect(await taxOfCustomer(other)).toBeNull()
        expect(await taxOfCustomer(control)).toBe(stays_)
        const entry = (await logOf(id)).find(row => row.verb === 'deleted')
        expect(metadataOf(entry)).toMatchObject({ book: main, cleared_customers: 2 })
    })

    test('a delete of a group clears the default of customers', async () => {
        const group = await saveGroup([await addRate(), await addRate()])
        const customer = await addCustomer({ default_tax_rate: group.id })
        await drop(RATES, group.id)
        expect(await taxOfCustomer(customer)).toBeNull()
    })

    test('a delete and an insert of a rate of a customer is refused', async () => {
        const id = await addRate()
        const customer = await addCustomer({ default_tax_rate: id })
        await expect(
            write([deleted(RATES, id), inserted(RATES, rateOf({ id }))])
        ).rejects.toMatchObject({ code: 'rejected', reason: 'cleared_links' })
        expect(await taxOfCustomer(customer)).toBe(id)
        // A write that failed leaves no note for a later delete
        await write([updated(CUSTOMERS, customer, { default_tax_rate: null }), deleted(RATES, id)])
        const entry = (await logOf(id)).find(row => row.verb === 'deleted')
        expect(metadataOf(entry)).not.toHaveProperty('cleared_customers')
    })
})

describe('the log of a save', () => {
    const changed = (entries: Row[]) => entries.filter(row => row.verb === 'updated')

    test('a group with its rates is one entry', async () => {
        const [a, b, c] = [await addRate(), await addRate(), await addRate()]
        const name = word()
        const group = await saveGroup([a, b], { name })
        const [made, ...more] = await logOf(group.id, ...group.parts)
        expect(more).toEqual([])
        expect(made).toMatchObject({
            verb: 'created',
            resource_label: name,
            resource_id: group.id,
        })
        expect(metadataOf(made)).toMatchObject({
            book: main,
            items: {
                rows: [
                    { op: 'create', rate: a, position: 1 },
                    { op: 'create', rate: b, position: 2 },
                ],
                others: 0,
            },
        })
        // Only the rows change
        const third = part(group.id, c, { position: 3 })
        await add(COMPONENTS, third)
        const [entry, ...others] = changed(await logOf(group.id, third.id))
        expect(others).toEqual([])
        expect(metadataOf(entry)).toEqual({
            book: main,
            changes: {},
            items: { rows: [{ op: 'create', rate: c, position: 3 }], others: 0 },
        })
        expect((await stored(RATES, group.id))?.items_note).toBeNull()
    })

    test('a rate is one entry with its changes, and its history stays after its delete', async () => {
        const id = await addRate()
        await changeRate(id, { rate_ppm: 30_000 })
        const [entry, ...more] = changed(await logOf(id))
        expect(more).toEqual([])
        expect(metadataOf(entry)).toEqual({
            book: main,
            changes: { rate_ppm: { old: 29_000, new: 30_000 } },
            items: null,
        })
        await drop(RATES, id)
        const gone = (await logOf(id)).find(row => row.verb === 'deleted')
        expect(metadataOf(gone).book).toBe(main)
        expect(JSON.stringify(await logOf(id))).not.toContain('name_key')
        expect(JSON.stringify(await logOf(id))).not.toContain('default_key')
    })

    test('a default that moves has an entry for each of the two rates', async () => {
        const a = await addRate({ is_default: true })
        const b = await addRate()
        await changeRate(b, { is_default: true })
        expect(changed(await logOf(a)).map(row => metadataOf(row).changes)).toContainEqual({
            is_default: { old: true, new: false },
        })
        expect(changed(await logOf(b)).map(row => metadataOf(row).changes)).toEqual([
            { is_default: { old: false, new: true } },
        ])
    })

    test('a write of server code with no person has no entry', async () => {
        const row = rateRow(main, { agency })
        await ledger.server.records.create(RATES, row)
        expect(await logOf(row.id)).toEqual([])
        expect(await logOf(agency)).not.toEqual([])
    })

    // An account that an agency names keeps its type: the control of the refusals of the accounts
    test('the account of an agency keeps its type', async () => {
        const account = await liabilityAccount(ledger.server.records, main)
        await addAgency({ account })
        const row = accountRow(main)
        await expect(
            ledger.server.records.update(ACCOUNTS, account, {
                type: row.type,
                detail_type: row.detail_type,
            })
        ).rejects.toThrow('so it stays an Other current liability account')
    })
})
