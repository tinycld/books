// The form hosts of customers, vendors and products: their built-in fields and the layout of the first form. The
// server binds them, and the app draws them

import type { FormHostDefInput } from '@tinycld/core/shared/lib/forms/host'

type Builtin = FormHostDefInput['builtin'][number]

const text = (key: string, label: string): Builtin => ({
    key,
    label,
    kind: 'text',
    storage: 'column',
    required: false,
})

// A built-in that the app draws with a component of its own
const custom = (key: string, label: string, component: string): Builtin => ({
    key,
    label,
    kind: 'custom',
    storage: 'column',
    required: false,
    component,
    chrome: 'cell',
})

const toggle = (key: string, label: string): Builtin => ({
    key,
    label,
    kind: 'toggle',
    storage: 'column',
    required: false,
})

// The columns of a customer and of a vendor. A custom key of a form never shadows one
const PARTY_COLUMNS = [
    'id',
    'book',
    'display_name',
    'code',
    'company',
    'first_name',
    'last_name',
    'email',
    'phone',
    'mobile',
    'website',
    'notes',
    'terms',
    'inactive',
    'form',
    'fields',
    'name_key',
    'sort_key',
]

const contactFields = [
    text('company', 'Company name'),
    text('first_name', 'First name'),
    text('last_name', 'Last name'),
    custom('email', 'Email', 'EmailField'),
    custom('phone', 'Phone', 'PhoneField'),
    custom('mobile', 'Mobile', 'PhoneField'),
    custom('website', 'Website', 'WebsiteField'),
]

const notes: Builtin = {
    key: 'notes',
    label: 'Notes',
    kind: 'textarea',
    storage: 'column',
    required: false,
}

const half = { width: 'half' as const }
const CONTACT_LAYOUT = {
    code: { width: 'quarter' as const },
    first_name: half,
    last_name: half,
    email: half,
    phone: half,
    mobile: half,
    website: half,
}

export const customerHost: FormHostDefInput = {
    key: 'books:customer',
    label: 'Customer',
    collection: 'books/customers',
    formColumn: 'form',
    fieldsColumn: 'fields',
    columns: [
        ...PARTY_COLUMNS,
        'parent',
        'billing_address',
        'shipping_address',
        'tax_exempt',
        'exemption_reason',
        'exemption_number',
        'default_tax_rate',
    ],
    builtin: [
        { ...custom('display_name', 'Display name', 'CustomerNameField'), required: true },
        custom('code', 'Code', 'CustomerCodeField'),
        ...contactFields,
        custom('parent', 'Parent customer', 'ParentCustomerField'),
        custom('billing_address', 'Billing address', 'BillingAddressField'),
        custom('shipping_address', 'Shipping address', 'ShippingAddressField'),
        toggle('tax_exempt', 'This customer is tax exempt'),
        custom('exemption_reason', 'Exemption reason', 'ExemptionReasonField'),
        { ...text('exemption_number', 'Exemption certificate number'), maxLength: 100 },
        custom('default_tax_rate', 'Default sales tax', 'TaxRateField'),
        custom('terms', 'Payment terms', 'PaymentTermsField'),
        notes,
    ],
    insertCustomBefore: 'notes',
    layout: {
        pages: [{ key: 'main', title: 'Customer' }],
        fields: {
            ...CONTACT_LAYOUT,
            exemption_reason: half,
            exemption_number: half,
            terms: { width: 'quarter' },
        },
        rules: [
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
        ],
    },
}

export const vendorHost: FormHostDefInput = {
    key: 'books:vendor',
    label: 'Vendor',
    collection: 'books/vendors',
    formColumn: 'form',
    fieldsColumn: 'fields',
    columns: [
        ...PARTY_COLUMNS,
        'address',
        'account_number',
        'expense_account',
        'track_1099',
        'legal_name',
        'tax_id_type',
        'tax_id',
    ],
    builtin: [
        { ...custom('display_name', 'Display name', 'VendorNameField'), required: true },
        custom('code', 'Code', 'VendorCodeField'),
        ...contactFields,
        custom('address', 'Address', 'VendorAddressField'),
        custom('terms', 'Payment terms', 'PaymentTermsField'),
        custom('account_number', 'Account number', 'AccountNumberField'),
        custom('expense_account', 'Default expense account', 'ExpenseAccountField'),
        toggle('track_1099', 'Track payments for 1099'),
        custom('legal_name', 'Legal name', 'LegalNameField'),
        custom('tax_id_type', 'Tax ID type', 'TaxIdTypeField'),
        custom('tax_id', 'Tax ID', 'TaxIdField'),
        notes,
    ],
    insertCustomBefore: 'notes',
    layout: {
        pages: [{ key: 'main', title: 'Vendor' }],
        fields: {
            ...CONTACT_LAYOUT,
            terms: half,
            account_number: half,
            tax_id_type: half,
            tax_id: half,
        },
        rules: [
            {
                key: 'hide_1099_details',
                when: [{ field: 'track_1099', op: 'is_false' }],
                actions: [
                    { action: 'hide', field: 'legal_name' },
                    { action: 'hide', field: 'tax_id_type' },
                    { action: 'hide', field: 'tax_id' },
                ],
            },
        ],
    },
}

