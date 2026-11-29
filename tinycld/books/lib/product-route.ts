import { isProductType, type ProductType } from './product-types'
import {
    newRecordPath,
    type OpenRecord,
    openRecordFromPath,
    RECORD_DETAIL_SCREENS,
    type RecordRoute,
    recordPath,
} from './record-route'

export const PRODUCTS_PATH = 'books/products'

export function productPath(id: string): RecordRoute {
    return recordPath(PRODUCTS_PATH, id)
}

export function newProductPath(type?: ProductType): RecordRoute {
    if (!type) return newRecordPath(PRODUCTS_PATH)
    return newRecordPath(PRODUCTS_PATH, { type })
}

export function openProductFromPath(pathname: string): OpenRecord {
    return openRecordFromPath(PRODUCTS_PATH, pathname)
}

export const PRODUCT_DETAIL_SCREENS = RECORD_DETAIL_SCREENS

// The list's Low stock chip is this route param (`books/products?low=1`; inventory-reports
// spec §3.6), so a link (the dashboard's Low stock widget) opens the list with it on.
export const PRODUCTS_LOW_PARAM = 'low'
export const PRODUCTS_LOW_ON = '1'

// The chip is on when the param is "1"; a repeated param reads its first value.
export function isLowStockParam(value: string | string[] | undefined): boolean {
    const text = Array.isArray(value) ? value[0] : value
    return text === PRODUCTS_LOW_ON
}

// The type a `?type=` link chose. A reader never skips the chooser (its rows are
// disabled), and a repeated or unknown param chooses nothing.
export function chosenProductType(param: unknown, canWrite: boolean): ProductType | null {
    if (!canWrite || !isProductType(param)) return null
    return param
}
