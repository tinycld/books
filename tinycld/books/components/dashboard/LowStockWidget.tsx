import { useOrgHref } from '@tinycld/core/lib/org-routes'
import { type Href, Link } from 'expo-router'
import { Pressable, Text, View } from 'react-native'
import type { LowStock } from '../../hooks/useLowStock'
import { useShippedReportHref } from '../../hooks/useShippedReportHref'
import {
    type Loadable,
    lowStockFigureLabel,
    lowStockMoreText,
    lowStockOnHandText,
    lowStockRowNote,
} from '../../lib/dashboard-figures'
import {
    LOW_STOCK_TEXTS,
    type LowStockModel,
    type LowStockRow,
} from '../../lib/inventory-reports-fixture'
import { PRODUCTS_LOW_ON, PRODUCTS_LOW_PARAM, PRODUCTS_PATH } from '../../lib/product-route'
import { STOCK_STATUS_SHIPPED_KEY } from '../../lib/shipped-reports'
import {
    Figure,
    LABEL_STYLE,
    LinksRow,
    NO_SHRINK,
    TextLink,
    WidgetCard,
    WidgetEmpty,
} from './WidgetCard'
import type { WidgetProps } from './widgets'

const ROW_STYLE = { minHeight: 44 }

// Stock Status with Show = Low stock only (the report's `show` param).
const LOW_ONLY_PARAMS = { show: 'low' }

const LOW_LIST_PARAMS = { [PRODUCTS_LOW_PARAM]: PRODUCTS_LOW_ON }

// A low item: line 1 its name (one line, cut with "…") and "<n> on hand" (never cut), line 2
// the reorder point and the quantity on PO. The row opens the item page.
function LowStockItemRow({ row }: { row: LowStockRow }) {
    const orgHref = useOrgHref()
    const href = orgHref(`${PRODUCTS_PATH}/${row.id}`)
    const onHand = lowStockOnHandText(row)
    const note = lowStockRowNote(row)
    return (
        <Link href={href} asChild>
            <Pressable
                testID={`low-stock-row-${row.id}`}
                accessibilityRole="link"
                className="justify-center gap-0.5 border-b border-border py-2 web:cursor-pointer"
                style={ROW_STYLE}
            >
                <View className="flex-row items-center justify-between gap-3">
                    <Text className="text-sm text-foreground" style={LABEL_STYLE} numberOfLines={1}>
                        {row.name}
                    </Text>
                    <Text
                        className="text-sm font-medium tabular-nums text-warning"
                        style={NO_SHRINK}
                    >
                        {onHand}
                    </Text>
                </View>
                <Text className="text-xs text-muted-foreground" numberOfLines={1}>
                    {note}
                </Text>
            </Pressable>
        </Link>
    )
}

function LowStockBody({ model, listHref }: { model: LowStockModel; listHref: Href }) {
    if (model.count === 0) {
        return (
            <WidgetEmpty widget="lowStock" text={LOW_STOCK_TEXTS.noneLow} isActionVisible={false} />
        )
    }
    // The figure draws only for a count above 0, which is always in the warning tone.
    const countText = String(model.count)
    const label = lowStockFigureLabel(model.count)
    const rows = model.rows.map(row => <LowStockItemRow key={row.id} row={row} />)
    const moreText = lowStockMoreText(model.moreCount)
    const hasMore = model.moreCount > 0
    return (
        <>
            <Figure testID="low-stock-count" label={label} text={countText} tone="warning" />
            <View>
                {rows}
                <TextLink
                    testID="low-stock-more"
                    label={moreText}
                    href={listHref}
                    isVisible={hasMore}
                />
            </View>
        </>
    )
}

function cardState(lowStock: LowStock): Loadable<LowStockModel> {
    if (lowStock.state === 'error') return { status: 'error' }
    if (lowStock.state === 'ready' && lowStock.model)
        return { status: 'ready', model: lowStock.model }
    return { status: 'loading' }
}

// The Low stock widget (inventory-reports spec §3.5): the count of the low, active items in
// the warning tone, the 5 furthest below their reorder point, the more row, and the links
// to Stock Status (Low stock only) and to the Products and services list with the Low stock
// chip on. It shows no money, so Hide amounts changes nothing in it. The grid does not draw
// it while the book has no active Inventory item (`hidden`).
export function LowStockWidget({ lowStock }: WidgetProps) {
    const orgHref = useOrgHref()
    const reportHref = useShippedReportHref(STOCK_STATUS_SHIPPED_KEY, LOW_ONLY_PARAMS)
    const listHref = orgHref(PRODUCTS_PATH, LOW_LIST_PARAMS)
    if (lowStock.state === 'hidden') return null
    const state = cardState(lowStock)
    const body =
        state.status === 'ready' ? <LowStockBody model={state.model} listHref={listHref} /> : null
    return (
        <WidgetCard widget="lowStock" state={state} onRetry={lowStock.retry}>
            {body}
            <LinksRow>
                <TextLink
                    testID="low-stock-report-link"
                    label={LOW_STOCK_TEXTS.reportLink}
                    href={reportHref}
                />
                <TextLink
                    testID="low-stock-list-link"
                    label={LOW_STOCK_TEXTS.listLink}
                    href={listHref}
                />
            </LinksRow>
        </WidgetCard>
    )
}
