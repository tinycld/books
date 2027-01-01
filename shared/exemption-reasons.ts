// Why a customer is exempt from sales tax, in the order of the select

export const EXEMPTION_REASONS = [
    { key: 'resale', label: 'Resale' },
    { key: 'federal_government', label: 'Federal government' },
    { key: 'state_local_government', label: 'State or local government' },
    { key: 'tribal_government', label: 'Tribal government' },
    { key: 'nonprofit', label: 'Nonprofit organization' },
    { key: 'educational', label: 'Educational organization' },
    { key: 'agricultural', label: 'Agricultural' },
    { key: 'manufacturing', label: 'Manufacturing' },
    { key: 'direct_pay', label: 'Direct pay permit' },
    { key: 'other', label: 'Other' },
] as const

// A tuple literal, as `z.enum` needs
export const EXEMPTION_REASON_KEYS = [
    'resale',
    'federal_government',
    'state_local_government',
    'tribal_government',
    'nonprofit',
    'educational',
    'agricultural',
    'manufacturing',
    'direct_pay',
    'other',
] as const

export type ExemptionReasonKey = (typeof EXEMPTION_REASON_KEYS)[number]

export function exemptionReasonOptions(): { value: ExemptionReasonKey | ''; label: string }[] {
    return [
        { value: '', label: 'Choose…' },
        ...EXEMPTION_REASONS.map(reason => ({ value: reason.key, label: reason.label })),
    ]
}
