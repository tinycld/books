import { describe, expect, test } from 'vitest'
import {
    EXEMPTION_REASON_KEYS,
    EXEMPTION_REASONS,
    exemptionReasonOptions,
} from './exemption-reasons'

const LABELS = [
    'Resale',
    'Federal government',
    'State or local government',
    'Tribal government',
    'Nonprofit organization',
    'Educational organization',
    'Agricultural',
    'Manufacturing',
    'Direct pay permit',
    'Other',
]

describe('exemption reasons', () => {
    test('are ten, in order', () => {
        expect(EXEMPTION_REASONS.map(reason => reason.label)).toEqual(LABELS)
        expect(EXEMPTION_REASON_KEYS).toEqual(EXEMPTION_REASONS.map(reason => reason.key))
    })

    test('are offered after Choose…', () => {
        expect(exemptionReasonOptions()).toEqual([
            { value: '', label: 'Choose…' },
            ...EXEMPTION_REASONS.map(({ key, label }) => ({ value: key, label })),
        ])
    })
})
