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

export function taxIdDigits(text: string): string {
    return text.replace(/\D/g, '')
}

export function taxIdLastFour(taxId: string): string | null {
    const digits = taxIdDigits(taxId)
    if (digits === '') return null
    return `•••${digits.slice(-4)}`
}
