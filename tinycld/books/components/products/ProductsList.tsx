import { useBreakpoint } from '@tinycld/core/components/workspace/useBreakpoint'
import { useUrl } from '@tinycld/core/lib/use-url'
import { router } from 'expo-router'
import { Text, View } from 'react-native'
import { useBooksAccess } from '../../hooks/useBooksAccess'
import { useFitsTable } from '../../hooks/useFitsTable'
import { useListFilters } from '../../hooks/useListFilters'
import { useProductActions } from '../../hooks/useProductActions'
import { useProductNavigation } from '../../hooks/useProductNavigation'
import { type ProductRecord, useProductsQuery } from '../../hooks/useProductsQuery'
import { useRecordList } from '../../hooks/useRecordList'
import { useRecordRowMenus } from '../../hooks/useRecordRowMenus'
import { useShippedReportHref } from '../../hooks/useShippedReportHref'
import { type ListLayout, RECORD_LIST_WIDTH } from '../../lib/detail-surface'
import { INVENTORY_TEXTS } from '../../lib/inventory-adjust-fixture'
import { STOCK_STATUS_TITLE, VALUATION_SUMMARY_TITLE } from '../../lib/inventory-reports-fixture'
import { productListCopy } from '../../lib/product-display'
import {
    PRODUCT_COLUMNS,
    PRODUCT_ROW_HEIGHT,
    PRODUCT_TABLE_MIN_WIDTH,
    type ProductListFields,
    productCardHeight,
} from '../../lib/product-list'
import { PRODUCT_LOAD_ERROR } from '../../lib/product-messages'
import {
    isLowStockParam,
    PRODUCTS_LOW_ON,
    PRODUCTS_LOW_PARAM,
    PRODUCTS_PATH,
} from '../../lib/product-route'
import {
    RECORD_MENU_LABELS,
    type RecordMenuItem,
    recordMenuItems,
    recordMenuTestIds,
} from '../../lib/record-menu'
import { SALES_BY_PRODUCT_TITLE } from '../../lib/sales-reports-fixture'
import {
    INVENTORY_VALUATION_SUMMARY_SHIPPED_KEY,
    SALES_BY_PRODUCT_SHIPPED_KEY,
    STOCK_STATUS_SHIPPED_KEY,
} from '../../lib/shipped-reports'
import { useProductFormStore } from '../../stores/product-form-store'
import { ListCards } from '../ListCards'
import { ListHeaderCell, ListHeaderRow, ListTable } from '../ListTable'
import { RecordListFrame } from '../RecordListFrame'
import { ShippedReportsMenu } from '../reports/ShippedReportsMenu'
import { DeleteProductDialog } from './DeleteProductDialog'
import { InventoryTabStrip } from './InventoryTabStrip'
import { ProductCard } from './ProductCard'
import { ProductRow } from './ProductRow'
import { ProductsToolbar } from './ProductsToolbar'

const PRODUCT_MENU = {
    triggerPrefix: 'product-menu',
    triggerLabel: 'Product actions',
    labels: RECORD_MENU_LABELS,
    testIds: recordMenuTestIds('product'),
}

const productKey = (product: ProductListFields) => product.id

const productName = (product: ProductRecord) => product.name

const productHeightOf = (product: ProductListFields, fontScale: number) =>
    productCardHeight(product, fontScale)

const NAME_ONLY_CELL = { flex: 1, minWidth: 0 } as const

function ProductTableHeader({ testID, isNameOnly }: { testID: string; isNameOnly: boolean }) {
    if (isNameOnly) {
        return (
            <ListHeaderRow testID={testID}>
                <ListHeaderCell label="Name" style={NAME_ONLY_CELL} />
            </ListHeaderRow>
        )
    }
    return (
        <ListHeaderRow testID={testID}>
            <ListHeaderCell label="Code" style={PRODUCT_COLUMNS.code} />
            <ListHeaderCell label="Name" style={PRODUCT_COLUMNS.name} />
            <ListHeaderCell label="Type" style={PRODUCT_COLUMNS.type} />
            <ListHeaderCell label="Sales price" style={PRODUCT_COLUMNS.price} align="right" />
            <ListHeaderCell label="Cost" style={PRODUCT_COLUMNS.cost} align="right" />
            <View style={PRODUCT_COLUMNS.menu} />
        </ListHeaderRow>
    )
}

