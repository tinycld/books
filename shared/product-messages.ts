// The refusals of products and bundles. The server sends them, and a form can show one before the server has to

export const BUNDLE_TYPE_FIXED = 'A bundle cannot change type.'
export const BUNDLE_ONLY_NEW = 'Only a new product can be a bundle.'
export const INVENTORY_LATER = 'Inventory items come later.'

export const INCOME_ACCOUNT_REQUIRED = 'Choose an income account.'
export const INCOME_ACCOUNT_MISSING = 'The income account does not exist.'
export const INCOME_ACCOUNT_INACTIVE = 'The income account is inactive.'
export const INCOME_ACCOUNT_TYPE = 'The income account must be an Income or Other income account.'
export const EXPENSE_ACCOUNT_REQUIRED = 'Choose an expense account.'
export const PRODUCT_EXPENSE_ACCOUNT_LEDGER =
    "A product's expense account cannot be Accounts receivable or Accounts payable."

export const BUNDLE_HAS_NO_OWN = 'A bundle has no price, cost or accounts of its own.'
export const BUNDLE_NOT_TAXABLE =
    'A bundle has no tax setting of its own; each item in it has one.'
export const STOCK_FIELDS_INVENTORY =
    'Only an Inventory item has an inventory asset account, a reorder point and opening stock.'
export const PREFERRED_VENDOR_MISSING = 'The preferred vendor does not exist.'

export const ITEM_NEEDS_BUNDLE = 'Items belong to a bundle.'
export const ITEM_STAYS_IN_BUNDLE = 'An item stays in its bundle.'
export const ITEM_PRODUCT_MISSING = 'The product or service does not exist.'
export const ITEM_IS_BUNDLE = 'A bundle cannot contain another bundle.'
export const ITEM_QUANTITY = 'Enter a quantity above 0 with at most 2 decimals.'

/** The most items of one bundle. */
export const MAX_BUNDLE_ITEMS = 50
export const BUNDLE_ITEM_LIMIT = `A bundle holds at most ${MAX_BUNDLE_ITEMS} items.`

export const productNameTaken = (name: string) =>
    `A product or service named “${name}” already exists.`
export const inactiveItemMessage = (name: string) => `“${name}” is inactive.`
export const productOnBundlesMessage = (bundles: number) =>
    bundles === 1
        ? 'This item is in 1 bundle. Take it out of it first, or make it inactive.'
        : `This item is in ${bundles} bundles. Take it out of them first, or make it inactive.`
