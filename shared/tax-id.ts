// The type of the tax ID of a vendor, and the forms in which a screen shows the ID

export const TAX_ID_TYPES = [
    { key: 'ein', label: 'EIN (business)' },
    { key: 'ssn', label: 'SSN or ITIN (person)' },
] as const

export const TAX_ID_TYPE_KEYS = ['ein', 'ssn'] as const

export type TaxIdType = (typeof TAX_ID_TYPE_KEYS)[number]

export const TAX_ID_TYPE_OPTIONS: { value: TaxIdType | ''; label: string }[] = [
    { value: '', label: 'Choose…' },
    ...TAX_ID_TYPES.map(type => ({ value: type.key, label: type.label })),
]

/** The 9 digits of a typed tax ID, or null. Only blanks and dashes are taken out. */
export function normalizeTaxID(text: string): string | null {
    const digits = text.replace(/[ -]/g, '')
    return /^[0-9]{9}$/.test(digits) ? digits : null
}

/** 9 digits with the dashes of their type: EIN 12-3456789, SSN 123-45-6789. */
export function dashTaxID(digits: string, type: TaxIdType): string {
    if (type === 'ein') return `${digits.slice(0, 2)}-${digits.slice(2)}`
    return `${digits.slice(0, 3)}-${digits.slice(3, 5)}-${digits.slice(5)}`
}

export function taxIdDigits(text: string): string {
    return text.replace(/\D/g, '')
}

export function taxIdLastFour(taxId: string): string | null {
    const digits = taxIdDigits(taxId)
    if (digits === '') return null
    return `•••${digits.slice(-4)}`
}
