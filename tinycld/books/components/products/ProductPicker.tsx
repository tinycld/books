import { and, eq, inArray } from '@tanstack/db'
import { useLiveQuery } from '@tanstack/react-db'
import { log } from '@tinycld/core/lib/logger'
import { useStore } from '@tinycld/core/lib/pocketbase'
import { recoverLiveQueries } from '@tinycld/core/lib/recover-live-queries'
import type { ReactNode } from 'react'
import { type PressableInstance, Text, View } from 'react-native'
import { useBookId } from '../../hooks/useBook'
import { bookKey, inBook } from '../../lib/book-query'
import { type LiveRecovery, mergeRecoveries } from '../../lib/live-recovery'
import { PRODUCT_PICKER_LIMIT, productPickerOptions } from '../../lib/product-list'
import {
    BUNDLE_ITEM_TYPES,
    PRODUCT_PICKER_TEXTS,
    type ProductPickerTexts,
} from '../../lib/product-picker-types'
import {
    PURCHASE_PRODUCT_EMPTY_TEXT,
    purchaseProductOptions,
    purchaseProductSuffix,
} from '../../lib/purchase-pickers'
import type { BooksProducts } from '../../types'
import { SearchPicker, type SearchPickerOption, useSearchPicker } from '../SearchPicker'

type ProductType = BooksProducts['type']

// What the products are picked for: a sale (a bundle item, a sales line) lists every
// active product of the types; a purchase (a bill line) only those with "I purchase
// this" on.
export type ProductPickerPurpose = 'sales' | 'purchases'

const NO_RECOVERY: LiveRecovery = { queries: [], sources: [] }

interface ProductPickerProps {
    // Default 'sales'.
    purpose?: ProductPickerPurpose
    value: string
    onChange: (id: string) => void
    disabled: boolean
    // The accessible name of the trigger, such as the table cell's column and row.
    label: string
    testID: string
    // The product types listed; default the bundle item types.
    types?: readonly ProductType[]
    // What the picker says; default "Product or service" (PRODUCT_PICKER_TEXTS).
    texts?: ProductPickerTexts
    // A table cell's focus ref and row focus notes.
    triggerRef?: (node: PressableInstance | null) => void
    onFocus?: () => void
    onBlur?: () => void
    // Asked as the trigger takes the focus: true opens the menu (a bill line just added).
    opensOnFocus?: () => boolean
    // After a pick: the caller moves focus on (a line's next cell).
    onPicked?: () => void
    // A purchase order line (purchase order spec Q17): the chosen product's Vendor part no.
    // as a second line under the trigger; nothing for a product with none.
    showsPartNo?: boolean
}

// The chosen product's Vendor part no. under the trigger (`showsPartNo`); the picker alone
// when it shows none.
function WithPartNo({
    partNo,
    testID,
    children,
}: {
    partNo: string
    testID: string
    children: ReactNode
}) {
    if (partNo === '') return children
    return (
        <View className="gap-0.5">
            {children}
            <Text testID={testID} className="text-xs text-muted-foreground" numberOfLines={1}>
                {partNo}
            </Text>
        </View>
    )
}

// Active products of the given types. The name and vendor part number search runs on the client
// (`productPickerOptions`): it was written when pbtsdb could not push `ilike`, and
// pbtsdb 2.1.0 pushes it as PocketBase `~`, so it can move to the server later. The
// server limit applies only while not searching: a limit pushed during a search would
// cut matches before the filter sees them.
function usePickerProducts(
    isOpen: boolean,
    isSearching: boolean,
    types: readonly ProductType[],
    purpose: ProductPickerPurpose
) {
    const bookId = useBookId()
    const [productsCollection] = useStore('books_products')
    const typeKey = types.join(',')
    const query = useLiveQuery({
        query: q => {
            if (!isOpen) return null
            const base = q
                .from({ p: productsCollection })
                .where(({ p }) => {
                    const listed = and(
                        inArray(p.type, [...types]),
                        eq(p.inactive, false),
                        inBook(p.book, bookId)
                    )
                    return purpose === 'purchases' ? and(listed, eq(p.purchases, true)) : listed
                })
                .orderBy(({ p }) => p.name)
            return isSearching ? base : base.limit(PRODUCT_PICKER_LIMIT)
        },
        queryKey: bookKey(bookId, 'books.products.picker', isOpen, isSearching, typeKey, purpose),
    })
    return { query, productsCollection }
}

// The chosen product by id, with its load error (useRecord has none): the trigger
// names it, inactive ones included.
function useChosenProduct(
    productsCollection: ReturnType<typeof usePickerProducts>['productsCollection'],
    id: string
) {
    const bookId = useBookId()
    return useLiveQuery({
        query: q =>
            id
                ? q
                      .from({ p: productsCollection })
                      .where(({ p }) => and(eq(p.id, id), inBook(p.book, bookId)))
                      .findOne()
                : null,
        queryKey: bookKey(bookId, 'books.products.chosen', id),
    })
}

type ChosenQuery = ReturnType<typeof useChosenProduct>

