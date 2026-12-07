// @vitest-environment happy-dom
import { ruleSchema, validateDefinitionForHost } from '@tinycld/core/lib/forms/definition'
import { defaultDefinitionFor, hostDefSchema } from '@tinycld/core/lib/forms/host'
import { evaluate } from '@tinycld/core/lib/forms/logic'
import { z } from '@tinycld/core/ui/form'
import { describe, expect, it } from 'vitest'
import hosts, { CUSTOMER_HOST_KEY } from '../tinycld/books/forms/hosts'
import ui from '../tinycld/books/forms/ui'
import type { BooksCustomers } from '../tinycld/books/types'

// Every column of books_customers. `satisfies` makes tsc refuse this literal when the
// row type gains or loses a column, so the host's list cannot drift from the schema.
const ALL_COLUMNS = {
    id: true,
    book: true,
    display_name: true,
    code: true,
    company: true,
    first_name: true,
    last_name: true,
    email: true,
    phone: true,
    mobile: true,
    website: true,
    parent: true,
    billing_address: true,
    shipping_address: true,
    notes: true,
    tax_exempt: true,
    exemption_reason: true,
    exemption_number: true,
    default_tax_rate: true,
    inactive: true,
    terms: true,
    form: true,
    fields: true,
    name_key: true,
    sort_key: true,
    created: true,
    updated: true,
} satisfies Record<keyof BooksCustomers, true>

const BUILTINS = [
    ['display_name', 'Display name', 'custom'],
    ['code', 'Code', 'custom'],
    ['company', 'Company name', 'text'],
    ['first_name', 'First name', 'text'],
    ['last_name', 'Last name', 'text'],
    ['email', 'Email', 'custom'],
    ['phone', 'Phone', 'custom'],
    ['mobile', 'Mobile', 'custom'],
    ['website', 'Website', 'custom'],
    ['parent', 'Parent customer', 'custom'],
    ['billing_address', 'Billing address', 'custom'],
    ['shipping_address', 'Shipping address', 'custom'],
    ['tax_exempt', 'This customer is tax exempt', 'toggle'],
    ['exemption_reason', 'Exemption reason', 'custom'],
    ['exemption_number', 'Exemption certificate number', 'text'],
    ['default_tax_rate', 'Default sales tax', 'custom'],
    ['notes', 'Notes', 'textarea'],
] as const

// The Terms built-in (spec §3.9, Q8) sits right after Default sales tax. Its label is
// not pinned here: the invoice reads only the column.
const BUILTIN_KEYS = BUILTINS.flatMap(([key]) =>
    key === 'default_tax_rate' ? [key, 'terms'] : [key]
)

const CUSTOM_COMPONENTS = {
    display_name: 'CustomerNameField',
    code: 'CustomerCodeField',
    email: 'EmailField',
    phone: 'PhoneField',
    mobile: 'PhoneField',
    website: 'WebsiteField',
    parent: 'ParentCustomerField',
    billing_address: 'BillingAddressField',
    shipping_address: 'ShippingAddressField',
    exemption_reason: 'ExemptionReasonField',
    default_tax_rate: 'TaxRateField',
    terms: 'PaymentTermsField',
}

const HALF_WIDTH = [
    'first_name',
    'last_name',
    'email',
    'phone',
    'mobile',
    'website',
    'exemption_reason',
    'exemption_number',
]

// The two rules of the default form, as the host declares them (checkpoint 8 Produces).
const TAX_RULES = [
    {
        key: 'hide_exemption',
        when: [{ field: 'tax_exempt', op: 'is_false' }],
        actions: [
            { action: 'hide', field: 'exemption_reason' },
            { action: 'hide', field: 'exemption_number' },
        ],
    },
    {
        key: 'hide_default_tax',
        when: [{ field: 'tax_exempt', op: 'is_true' }],
        actions: [{ action: 'hide', field: 'default_tax_rate' }],
    },
]

const CTX = { today: '2026-01-01', userId: 'u' }

function parsedHost() {
    const host = hosts.find(h => h.key === CUSTOMER_HOST_KEY)
    if (!host) throw new Error('no books:customer host in forms/hosts.ts')
    return hostDefSchema.parse(host)
}

function builtin(key: string) {
    const found = parsedHost().builtin.find(b => b.key === key)
    if (!found) throw new Error(`no built-in ${key}`)
    return found
}

