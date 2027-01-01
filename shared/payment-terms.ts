// The terms of a customer or a vendor. The schema takes the keys: an empty value is none

export const PAYMENT_TERMS = [
    { key: 'due_on_receipt', label: 'Due on receipt', days: 0 },
    { key: 'net_10', label: 'Net 10', days: 10 },
    { key: 'net_15', label: 'Net 15', days: 15 },
    { key: 'net_30', label: 'Net 30', days: 30 },
    { key: 'net_60', label: 'Net 60', days: 60 },
] as const

// A tuple literal, as `z.enum` needs
export const PAYMENT_TERM_KEYS = ['due_on_receipt', 'net_10', 'net_15', 'net_30', 'net_60'] as const

export type PaymentTermKey = (typeof PAYMENT_TERM_KEYS)[number]

export function paymentTermLabel(key: string): string {
    return PAYMENT_TERMS.find(term => term.key === key)?.label ?? ''
}

export const PAYMENT_TERM_OPTIONS: { value: PaymentTermKey | ''; label: string }[] = [
    { value: '', label: 'None' },
    ...PAYMENT_TERMS.map(term => ({ value: term.key, label: term.label })),
]