type PickerProduct = BooksProducts

// The menu's options for the typed term. For a purchase, the chosen product that the
// list no longer offers (inactive, or no longer purchased) is listed first, marked, so a
// draft or a correction shows what it holds (purchaseProductOptions).
function productOptionsOf(
    purpose: ProductPickerPurpose,
    rows: readonly PickerProduct[],
    chosen: PickerProduct | undefined,
    term: string,
    value: string
): SearchPickerOption[] {
    if (purpose === 'sales') {
        return productPickerOptions(rows, term).map(p => ({ id: p.id, label: p.name }))
    }
    const isChosenExtra = chosen !== undefined && !rows.some(row => row.id === chosen.id)
    const candidates = isChosenExtra ? [chosen, ...rows] : rows
    return purchaseProductOptions(productPickerOptions(candidates, term), value)
}

// The trigger's text: the placeholder with no value; `…` while the chosen row loads;
// "Unknown product" when its read failed or it no longer exists (the id is kept).
function chosenNameOf(value: string, chosen: ChosenQuery, placeholder: string): string {
    if (!value) return placeholder
    if (chosen.isError) return 'Unknown product'
    if (chosen.data) return chosen.data.name
    return chosen.isLoading ? '…' : 'Unknown product'
}

// The trigger's mark of the chosen product: "(inactive)" for a sale; for a purchase also
// "(not purchased)" when "I purchase this" is off (purchaseProductSuffix).
function triggerSuffixOf(
    purpose: ProductPickerPurpose,
    chosen: PickerProduct | undefined
): string | undefined {
    if (!chosen) return undefined
    if (purpose === 'purchases') return purchaseProductSuffix(chosen)
    return chosen.inactive ? '(inactive)' : undefined
}

/**
 * A searchable menu of active products of `types` (default Service, Non-inventory and
 * Inventory, the bundle items' picker), 50 at a time, searched by name or vendor part number. With `purpose`
 * 'purchases' (a bill line) it lists only products with "I purchase this" on. The trigger
 * names the chosen product, with "(inactive)" when it was made inactive after it was
 * chosen, and on a purchase "(not purchased)" when "I purchase this" was turned off.
 */
export function ProductPicker({
    purpose = 'sales',
    value,
    onChange,
    disabled,
    label,
    testID,
    types = BUNDLE_ITEM_TYPES,
    texts = PRODUCT_PICKER_TEXTS,
    triggerRef,
    onFocus,
    onBlur,
    opensOnFocus,
    onPicked,
    showsPartNo = false,
}: ProductPickerProps) {
    const picker = useSearchPicker()
    const onTriggerFocus = () => {
        onFocus?.()
        if (opensOnFocus?.()) picker.onOpenChange(true)
    }
    const isSearching = picker.debouncedTerm.trim() !== ''
    const { query, productsCollection } = usePickerProducts(
        picker.isOpen,
        isSearching,
        types,
        purpose
    )
    const chosen = useChosenProduct(productsCollection, value)
    const options = productOptionsOf(
        purpose,
        query.data ?? [],
        chosen.data,
        picker.debouncedTerm,
        value
    )
    const emptyText = purpose === 'purchases' ? PURCHASE_PRODUCT_EMPTY_TEXT : undefined
    const chosenName = chosenNameOf(value, chosen, texts.placeholder)
    const triggerSuffix = triggerSuffixOf(purpose, chosen.data)
    const accessibilityLabel = `${label}: ${value ? chosenName : 'none'}`
    const isLoading = picker.isOpen && !query.isError && query.isLoading
    const listRecovery: LiveRecovery = query.isError
        ? { queries: [query.collection], sources: [productsCollection] }
        : NO_RECOVERY
    const chosenRecovery: LiveRecovery = chosen.isError
        ? { queries: [chosen.collection], sources: [productsCollection] }
        : NO_RECOVERY
    const retry = () => {
        void recoverLiveQueries({
            ...mergeRecoveries([listRecovery, chosenRecovery]),
            onError: err => log.error('books.products.picker', err),
        })
    }
    const partNo = showsPartNo && value ? (chosen.data?.vendor_part_no ?? '') : ''
    return (
        <WithPartNo partNo={partNo} testID={`${testID}-part-no`}>
            <SearchPicker
                picker={picker}
                title={texts.title}
                triggerLabel={chosenName}
                isPlaceholder={!value}
                triggerSuffix={triggerSuffix}
                triggerAccessibilityLabel={accessibilityLabel}
                triggerTestId={testID}
                disabled={disabled}
                searchPlaceholder={texts.searchPlaceholder}
                searchTestId={`${testID}-search`}
                options={options}
                optionTestIdPrefix={`${testID}-option`}
                value={value}
                onChange={onChange}
                isLoading={isLoading}
                loadFailed={query.isError}
                onRetry={retry}
                emptyText={emptyText}
                triggerRef={triggerRef}
                onTriggerFocus={onTriggerFocus}
                onTriggerBlur={onBlur}
                onPicked={onPicked}
            />
        </WithPartNo>
    )
}
