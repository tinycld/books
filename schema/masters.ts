// Customers, vendors, their contacts, products and sales tax. The longest text of each field is in
// `shared/field-limits.ts`.
//
// A client creates and changes a row only where the server has the hooks that check it, normalize it and set its keys:
// customers, vendors, their contacts, products and the items of a bundle. A delete is also open where the database
// alone keeps each row that another row names

import { bool, collection, enumOf, int, json, real, relation, text } from '@ferrobase/client/schema'
import { EXEMPTION_REASON_KEYS } from '../shared/exemption-reasons'
import { PAYMENT_TERM_KEYS } from '../shared/payment-terms'
import { PRODUCT_TYPE_KEYS } from '../shared/product-types'
import { TAX_ID_TYPE_KEYS } from '../shared/tax-id'
import { mayRead, mayWrite, ofServer } from './shared'

const ofBook = () => relation('books', { required: true, onDelete: 'restrict' })
const accountRef = () => relation('accounts', { onDelete: 'restrict' })
// A record of a form: a form with records is not deleted
const formRef = () => relation('core/forms', { onDelete: 'restrict' })
const formAnswers = () => json({ maxBytes: 64 * 1024 })
// Each is 5,000 characters of at most 4 bytes
const notes = () => text({ maxBytes: 20_000 })
const address = () => json({ maxBytes: 8 * 1024 })

const readOnly = { read: mayRead }
const readAndDelete = { read: mayRead, delete: mayWrite }
const readAndWrite = { ...readAndDelete, create: mayWrite, update: mayWrite }

/** The fields of a customer and of a vendor. */
const partyFields = () => ({
    book: ofBook(),
    display_name: text({ required: true }),
    company: text(),
    first_name: text(),
    last_name: text(),
    email: text(),
    phone: text(),
    mobile: text(),
    website: text(),
    notes: notes(),
    terms: enumOf(PAYMENT_TERM_KEYS),
    // Null only inside the create of a record, before the server makes one
    code: text(),
    inactive: bool({ default: false }),
    form: formRef(),
    fields: formAnswers(),
    name_key: text(),
    // The name with no accents, then the id: the order of a list
    sort_key: text(),
})

const partyIndexes = [
    { fields: ['book', 'name_key'], unique: true },
    { fields: ['book', 'code'], unique: true },
    { fields: ['book', 'sort_key', 'id'] },
    { fields: ['form'] },
]

const PARTY_SEARCH = ['code', 'display_name', 'company', 'email', 'phone'] as const

const customers = collection({
    fields: {
        ...partyFields(),
        parent: relation('customers', { onDelete: 'restrict' }),
        billing_address: address(),
        // Null: the billing address
        shipping_address: address(),
        tax_exempt: bool({ default: false }),
        exemption_reason: enumOf(EXEMPTION_REASON_KEYS),
        exemption_number: text(),
        default_tax_rate: relation('tax_rates', { onDelete: 'restrict' }),
    },
    indexes: [...partyIndexes, { fields: ['parent'] }, { fields: ['default_tax_rate'] }],
    search: { fields: [...PARTY_SEARCH], analyzer: 'words' },
    fieldRules: { name_key: ofServer, sort_key: ofServer },
    rules: readAndWrite,
})

const vendors = collection({
    fields: {
        ...partyFields(),
        address: address(),
        account_number: text(),
        expense_account: accountRef(),
        track_1099: bool({ default: false }),
        legal_name: text(),
        tax_id_type: enumOf(TAX_ID_TYPE_KEYS),
        tax_id: text(),
    },
    indexes: [...partyIndexes, { fields: ['expense_account'] }, { fields: ['book', 'track_1099'] }],
    // Never `tax_id`: a search would show it in part to each reader, also in a snippet
    search: { fields: [...PARTY_SEARCH, 'legal_name'], analyzer: 'words' },
    fieldRules: { name_key: ofServer, sort_key: ofServer },
    rules: readAndWrite,
})

/** A person at a customer or a vendor: exactly one of the two is set. */
const party_contacts = collection({
    fields: {
        book: ofBook(),
        customer: relation('customers', { onDelete: 'cascade' }),
        vendor: relation('vendors', { onDelete: 'cascade' }),
        name: text({ required: true }),
        role: text(),
        email: text(),
        phone: text(),
        is_primary: bool({ default: false }),
        // The kind and the id of the party when primary, else null: one primary contact for a party
        primary_key: text(),
    },
    indexes: [
        { fields: ['customer'] },
        { fields: ['vendor'] },
        { fields: ['primary_key'], unique: true },
    ],
    fieldRules: { primary_key: ofServer },
    rules: readAndWrite,
})

