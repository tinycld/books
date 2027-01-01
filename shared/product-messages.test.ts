import { describe, expect, test } from 'vitest'
import * as messages from './product-messages'

// The texts of the old app, word for word. "Inventory items come later." is new
describe('the refusals of products and bundles', () => {
    test.each([
        [
            messages.productNameTaken('Acme'),
            'A product or service named “Acme” already exists.',
        ],
        [messages.BUNDLE_TYPE_FIXED, 'A bundle cannot change type.'],
        [messages.BUNDLE_ONLY_NEW, 'Only a new product can be a bundle.'],
        [messages.INVENTORY_LATER, 'Inventory items come later.'],
        [messages.INCOME_ACCOUNT_REQUIRED, 'Choose an income account.'],
        [messages.INCOME_ACCOUNT_MISSING, 'The income account does not exist.'],
        [messages.INCOME_ACCOUNT_INACTIVE, 'The income account is inactive.'],
        [
            messages.INCOME_ACCOUNT_TYPE,
            'The income account must be an Income or Other income account.',
        ],
        [messages.EXPENSE_ACCOUNT_REQUIRED, 'Choose an expense account.'],
        [
            messages.PRODUCT_EXPENSE_ACCOUNT_LEDGER,
            "A product's expense account cannot be Accounts receivable or Accounts payable.",
        ],
        [messages.BUNDLE_HAS_NO_OWN, 'A bundle has no price, cost or accounts of its own.'],
        [
            messages.BUNDLE_NOT_TAXABLE,
            'A bundle has no tax setting of its own; each item in it has one.',
        ],
        [
            messages.STOCK_FIELDS_INVENTORY,
            'Only an Inventory item has an inventory asset account, a reorder point and opening stock.',
        ],
        [messages.PREFERRED_VENDOR_MISSING, 'The preferred vendor does not exist.'],
        [messages.ITEM_NEEDS_BUNDLE, 'Items belong to a bundle.'],
        [messages.ITEM_STAYS_IN_BUNDLE, 'An item stays in its bundle.'],
        [messages.ITEM_PRODUCT_MISSING, 'The product or service does not exist.'],
        [messages.ITEM_IS_BUNDLE, 'A bundle cannot contain another bundle.'],
        [messages.inactiveItemMessage('Cable ties'), '“Cable ties” is inactive.'],
        [messages.ITEM_QUANTITY, 'Enter a quantity above 0 with at most 2 decimals.'],
        [messages.BUNDLE_ITEM_LIMIT, 'A bundle holds at most 50 items.'],
    ])('%s', (text, expected) => {
        expect(text).toBe(expected)
    })

    test('the refusal of a delete counts one bundle and more', () => {
        expect(messages.productOnBundlesMessage(1)).toBe(
            'This item is in 1 bundle. Take it out of it first, or make it inactive.'
        )
        expect(messages.productOnBundlesMessage(2)).toBe(
            'This item is in 2 bundles. Take it out of them first, or make it inactive.'
        )
    })
})