describe('books:customer forms host', () => {
    it('parses, with its key, collection and host columns', () => {
        const host = parsedHost()
        expect(CUSTOMER_HOST_KEY).toBe('books:customer')
        expect(host.key).toBe('books:customer')
        expect(host.collection).toBe('books_customers')
        expect(host.formColumn).toBe('form')
        expect(host.fieldsColumn).toBe('fields')
        expect(host.insertCustomBefore).toBe('notes')
    })

    it('lists every books_customers column, id, form and fields included', () => {
        const host = parsedHost()
        expect([...host.columns].sort()).toEqual(Object.keys(ALL_COLUMNS).sort())
        expect(host.columns).toEqual(expect.arrayContaining(['id', 'form', 'fields']))
    })

    it('declares the built-ins in order, with labels and kinds, only Display name required', () => {
        const host = parsedHost()
        expect(host.builtin.map(b => b.key)).toEqual(BUILTIN_KEYS)
        expect(
            host.builtin.filter(b => b.key !== 'terms').map(b => [b.key, b.label, b.kind])
        ).toEqual(BUILTINS)
        expect(host.builtin.filter(b => b.required).map(b => b.key)).toEqual(['display_name'])
        expect(host.builtin.every(b => b.storage === 'column')).toBe(true)
    })

    it('draws the contact, parent, address and tax built-ins with Books components in a cell', () => {
        const host = parsedHost()
        const custom = host.builtin.filter(b => b.kind === 'custom')
        expect(Object.fromEntries(custom.map(b => [b.key, b.component]))).toEqual(CUSTOM_COMPONENTS)
        expect(custom.map(b => b.chrome)).toEqual(custom.map(() => 'cell'))
    })

    it('seeds one page with half-width pairs, Terms and Code a quarter, and every other field full width', () => {
        const definition = defaultDefinitionFor(parsedHost())
        expect(definition.pages).toHaveLength(1)
        const page = definition.pages[0].key
        expect(definition.fields.map(f => f.key)).toEqual(BUILTIN_KEYS)
        expect(definition.fields.every(f => f.page === page)).toBe(true)
        const widths = Object.fromEntries(definition.fields.map(f => [f.key, f.width]))
        const widthOf = (key: string) => {
            if (key === 'terms' || key === 'code') return 'quarter'
            return HALF_WIDTH.includes(key) ? 'half' : 'full'
        }
        expect(widths).toEqual(Object.fromEntries(BUILTIN_KEYS.map(key => [key, widthOf(key)])))
    })

    it('has a Terms built-in, a payment terms select in the terms column, right after Default sales tax', () => {
        const host = parsedHost()
        const keys = host.builtin.map(b => b.key)
        expect(keys.indexOf('terms')).toBe(keys.indexOf('default_tax_rate') + 1)
        const terms = builtin('terms')
        expect(terms.kind).toBe('custom')
        expect(terms.component).toBe('PaymentTermsField')
        expect(terms.storage).toBe('column')
        expect(terms.required).toBe(false)
        expect(host.columns).toContain('terms')
    })

    it('limits the exemption certificate number to 100 characters', () => {
        expect(builtin('exemption_number').maxLength).toBe(100)
        expect(
            parsedHost()
                .builtin.filter(b => b.maxLength !== undefined)
                .map(b => b.key)
        ).toEqual(['exemption_number'])
    })

    it('seeds the two tax rules exactly, and no other rule', () => {
        const definition = defaultDefinitionFor(parsedHost())
        expect(definition.rules).toEqual(z.array(ruleSchema).parse(TAX_RULES))
    })

    it('hides the exemption fields while the customer is not exempt, and the default tax while it is', () => {
        const definition = defaultDefinitionFor(parsedHost())
        const visibleOf = (taxExempt: boolean) => {
            const { fields } = evaluate(definition, { tax_exempt: taxExempt }, CTX)
            return ['exemption_reason', 'exemption_number', 'default_tax_rate'].map(key => [
                key,
                fields[key].visible,
            ])
        }
        expect(visibleOf(false)).toEqual([
            ['exemption_reason', false],
            ['exemption_number', false],
            ['default_tax_rate', true],
        ])
        expect(visibleOf(true)).toEqual([
            ['exemption_reason', true],
            ['exemption_number', true],
            ['default_tax_rate', false],
        ])
    })

    it('seeds a default form that passes the host checks', () => {
        const host = parsedHost()
        expect(validateDefinitionForHost(defaultDefinitionFor(host), host)).toEqual([])
    })

    it('names only components the forms UI module provides', () => {
        const host = parsedHost()
        const named = host.builtin.flatMap(b => (b.component ? [b.component] : []))
        expect(new Set(named)).toEqual(new Set(Object.values(CUSTOM_COMPONENTS)))
        for (const name of named) {
            expect(Object.keys(ui.components)).toContain(name)
            expect(ui.components[name]).toBeDefined()
        }
    })
})