const products = collection({
    fields: {
        book: ofBook(),
        type: enumOf(PRODUCT_TYPE_KEYS, { required: true }),
        name: text({ required: true }),
        code: text(),
        vendor_part_no: text(),
        sales_description: text(),
        // Money is in cents
        price: int(),
        income_account: accountRef(),
        taxable: bool({ default: false }),
        purchases: bool({ default: false }),
        purchase_description: text(),
        cost: int(),
        expense_account: accountRef(),
        inactive: bool({ default: false }),
        currency: text(),
        form: formRef(),
        fields: formAnswers(),
        name_key: text(),
        sort_key: text(),
        // What changed in the items of a bundle, from one hook to the next. Null in each committed row
        items_note: json({ maxBytes: 32 * 1024 }),
        // The stock of an inventory item
        asset_account: accountRef(),
        preferred_vendor: relation('vendors', { onDelete: 'restrict' }),
        reorder_point: real(),
        opening_quantity: real(),
        opening_value: int(),
        opening_date: text(),
        quantity_on_hand: real(),
        stock_value: int(),
        quantity_on_po: real(),
        low_stock: bool({ default: false }),
    },
    indexes: [
        { fields: ['book', 'name_key'], unique: true },
        { fields: ['book', 'code'], unique: true },
        { fields: ['book', 'sort_key', 'id'] },
        { fields: ['income_account'] },
        { fields: ['expense_account'] },
        { fields: ['asset_account'] },
        { fields: ['preferred_vendor'] },
        { fields: ['form'] },
    ],
    search: {
        fields: ['code', 'name', 'vendor_part_no', 'sales_description'],
        analyzer: 'words',
    },
    fieldRules: {
        currency: ofServer,
        name_key: ofServer,
        sort_key: ofServer,
        items_note: ofServer,
        quantity_on_hand: ofServer,
        stock_value: ofServer,
        quantity_on_po: ofServer,
        low_stock: ofServer,
    },
    rules: readAndWrite,
})

const bundle_items = collection({
    fields: {
        book: ofBook(),
        bundle: relation('products', { required: true, onDelete: 'cascade' }),
        product: relation('products', { required: true, onDelete: 'restrict' }),
        // At most 2 decimals. Money never multiplies the real value
        quantity: real({ required: true }),
        position: int({ default: 0 }),
    },
    indexes: [{ fields: ['bundle', 'position'] }, { fields: ['product'] }],
    rules: readAndWrite,
})

const tax_agencies = collection({
    fields: {
        book: ofBook(),
        name: text({ required: true }),
        account: relation('accounts', { required: true, onDelete: 'restrict' }),
        inactive: bool({ default: false }),
        name_key: text(),
    },
    indexes: [{ fields: ['book', 'name_key'], unique: true }, { fields: ['account'] }],
    fieldRules: { name_key: ofServer },
    rules: readAndDelete,
})

/** A rate, or a group of rates. The two share one set of names. */
const tax_rates = collection({
    fields: {
        book: ofBook(),
        type: enumOf(['rate', 'group'], { required: true }),
        name: text({ required: true }),
        // Parts in a million: 1% is 10,000. A group has 0
        rate_ppm: int({ default: 0 }),
        agency: relation('tax_agencies', { onDelete: 'restrict' }),
        is_default: bool({ default: false }),
        inactive: bool({ default: false }),
        name_key: text(),
        // The id of the book when default, else null: one default for a book
        default_key: text(),
        items_note: json({ maxBytes: 32 * 1024 }),
    },
    indexes: [
        { fields: ['book', 'name_key'], unique: true },
        { fields: ['default_key'], unique: true },
        { fields: ['agency'] },
    ],
    fieldRules: { name_key: ofServer, default_key: ofServer, items_note: ofServer },
    // A default is not deleted, and no rule of the database says so
    rules: readOnly,
})

/** The rates of a group. `parent` is the group: `group` is a word of SQL. */
const tax_rate_components = collection({
    fields: {
        book: ofBook(),
        parent: relation('tax_rates', { required: true, onDelete: 'cascade' }),
        rate: relation('tax_rates', { required: true, onDelete: 'restrict' }),
        position: int({ default: 0 }),
    },
    indexes: [
        { fields: ['parent', 'rate'], unique: true },
        { fields: ['rate'] },
        { fields: ['book'] },
    ],
    // A group keeps at least two rates, and no rule of the database says so
    rules: readOnly,
})

export const masterCollections = {
    customers,
    vendors,
    party_contacts,
    products,
    bundle_items,
    tax_agencies,
    tax_rates,
    tax_rate_components,
}