const textarea = (key: string, label: string): Builtin => ({
    key,
    label,
    kind: 'textarea',
    storage: 'column',
    required: false,
})

const money = (key: string, label: string) => custom(key, label, 'MoneyField')
const third = { width: 'third' as const }

export const productHost: FormHostDefInput = {
    key: 'books:product',
    label: 'Product or service',
    collection: 'books/products',
    formColumn: 'form',
    fieldsColumn: 'fields',
    columns: [
        'id',
        'book',
        'type',
        'name',
        'code',
        'vendor_part_no',
        'sales_description',
        'price',
        'income_account',
        'taxable',
        'purchases',
        'purchase_description',
        'cost',
        'expense_account',
        'inactive',
        'currency',
        'form',
        'fields',
        'name_key',
        'sort_key',
        'items_note',
        'asset_account',
        'preferred_vendor',
        'reorder_point',
        'opening_quantity',
        'opening_value',
        'opening_date',
        'quantity_on_hand',
        'stock_value',
        'quantity_on_po',
        'low_stock',
    ],
    builtin: [
        { ...custom('type', 'Type', 'ProductTypeField'), required: true },
        { ...custom('name', 'Name', 'ProductNameField'), required: true },
        custom('code', 'Code', 'ProductCodeField'),
        text('vendor_part_no', 'Vendor part no.'),
        textarea('sales_description', 'Sales description'),
        {
            key: 'items',
            label: 'Bundle items',
            kind: 'table',
            storage: 'rows',
            required: false,
            columns: [
                {
                    key: 'product',
                    label: 'Product or service',
                    kind: 'text',
                    required: true,
                    component: 'BundleProductCell',
                },
                {
                    key: 'quantity',
                    label: 'Qty',
                    kind: 'number',
                    required: true,
                    min: 0.01,
                    max: 1_000_000,
                },
            ],
        },
        money('price', 'Sales price'),
        custom('income_account', 'Income account', 'IncomeAccountField'),
        toggle('taxable', 'Taxable'),
        toggle('purchases', 'I purchase this from a vendor'),
        textarea('purchase_description', 'Purchase description'),
        money('cost', 'Cost'),
        custom('expense_account', 'Expense account', 'ExpenseAccountField'),
        custom('asset_account', 'Inventory asset account', 'AssetAccountField'),
        custom('preferred_vendor', 'Preferred vendor', 'PreferredVendorField'),
        custom('opening_quantity', 'Opening quantity', 'QuantityField'),
        money('opening_value', 'Opening value'),
        custom('opening_date', 'Opening stock as of', 'OpeningDateField'),
        custom('reorder_point', 'Reorder point', 'QuantityField'),
    ],
    layout: {
        pages: [{ key: 'main', title: 'Product or service' }],
        fields: {
            name: half,
            code: { width: 'quarter' },
            vendor_part_no: half,
            price: half,
            income_account: half,
            taxable: { description: 'Charge sales tax on this item when it is sold.' },
            cost: half,
            expense_account: half,
            asset_account: half,
            preferred_vendor: half,
            opening_quantity: third,
            opening_value: third,
            opening_date: {
                ...third,
                description: 'The date the opening quantity and value are counted on.',
            },
            reorder_point: {
                ...half,
                description: 'The quantity on hand at which you buy more.',
            },
        },
        rules: [
            {
                key: 'purchase_fields',
                when: [{ field: 'purchases', op: 'is_false' }],
                actions: [
                    { action: 'hide', field: 'purchase_description' },
                    { action: 'hide', field: 'cost' },
                    { action: 'hide', field: 'expense_account' },
                ],
            },
        ],
    },
}