function NoLowItems() {
    return (
        <View testID="products-no-low" className="items-center gap-4 p-8">
            <Text className="text-base font-medium text-foreground">
                {INVENTORY_TEXTS.noLowItems}
            </Text>
        </View>
    )
}

// The Products and services list: the table where the list's own width holds its 604 px
// minimum (useFitsTable), cards below it. The open product (`openId`, from the URL) is marked
// on the panel surface, where the list stays in view beside it; beside an Inventory
// item's page it shows the names only (`layout`). The toolbar's Low stock chip keeps the
// items the server marks low (useProductsQuery `lowOnly`); with it on and no row the list
// says no item is low (NoLowItems) in place of the no-match state.
export function ProductsList({ openId, layout }: { openId: string; layout: ListLayout }) {
    const isNameOnly = layout === 'names'
    const tableMinWidth = isNameOnly ? RECORD_LIST_WIDTH : PRODUCT_TABLE_MIN_WIDTH
    const navigation = useProductNavigation()
    const { canWrite } = useBooksAccess()
    // The one actions instance lives here, so the list's banner and the Delete product
    // or service dialog read the same refusals.
    const actions = useProductActions()
    const menus = useRecordRowMenus<ProductRecord, RecordMenuItem>({
        actions,
        store: useProductFormStore,
        openId,
        listPath: PRODUCTS_PATH,
        navigation,
        canWrite,
        itemsFor: recordMenuItems,
        titleOf: productName,
        menu: PRODUCT_MENU,
    })
    // A name-only row draws no menu, so it asks for none.
    const menuOf = (product: ProductRecord) => (isNameOnly ? null : menus.menuFor(product))
    const filters = useListFilters()
    // The Low stock chip is the route param `low` (spec §3.6). The layout draws the list, so
    // the URL is the list's or the open product's; useProductNavigation carries the param
    // when a product opens and closes.
    const { params } = useUrl()
    const lowOnly = isLowStockParam(params[PRODUCTS_LOW_PARAM])
    const toggleLowOnly = () =>
        router.setParams({ [PRODUCTS_LOW_PARAM]: lowOnly ? undefined : PRODUCTS_LOW_ON })
    const source = useProductsQuery(filters.listFilters, lowOnly)
    // The chip is part of the query, so a change of it keeps the last rows until the new
    // query settles (keepLastSettled reads `view`).
    const listFilters = { ...filters.listFilters, view: lowOnly ? 'low' : '' }
    const list = useRecordList({ ...filters, listFilters }, source)
    const isPhone = useBreakpoint() === 'mobile'
    const copy = productListCopy(canWrite)
    const toolbar = (
        <ProductsToolbar
            list={filters}
            placeholder={copy.searchPlaceholder}
            lowOnly={lowOnly}
            onToggleLowOnly={toggleLowOnly}
            isPhone={isPhone}
        />
    )
    // With the chip on, a list with no row has no low item to show (spec §3.10).
    const noLow = lowOnly ? <NoLowItems /> : undefined
    const loadError = list.viewState === 'error' ? PRODUCT_LOAD_ERROR : null
    const dialog = (
        <DeleteProductDialog
            product={menus.deleteDialog.record}
            actions={actions}
            isOpenAndDirty={menus.deleteDialog.isOpenAndDirty}
            refusal={menus.deleteDialog.refusal}
            onClose={menus.deleteDialog.onClose}
            onDeleted={menus.deleteDialog.onDeleted}
        />
    )
    // Null while the report loads, when its read fails and when the reader has none:
    // then that item is not drawn (ShippedReportsMenu keeps only items with an href),
    // the list stays usable, and the live query shows the item once the report loads.
    const salesHref = useShippedReportHref(SALES_BY_PRODUCT_SHIPPED_KEY)
    const valuationHref = useShippedReportHref(INVENTORY_VALUATION_SUMMARY_SHIPPED_KEY)
    const stockStatusHref = useShippedReportHref(STOCK_STATUS_SHIPPED_KEY)
    const reportItems = [
        {
            key: SALES_BY_PRODUCT_SHIPPED_KEY,
            label: SALES_BY_PRODUCT_TITLE,
            href: salesHref,
            testID: 'products-report-sales',
        },
        {
            key: INVENTORY_VALUATION_SUMMARY_SHIPPED_KEY,
            label: VALUATION_SUMMARY_TITLE,
            href: valuationHref,
            testID: 'products-report-valuation',
        },
        {
            key: STOCK_STATUS_SHIPPED_KEY,
            label: STOCK_STATUS_TITLE,
            href: stockStatusHref,
            testID: 'products-report-stock-status',
        },
    ]
    // Undefined, not a menu that renders null, so the header draws no empty button group.
    const hasReport = reportItems.some(item => item.href !== null)
    const reportsMenu = hasReport ? (
        <ShippedReportsMenu items={reportItems} testID="products-reports-menu" />
    ) : undefined
    // Unwrapped, the press event would reach `openNew(type?)` as the type.
    const openChooser = () => navigation.openNew()
    const fits = useFitsTable(PRODUCT_TABLE_MIN_WIDTH)
    // The frame picks by breakpoint; the list's own width picks here, so a pane narrower
    // than the table (768 with the sidebar open) shows cards. The column of names is
    // RECORD_LIST_WIDTH wide by design, so it keeps its one-column table.
    const showsCardsWide = !isNameOnly && fits.showCards
    const renderTableBody = (selectedId: string) => (
        <ListTable<ProductRecord>
            testID="products-table"
            minWidth={tableMinWidth}
            rowHeight={PRODUCT_ROW_HEIGHT}
            header={<ProductTableHeader testID="products-header" isNameOnly={isNameOnly} />}
            rows={list.rows}
            keyOf={productKey}
            onNearEnd={list.onNearEnd}
            onGutter={fits.onGutter}
            renderRow={product => (
                <ProductRow
                    product={product}
                    isSelected={product.id === selectedId}
                    onOpen={navigation.open}
                    menu={menuOf(product)}
                    isNameOnly={isNameOnly}
                />
            )}
        />
    )
    const renderTable = (selectedId: string) => {
        const body = showsCardsWide ? renderCardsFor(selectedId) : renderTableBody(selectedId)
        return (
            <View className="flex-1" onLayout={fits.onLayout}>
                {body}
            </View>
        )
    }
    // The panel surface's cards (a pane below the table's minimum) mark the open product;
    // the phone's cards (renderCards) open a page in place of the list, so mark none.
    const renderCardsFor = (selectedId: string) => (
        <ListCards<ProductRecord>
            testID="products-cards"
            rows={list.rows}
            heightOf={productHeightOf}
            keyOf={productKey}
            onNearEnd={list.onNearEnd}
            renderCard={(product, height) => (
                <ProductCard
                    product={product}
                    height={height}
                    isSelected={product.id === selectedId}
                    onOpen={navigation.open}
                    menu={menus.menuFor(product)}
                />
            )}
        />
    )
    const renderCards = () => renderCardsFor('')

    return (
        <RecordListFrame
            listPrefix="products"
            recordPrefix="product"
            copy={copy}
            list={list}
            canWrite={canWrite}
            openId={openId}
            onNew={openChooser}
            onRetry={source.retry}
            bannerMessage={menus.bannerMessage(loadError)}
            isLoadError={loadError !== null}
            onDismissBanner={menus.dismissRefusal}
            renderTable={renderTable}
            renderCards={renderCards}
            dialog={dialog}
            headerAction={reportsMenu}
            tabs={<InventoryTabStrip selected="products" />}
            toolbar={toolbar}
            filteredEmpty={noLow}
        />
    )
}
