import { describe, expect, test } from 'vitest'
import {
    PAYMENT_TERM_KEYS,
    PAYMENT_TERM_OPTIONS,
    PAYMENT_TERMS,
    paymentTermLabel,
} from './payment-terms'

const FIVE = [
    { key: 'due_on_receipt', label: 'Due on receipt', days: 0 },
    { key: 'net_10', label: 'Net 10', days: 10 },
    { key: 'net_15', label: 'Net 15', days: 15 },
    { key: 'net_30', label: 'Net 30', days: 30 },
    { key: 'net_60', label: 'Net 60', days: 60 },
]

describe('payment terms', () => {
    test('are the five terms, in order, with their labels and days', () => {
        expect(PAYMENT_TERMS).toEqual(FIVE)
        expect(PAYMENT_TERM_KEYS).toEqual(FIVE.map(({ key }) => key))
    })

    test('have a label, and none and an unknown key have no label', () => {
        expect(paymentTermLabel('net_30')).toBe('Net 30')
        expect(paymentTermLabel('')).toBe('')
        expect(paymentTermLabel('net_90')).toBe('')
    })

    test('are offered after None', () => {
        expect(PAYMENT_TERM_OPTIONS).toEqual([
            { value: '', label: 'None' },
            ...FIVE.map(({ key, label }) => ({ value: key, label })),
        ])
    })
})
