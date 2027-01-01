import { describe, expect, test } from 'vitest'
import {
    isProductType,
    PRODUCT_TYPE_KEYS,
    PRODUCT_TYPES,
    productTypeLabel,
    productTypeNoun,
} from './product-types'

describe('product types', () => {
    test('are in the order of the chooser, each with its label, noun and sentence', () => {
        expect(PRODUCT_TYPES).toEqual([
            {
                key: 'service',
                label: 'Service',
                noun: 'service',
                sentence: 'Work you do for customers, such as consulting, repairs or lessons.',
            },
            {
                key: 'non_inventory',
                label: 'Non-inventory',
                noun: 'non-inventory item',
                sentence:
                    'Goods you buy or sell without counting how many you have, such as parts used on a job.',
            },
            {
                key: 'inventory',
                label: 'Inventory',
                noun: 'inventory item',
                sentence:
                    'Goods you buy and sell and count: Books tracks how many you have and what they cost.',
            },
            {
                key: 'bundle',
                label: 'Bundle',
                noun: 'bundle',
                sentence:
                    'Products and services you sell together as one line, such as a starter kit.',
            },
        ])
        expect(PRODUCT_TYPE_KEYS).toEqual(PRODUCT_TYPES.map(type => type.key))
    })

    test('have a label and a noun, and an unknown type has no label', () => {
        expect(productTypeLabel('non_inventory')).toBe('Non-inventory')
        expect(productTypeLabel('subscription')).toBe('')
        expect(productTypeNoun('non_inventory')).toBe('non-inventory item')
    })

    test('are told from other values', () => {
        expect(isProductType('bundle')).toBe(true)
        expect(isProductType('subscription')).toBe(false)
        expect(isProductType(3)).toBe(false)
    })
})
