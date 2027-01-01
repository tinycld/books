// The types of a product, in the order of the chooser: the label, the noun in running text and the chooser's sentence

export const PRODUCT_TYPES = [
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
        sentence: 'Products and services you sell together as one line, such as a starter kit.',
    },
] as const

export const PRODUCT_TYPE_KEYS = ['service', 'non_inventory', 'inventory', 'bundle'] as const

export type ProductType = (typeof PRODUCT_TYPE_KEYS)[number]

const KEYS: ReadonlySet<unknown> = new Set(PRODUCT_TYPE_KEYS)

export function isProductType(value: unknown): value is ProductType {
    return KEYS.has(value)
}

// An unknown type has no label, so a row from a newer schema shows a blank cell
export function productTypeLabel(type: string): string {
    return PRODUCT_TYPES.find(entry => entry.key === type)?.label ?? ''
}

export function productTypeNoun(type: ProductType): string {
    return PRODUCT_TYPES.find(entry => entry.key === type)?.noun ?? ''
}
