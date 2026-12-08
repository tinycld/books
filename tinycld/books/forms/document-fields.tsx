import { and, eq, inArray, or, queryOnce } from '@tanstack/db'
import { useLiveQuery } from '@tanstack/react-db'
import type { BuiltinFieldProps } from '@tinycld/core/lib/forms/host-ui'
import type { FormValues } from '@tinycld/core/lib/forms/logic'
import type { TableRow } from '@tinycld/core/lib/forms/values'
import { log } from '@tinycld/core/lib/logger'
import { useStore } from '@tinycld/core/lib/pocketbase'
import { recoverLiveQueries } from '@tinycld/core/lib/recover-live-queries'
import { Button, ButtonText } from '@tinycld/core/ui/button'
import { TextInput } from '@tinycld/core/ui/form'
import { DateField } from '@tinycld/core/ui/forms/fields/DateField'
import { router } from 'expo-router'
import { useCallback, useRef, useState } from 'react'
import { useFormContext, useFormState, useWatch } from 'react-hook-form'
import {
    type KeyDownEvent,
    Platform,
    Pressable,
    type PressableInstance,
    Text,
    View,
} from 'react-native'
import { DocumentSourceLink } from '../components/documents/DocumentSourceLink'
import { NO_ORDER_LINKS, useDocumentFormScope } from '../components/documents/document-form-context'
import { AddressField } from '../components/forms/AddressField'
import { SearchPicker, useSearchPicker } from '../components/SearchPicker'
import { customerPartyOf } from '../hooks/document-data'
import { useBookId } from '../hooks/useBook'
import { useBookHref } from '../hooks/useBookHref'
import { useDocumentCustomerOptions } from '../hooks/useDocumentCustomerOptions'
import { type CustomerAddress, formatAddressLines } from '../lib/address'
import { bookKey, inBook } from '../lib/book-query'
import { PICKER_LIMIT } from '../lib/customer-tree'
import { dueDateFor } from '../lib/document-dates'
import {
    clearedCustomerFills,
    customerFills,
    defaultTaxRateId,
    lineTaxableDefaults,
} from '../lib/document-fills'
import {
    EMPTY_ADDRESS_TEXT,
    NO_CUSTOMER_TEXT,
    NO_PARTY_TEXT,
    NO_VENDOR_TEXT,
    PURCHASE_ORDER_MESSAGES,
} from '../lib/document-texts'
import { textOf } from '../lib/form-values'
import type { PaymentTermKey } from '../lib/payment-terms'
import {
    isPurchaseAccountListed,
    VENDOR_PICKER_EMPTY_TEXT,
    vendorPickerOptions,
} from '../lib/purchase-pickers'
import { DOCUMENT_PARTIES, type DocumentParty, ESTIMATE_KIND } from '../lib/sales-document-kinds'
import { useDocumentBandStore } from '../stores/document-band-store'
import { EmailField } from './contact-fields'
import { TaxRateField } from './tax-fields'
import { PaymentTermsField } from './vendor-fields'

// A sales document host's header built-ins. Core hands each one only its own value and
// onChange; a field that fills its siblings reads the form through `useFormContext` and
// sets them in its own change handler, never in an effect. What the screen loaded (the
// form's customer, the tax rates), the form's band key and the kind come from
// DocumentForm's scope.

const DIRTY = { shouldDirty: true } as const

// The stored terms key, or '' for anything else.
function termsOf(value: unknown): PaymentTermKey {
    return textOf(value) as PaymentTermKey
}

function productIdsOf(rows: readonly TableRow[]): string[] {
    return [...new Set(rows.map(row => textOf(row.product)).filter(id => id !== ''))]
}

function useCustomerPick(value: string, onChange: (value: unknown) => void) {
    const bookId = useBookId()
    const [customersCollection, productsCollection] = useStore('books_customers', 'books_products')
    // Each line's product's `taxable`, read once for a pick that resets the flags.
    const productTaxableOf = async (rows: readonly TableRow[]) => {
        const ids = productIdsOf(rows)
        if (ids.length === 0) return new Map<string, boolean>()
        const products = await queryOnce({
            query: q =>
                q
                    .from({ p: productsCollection })
                    .where(({ p }) => and(inArray(p.id, ids), inBook(p.book, bookId))),
        })
        return new Map(products.map(product => [product.id, product.taxable]))
    }
    const { getValues, setValue } = useFormContext<FormValues>()
    const scope = useDocumentFormScope()
    // The last pick's read failed: local UI state that only this field shows.
    const [pickFailed, setPickFailed] = useState(false)
    // "No customer" (a kind whose customer is optional): Bill to and Email clear and Tax
    // goes to the book's default rate; the lines' taxable flags stay.
    const clear = () => {
        const fills = clearedCustomerFills(defaultTaxRateId(scope.taxRows))
        onChange('')
        setValue('bill_to', fills.bill_to, DIRTY)
        setValue('email', fills.email, DIRTY)
        setValue('tax_rate', fills.tax_rate, DIRTY)
    }
    const pick = async (id: string) => {
        if (id === value) return
        setPickFailed(false)
        if (id === '') {
            clear()
            return
        }
        try {
            const customer = await queryOnce({
                query: q =>
                    q
                        .from({ c: customersCollection })
                        .where(({ c }) => and(eq(c.id, id), inBook(c.book, bookId)))
                        .findOne(),
            })
            if (!customer) throw new Error(`customer ${id} not found`)
            const previousExempt =
                value === '' ? null : (customerPartyOf(scope.party ?? null)?.tax_exempt ?? null)
            const fills = customerFills(
                customer,
                scope.taxRows,
                textOf(getValues('date')),
                previousExempt,
                scope.kind
            )
            const rows = (getValues('lines') ?? []) as TableRow[]
            const taxable = fills.resetTaxable ? await productTaxableOf(rows) : null
            onChange(id)
            setValue('bill_to', fills.bill_to, DIRTY)
            setValue('email', fills.email, DIRTY)
            setValue('tax_rate', fills.tax_rate, DIRTY)
            // Only a kind with Terms and a Due date (an invoice) gets them filled.
            if (fills.terms !== undefined) setValue('terms', fills.terms, DIRTY)
            if (typeof fills.due_date === 'string') setValue('due_date', fills.due_date, DIRTY)
            if (taxable)
                setValue('lines', lineTaxableDefaults(rows, taxable, fills.isExempt), DIRTY)
        } catch (error) {
            log.warn(`books.${scope.kind.key}`, 'customer pick could not read the customer', {
                customer: id,
                error: String(error),
            })
            setPickFailed(true)
        }
    }
    return { pick, pickFailed }
}

// The party's noun in the picker's texts: "customer", "vendor".
function partyNounOf(party: DocumentParty): string {
    return party.label.toLowerCase()
}

function partyTriggerLabel(value: string, scope: ReturnType<typeof useDocumentFormScope>) {
    const noun = partyNounOf(DOCUMENT_PARTIES[scope.kind.party])
    if (!value)
        return scope.kind.customerRequired ? `Choose a ${noun}` : NO_PARTY_TEXT[scope.kind.party]
    if (scope.party) return scope.party.display_name
    return scope.isPartyLoading ? '…' : `Unknown ${noun}`
}

const TAP = { minHeight: 44 }

function CustomerLoadError({ isVisible, onRetry }: { isVisible: boolean; onRetry?: () => void }) {
    const { kind } = useDocumentFormScope()
    if (!isVisible) return null
    const retry = onRetry ? (
        <Button variant="outline" size="sm" style={TAP} onPress={onRetry}>
            <ButtonText>Retry</ButtonText>
        </Button>
    ) : null
    const testID = `${kind.testId}-${DOCUMENT_PARTIES[kind.party].field}-load-error`
    return (
        <View
            accessibilityRole="alert"
            testID={testID}
            className="mt-1 flex-row items-center gap-2"
        >
            <Text className="min-w-0 flex-1 text-xs text-danger">
                {kind.messages.customerLoadFailed}
            </Text>
            {retry}
        </View>
    )
}

// The forms engine names each field's control `form-input-<key>`; Bill to's links are
// not fields, so a pick passes over them.
const FIELD_CONTROLS = '[data-testid^="form-input-"]'

// The field control after `from` in this form's order, on web: the header fields are core
// and Books components side by side, and core's select takes no focus ref, so the DOM
// order inside the form is the one order they all follow. Nothing moves when `from` is
// not one of this form's controls. Native moves no focus (spec §6: pickers open by tap).
// The root is the document form's own (`<test id>-form`): an earlier document screen can
// stay mounted under this one.
function focusNextField(from: PressableInstance | null, formTestId: string) {
    if (Platform.OS !== 'web' || typeof HTMLElement === 'undefined') return
    if (!(from instanceof HTMLElement)) return
    const root = from.closest(`[data-testid="${formTestId}"]`)
    if (!root) return
    const fields = Array.from(root.querySelectorAll<HTMLElement>(FIELD_CONTROLS)).filter(
        node => node.tabIndex >= 0 && node.getClientRects().length > 0
    )
    const at = fields.indexOf(from)
    if (at < 0) return
    fields[at + 1]?.focus()
}

/**
 * The party picker's focus, the one place for both party fields: on web the trigger takes
 * focus once, when it first attaches (SearchPicker `autoFocus`). A screen that comes back
 * into view (Back over a pushed screen) is the same mounted form, so focus does not move
 * then, nor on a form that replaced the document's read view (scope.focusesFirstField).
 * Native moves no focus (a focused field raises the soft keyboard).
 */
function usePartyFocus(formTestId: string) {
    const { focusesFirstField } = useDocumentFormScope()
    const trigger = useRef<PressableInstance | null>(null)
    const triggerRef = useCallback((node: PressableInstance | null) => {
        trigger.current = node
    }, [])
    const autoFocus = Platform.OS === 'web' && focusesFirstField
    const focusNext = () => focusNextField(trigger.current, formTestId)
    return { autoFocus, triggerRef, focusNext }
}

// The muted hint under the picker for a customer marked tax exempt.
function CustomerExemptHint({ isVisible, testID }: { isVisible: boolean; testID: string }) {
    if (!isVisible) return null
    return (
        <Text testID={testID} className="mt-1 text-xs text-muted-foreground">
            Tax exempt
        </Text>
    )
}

// The customer's name on an invoice made from an estimate, whose customer cannot change:
// '…' while the form's customer loads; its load error and Retry draw under it.
function readOnlyCustomerText(scope: ReturnType<typeof useDocumentFormScope>): string {
    if (scope.party) {
        const suffix = scope.party.inactive ? ' (inactive)' : ''
        return `${scope.party.display_name}${suffix}`
    }
    return scope.isPartyLoading ? '…' : ''
}

/**
 * Customer on an invoice made from an estimate (`isReadOnly` mode): the customer's name
 * as text, not a Tab stop, with the "From estimate <n>" link under it, which opens the
 * estimate and is the band's Tab stop after Customer. The number is the screen's read
 * (scope.estimateNumber), so the link waits on no query of its own.
 */
function ReadOnlyCustomer() {
    const scope = useDocumentFormScope()
    const { kind } = scope
    const name = readOnlyCustomerText(scope)
    const retry = scope.partyLoadFailed ? scope.retryParty : undefined
    const label = `From estimate ${scope.estimateNumber}`
    const ids = { name: `${kind.testId}-customer-read-only`, link: `${kind.testId}-from-estimate` }
    return (
        <View className="gap-1">
            <Text testID={ids.name} className="py-2 text-sm text-foreground">
                {name}
            </Text>
            <DocumentSourceLink
                label={label}
                kind={ESTIMATE_KIND}
                id={scope.estimateId}
                testID={ids.link}
            />
            <CustomerLoadError isVisible={scope.partyLoadFailed} onRetry={retry} />
        </View>
    )
}

/**
 * Customer: a picker over active customers ("Parent: Child" for a sub-customer). A
 * stored customer that is now inactive shows by name. Picking one fills Bill to, Email,
 * Tax, an invoice's Terms and Due date, and the lines' taxable flags on the first pick
 * or when the exemption changes, and moves focus on to the next field. A kind whose
 * customer is optional (a sales receipt) offers "No customer" first, which clears Bill
 * to and Email and sets the default rate. An exempt customer shows "Tax exempt" under
 * the picker. Focused once at open, on web only. On an invoice that names an estimate
 * the customer is read only (ReadOnlyCustomer).
 */
export function CustomerField(props: BuiltinFieldProps) {
    const { estimateId } = useDocumentFormScope()
    if (estimateId !== '') return <ReadOnlyCustomer />
    return <CustomerPickerField {...props} />
}

// The party picker. Its label is the form definition's (an admin may relabel the locked
// built-in); its field, test ids and noun texts come from the kind's party
// (DOCUMENT_PARTIES). The options query, the pick's fills and the tax-exempt hint are the
// customer's: only the sales kinds draw this picker (a bill's is VendorField).
function CustomerPickerField({ value, onChange, disabled, label }: BuiltinFieldProps) {
    const id = textOf(value)
    const scope = useDocumentFormScope()
    const party = DOCUMENT_PARTIES[scope.kind.party]
    const fieldKey = party.field
    const noun = partyNounOf(party)
    const picker = useSearchPicker()
    const focus = usePartyFocus(`${scope.kind.testId}-form`)
    const options = useDocumentCustomerOptions(picker.debouncedTerm, picker.isOpen)
    // Another customer drops a removable source link (a credit memo's invoice, a refund's
    // sales receipt: the source is the old one's), when the pick lands: a pick whose read
    // fails keeps the customer and the link. A payout's link cannot be removed
    // (sourceLink.canRemove), so a pick keeps it.
    const onCustomerChange = (next: unknown) => {
        if (next !== id && scope.sourceLink.canRemove) scope.sourceLink.remove()
        onChange(next)
    }
    const { pick, pickFailed } = useCustomerPick(id, onCustomerChange)
    // A payout's customer is the credit memo's and cannot change (spec §3.3): the picker is
    // drawn disabled, out of the Tab order, and the date takes the form's first focus.
    const isDisabled = disabled || scope.sourceLink.locksParty
    const triggerLabel = partyTriggerLabel(id, scope)
    const triggerSuffix = scope.party?.inactive ? '(inactive)' : undefined
    const onPick = (next: string) => {
        void pick(next)
    }
    const retry = scope.partyLoadFailed ? scope.retryParty : undefined
    const noneOption = scope.kind.customerRequired
        ? undefined
        : { label: NO_CUSTOMER_TEXT, testID: `form-input-${fieldKey}-none` }
    const isExempt = id !== '' && customerPartyOf(scope.party ?? null)?.tax_exempt === true
    return (
        <View>
            <SearchPicker
                picker={picker}
                title={label}
                triggerLabel={triggerLabel}
                isPlaceholder={!id}
                triggerSuffix={triggerSuffix}
                triggerAccessibilityLabel={`${label}: ${id ? triggerLabel : 'none'}`}
                triggerTestId={`form-input-${fieldKey}`}
                disabled={isDisabled}
                searchPlaceholder={`Search ${noun}s`}
                searchTestId={`form-input-${fieldKey}-search`}
                options={options.options}
                optionTestIdPrefix={`form-input-${fieldKey}-option`}
                value={id}
                onChange={onPick}
                noneOption={noneOption}
                isLoading={options.isLoading}
                loadFailed={options.loadFailed}
                onRetry={options.retry}
                emptyText={`No ${noun}s match`}
                autoFocus={focus.autoFocus}
                triggerRef={focus.triggerRef}
                onPicked={focus.focusNext}
            />
            <CustomerExemptHint
                isVisible={isExempt}
                testID={`${scope.kind.testId}-customer-exempt`}
            />
            <CustomerLoadError isVisible={pickFailed || scope.partyLoadFailed} onRetry={retry} />
        </View>
    )
}

/**
 * A bill's Vendor picker options: active vendors by name, the stored vendor too when it
 * is now inactive (a correction keeps its original's vendor; vendorPickerOptions marks
 * it), searched on the client on the name. The query runs only while the picker is open;
 * the server limit applies only while not searching, so a limit never cuts matches. The
 * vendor refund's Vendor picker reads the same options (with no stored vendor).
 */
export function useVendorOptions(term: string, isOpen: boolean, storedId: string) {
    const bookId = useBookId()
    const [vendorsCollection] = useStore('books_vendors')
    const isSearching = term.trim() !== ''
    const query = useLiveQuery({
        query: q => {
            if (!isOpen) return null
            const base = q
                .from({ v: vendorsCollection })
                .where(({ v }) =>
                    and(or(eq(v.inactive, false), eq(v.id, storedId)), inBook(v.book, bookId))
                )
                .orderBy(({ v }) => v.display_name)
                .select(({ v }) => ({
                    id: v.id,
                    display_name: v.display_name,
                    code: v.code,
                    inactive: v.inactive,
                }))
            return isSearching ? base : base.limit(PICKER_LIMIT)
        },
        queryKey: bookKey(bookId, 'books.document.vendors', isOpen, isSearching, storedId),
    })
    const loadFailed = query.isError
    const isLoading = isOpen && !loadFailed && query.isLoading
    const options = vendorPickerOptions(query.data ?? [], storedId, term)
    const emptyText = isSearching ? 'No vendors match' : VENDOR_PICKER_EMPTY_TEXT
    const retry = () => {
        void recoverLiveQueries({
            queries: [query.collection],
            sources: [vendorsCollection],
            onError: err => log.error('books.document.vendors', err),
        })
    }
    return { options, isLoading, loadFailed, retry, emptyText }
}

/**
 * A vendor pick reads the vendor, and its default expense account when it has one, then
 * sets each field the kind's `partyFills` returns (a bill's Mailing address, Terms, Due
 * date, and the first account line's empty Account when the Account picker lists that
 * account); a kind without `partyFills` fills nothing. "No vendor" (a kind whose vendor
 * is optional) clears the vendor and fills nothing. A read that fails leaves the form as
 * it was and shows the load error with Retry under the picker.
 */
function useVendorPick(value: string, onChange: (value: unknown) => void) {
    const bookId = useBookId()
    const [vendorsCollection, accountsCollection] = useStore('books_vendors', 'books_accounts')
    const { getValues, setValue } = useFormContext<FormValues>()
    const { kind, partyFills } = useDocumentFormScope()
    // The last pick's read failed: local UI state that only this field shows.
    const [pickFailed, setPickFailed] = useState(false)
    // The Account picker's own rule (isPurchaseAccountListed, as purchaseAccountOptions).
    const isListedAccount = async (id: string) => {
        if (id === '') return false
        const account = await queryOnce({
            query: q =>
                q
                    .from({ a: accountsCollection })
                    .where(({ a }) => and(eq(a.id, id), inBook(a.book, bookId)))
                    .findOne(),
        })
        return isPurchaseAccountListed(account)
    }
    const pick = async (id: string) => {
        if (id === value) return
        setPickFailed(false)
        if (id === '') {
            onChange('')
            return
        }
        try {
            const vendor = await queryOnce({
                query: q =>
                    q
                        .from({ v: vendorsCollection })
                        .where(({ v }) => and(eq(v.id, id), inBook(v.book, bookId)))
                        .findOne(),
            })
            if (!vendor) throw new Error(`vendor ${id} not found`)
            const accountIsListed = await isListedAccount(vendor.expense_account)
            const fills = partyFills?.(vendor, accountIsListed, getValues()) ?? {}
            onChange(id)
            for (const [key, fill] of Object.entries(fills)) setValue(key, fill, DIRTY)
        } catch (error) {
            log.warn(`books.${kind.key}`, 'vendor pick could not read the vendor', {
                vendor: id,
                error: String(error),
            })
            setPickFailed(true)
        }
    }
    return { pick, pickFailed }
}

/**
 * The SearchPicker props a vendor picker shares (Vendor on a purchase kind, an item's
 * Preferred vendor): the field's test ids, the vendor options and their load state.
 */
export function vendorPickerProps({
    picker,
    fieldKey,
    label,
    id,
    triggerLabel,
    disabled,
    options,
}: {
    picker: ReturnType<typeof useSearchPicker>
    fieldKey: string
    label: string
    id: string
    triggerLabel: string
    disabled: boolean
    options: ReturnType<typeof useVendorOptions>
}) {
    return {
        picker,
        title: label,
        triggerLabel,
        isPlaceholder: !id,
        triggerAccessibilityLabel: `${label}: ${id ? triggerLabel : 'none'}`,
        triggerTestId: `form-input-${fieldKey}`,
        disabled,
        searchPlaceholder: 'Search vendors',
        searchTestId: `form-input-${fieldKey}-search`,
        options: options.options,
        optionTestIdPrefix: `form-input-${fieldKey}-option`,
        value: id,
        isLoading: options.isLoading,
        loadFailed: options.loadFailed,
        onRetry: options.retry,
        emptyText: options.emptyText,
    }
}

/**
 * Vendor on a purchase kind: a picker over active vendors by name. A stored vendor that
 * is now inactive shows by name with "(inactive)". Picking one fills the band
 * (useVendorPick) and moves focus on to the next field control (the band's links are no
 * field controls). A kind whose vendor is optional offers "No vendor" first, and its
 * empty trigger reads "No vendor" muted. Focused once at open (usePartyFocus), on web
 * only; native opens it by tap. The vendor is fixed, drawn disabled and out of the Tab
 * order, on a bill made from a purchase order (sourceLink.locksParty) and on an order a
 * bill names (orderLinks.locksVendor, spec §3.8); a failed read of the order's bills shows
 * its error with Retry under it.
 */
export function VendorField({ value, onChange, disabled, label }: BuiltinFieldProps) {
    const id = textOf(value)
    const scope = useDocumentFormScope()
    const orderLinks = scope.orderLinks ?? NO_ORDER_LINKS
    const isDisabled = disabled || scope.sourceLink.locksParty || orderLinks.locksVendor
    const party = DOCUMENT_PARTIES[scope.kind.party]
    const fieldKey = party.field
    const picker = useSearchPicker()
    const focus = usePartyFocus(`${scope.kind.testId}-form`)
    const options = useVendorOptions(picker.debouncedTerm, picker.isOpen, id)
    const { pick, pickFailed } = useVendorPick(id, onChange)
    const triggerLabel = partyTriggerLabel(id, scope)
    const triggerSuffix = scope.party?.inactive ? '(inactive)' : undefined
    const onPick = (next: string) => {
        void pick(next)
    }
    const retry = scope.partyLoadFailed ? scope.retryParty : undefined
    const testID = `${scope.kind.testId}-${fieldKey}`
    const showsLoadError = pickFailed || scope.partyLoadFailed
    const noneOption = scope.kind.customerRequired
        ? undefined
        : { label: NO_VENDOR_TEXT, testID: `form-input-${fieldKey}-none` }
    const shared = vendorPickerProps({
        picker,
        fieldKey,
        label,
        id,
        triggerLabel,
        disabled: isDisabled,
        options,
    })
    return (
        <View testID={testID}>
            <SearchPicker
                {...shared}
                triggerSuffix={triggerSuffix}
                onChange={onPick}
                noneOption={noneOption}
                autoFocus={focus.autoFocus}
                triggerRef={focus.triggerRef}
                onPicked={focus.focusNext}
            />
            <CustomerLoadError isVisible={showsLoadError} onRetry={retry} />
            <OrderBillsLoadError
                isVisible={orderLinks.loadFailed}
                onRetry={orderLinks.retry}
                testID={`${testID}-bills-error`}
            />
        </View>
    )
}

// Under an order's Vendor: the read of the order's bills failed, so its linked lines and
// its Vendor are fixed as its posted bills say until Retry reads them.
function OrderBillsLoadError({
    isVisible,
    onRetry,
    testID,
}: {
    isVisible: boolean
    onRetry: () => void
    testID: string
}) {
    if (!isVisible) return null
    return (
        <View
            accessibilityRole="alert"
            testID={testID}
            className="mt-1 flex-row items-center gap-2"
        >
            <Text className="min-w-0 flex-1 text-xs text-danger">
                {PURCHASE_ORDER_MESSAGES.billsLoadFailed}
            </Text>
            <Button variant="outline" size="sm" style={TAP} onPress={onRetry}>
                <ButtonText>Retry</ButtonText>
            </Button>
        </View>
    )
}

function isEditingBand(bandKey: string, editingFor: string | null) {
    return bandKey !== '' && editingFor === bandKey
}

const OPEN_KEYS = new Set(['Enter', ' '])

function LinkButton({
    label,
    onPress,
    testID,
    isVisible,
}: {
    label: string
    onPress: () => void
    testID: string
    isVisible: boolean
}) {
    if (!isVisible) return null
    // A Tab stop right after Customer (spec Tab order), with no shortcut. Enter or Space
    // opens it: react-native-web leaves a focused link's keys to the browser's native
    // link, but with no href it renders a plain element that the browser never clicks.
    const onKeyDown = (event: KeyDownEvent) => {
        if (!OPEN_KEYS.has(event.nativeEvent.key)) return
        event.preventDefault()
        onPress()
    }
    return (
        <Pressable
            accessibilityRole="link"
            onPress={onPress}
            onKeyDown={onKeyDown}
            testID={testID}
            className="py-1"
        >
            <Text className="text-sm text-primary">{label}</Text>
        </Pressable>
    )
}

function AddressLines({ lines }: { lines: string[] }) {
    const rows = lines.map((line, index) => (
        <Text key={`${index}-${line}`} className="text-sm text-foreground">
            {line}
        </Text>
    ))
    return <>{rows}</>
}

function addressOf(value: unknown): CustomerAddress | null {
    return value && typeof value === 'object' ? (value as CustomerAddress) : null
}

interface BillToBodyProps extends BuiltinFieldProps {
    isEditing: boolean
    showsNoCustomer: boolean
    // Muted text for a picked party with no address ('' draws nothing).
    emptyText: string
}

function BillToBody(props: BillToBodyProps) {
    const { isEditing, showsNoCustomer, emptyText, fieldKey, value, onChange, disabled } = props
    if (isEditing) {
        return (
            <AddressField
                fieldKey={fieldKey}
                value={value}
                onChange={onChange}
                disabled={disabled}
                variant="billing"
            />
        )
    }
    const lines = formatAddressLines(addressOf(value))
    if (lines.length === 0 && showsNoCustomer) {
        return <Text className="text-sm text-muted-foreground">{NO_CUSTOMER_TEXT}</Text>
    }
    if (lines.length === 0 && emptyText !== '') {
        return <Text className="text-sm text-muted-foreground">{emptyText}</Text>
    }
    return <AddressLines lines={lines} />
}

/**
 * The party's address (a sales document's Bill to): the snapshot of the party's address
 * as text, with "Edit address" (reveals the address inputs and the Email input in the
 * band) and the party's edit link ("Edit customer"), which pushes the party's own form
 * (a customer's page on its Details tab), so Back returns to the unsaved document. The party, its field, its route and its words
 * come from the kind's party (DOCUMENT_PARTIES). With no party on a kind where it is
 * optional, a muted "No customer" until an address is typed; "Edit address" still works.
 * A picked party with no address shows the party's empty text (EMPTY_ADDRESS_TEXT: a
 * bill's "No mailing address"; an invoice's Bill to stays blank).
 */
export function BillToField(props: BuiltinFieldProps) {
    const { bandKey, kind } = useDocumentFormScope()
    const party = DOCUMENT_PARTIES[kind.party]
    const editingFor = useDocumentBandStore(s => s.editingFor)
    const edit = useDocumentBandStore(s => s.edit)
    const bookHref = useBookHref()
    const partyId = textOf(useWatch<FormValues>({ name: party.field }))
    const isEditing = isEditingBand(bandKey, editingFor)
    // A kind whose party is optional says so while the form names none.
    const showsNoCustomer = !kind.customerRequired && partyId === ''
    // Only a picked party's missing address is said; with none picked the field is blank.
    const emptyText = partyId === '' ? '' : EMPTY_ADDRESS_TEXT[kind.party]
    const onEditAddress = () => edit(bandKey)
    const onEditParty = () =>
        router.push(bookHref(`${party.routeBase}/${partyId}`, party.editParams))
    const ids = {
        address: `${kind.testId}-${party.addressField.replaceAll('_', '-')}`,
        editAddress: `${kind.testId}-edit-address`,
        editParty: `${kind.testId}-edit-${party.field}`,
    }
    return (
        <View testID={ids.address} className="gap-1">
            <BillToBody
                {...props}
                isEditing={isEditing}
                showsNoCustomer={showsNoCustomer}
                emptyText={emptyText}
            />
            <View className="flex-row flex-wrap gap-x-4">
                <LinkButton
                    label="Edit address"
                    onPress={onEditAddress}
                    testID={ids.editAddress}
                    isVisible={!isEditing && !props.disabled}
                />
                <LinkButton
                    label={party.editLabel}
                    onPress={onEditParty}
                    testID={ids.editParty}
                    isVisible={partyId !== ''}
                />
            </View>
        </View>
    )
}

/**
 * Mailing address on a bill: the vendor's address as a text snapshot, with "Edit address"
 * revealing the address inputs and "Edit vendor" pushing the vendor's form. The party
 * address field (BillToField) draws it: its field, test ids (`bill-mailing-address`,
 * `bill-edit-vendor`) and words follow the kind's party.
 */
export function MailingAddressField(props: BuiltinFieldProps) {
    return <BillToField {...props} />
}

// The hint's line under the input, in the classes of core's cell description; on an error
// the cell's error line (under it) takes its place.
function RefHintLine({ text, isVisible }: { text: string; isVisible: boolean }) {
    if (!isVisible) return null
    return <Text className="text-muted-foreground text-xs mt-1">{text}</Text>
}

// No bottom margin of its own: the field cell has it.
const REF_INPUT_WRAPPER = { className: 'gap-1.5' }

// The definition fields whose host component draws the field's hint itself, so the
// document form drops their stored description: core's cell draws a description and an
// error together, and a refused Vendor's bill no. shows its error in the hint's place.
export const SELF_HINTED_FIELDS: ReadonlySet<string> = new Set(['ref_no'])

/**
 * Vendor's bill no. (a bill) or Vendor's credit no. (a vendor credit): optional text in
 * core's labelled cell (`chrome: 'cell'`). The cell draws the label and, under the input,
 * the field's error (`form-field-ref_no-error`). This component draws the input, bound to
 * the document form's own field so a client rule and a server refusal (setError on
 * `ref_no`) give it core's error border, and the hint while the field has no error. The
 * hint is the definition's description of the field, or the form's own host layout
 * default when a stored form has none (the bill layout's VENDOR_REF_HINT, the vendor
 * credit layout's VENDOR_CREDIT_REF_HINT). The document form drops that description from
 * the cell (SELF_HINTED_FIELDS) and hands it here through its scope, so the hint shows
 * once. Outside a document form (a design canvas) the scope has no hint and core's cell
 * draws the description itself. The 40-character bound is the
 * schema's, counted on the trimmed text in code points as the server counts it, so the
 * input sets no maxLength (which counts untrimmed UTF-16 units) that could disagree with
 * it.
 */
export function VendorRefField({ fieldKey, label, disabled }: BuiltinFieldProps) {
    const { control } = useFormContext<FormValues>()
    const { errors } = useFormState({ control, name: fieldKey })
    const hasError = errors[fieldKey] !== undefined
    const { kind, hints } = useDocumentFormScope()
    const hint = hints[fieldKey] ?? ''
    const showsHint = !hasError && hint !== ''
    const testID = `${kind.testId}-${fieldKey.replaceAll('_', '-')}`
    return (
        <View testID={testID}>
            <TextInput
                name={fieldKey}
                control={control}
                hideError
                wrapperProps={REF_INPUT_WRAPPER}
                testID={`form-input-${fieldKey}`}
                accessibilityLabel={label}
                keyboardType="default"
                autoCapitalize="none"
                autoComplete="off"
                editable={!disabled}
            />
            <RefHintLine text={hint} isVisible={showsHint} />
        </View>
    )
}

function EmailText({ value }: { value: string }) {
    if (!value) return null
    return <Text className="text-sm text-foreground">{value}</Text>
}

// Email: the customer's email as text until "Edit address", then core's email input.
export function BandEmailField(props: BuiltinFieldProps) {
    const { bandKey, kind } = useDocumentFormScope()
    const editingFor = useDocumentBandStore(s => s.editingFor)
    const isEditing = isEditingBand(bandKey, editingFor)
    const body = isEditing ? <EmailField {...props} /> : <EmailText value={textOf(props.value)} />
    const testID = `${kind.testId}-email`
    return <View testID={testID}>{body}</View>
}

// Terms: picking one also sets Due date from the invoice date; None leaves it.
export function DocumentTermsField(props: BuiltinFieldProps) {
    const { kind } = useDocumentFormScope()
    const { getValues, setValue } = useFormContext<FormValues>()
    const onChange = (next: unknown) => {
        props.onChange(next)
        const due = dueDateFor(textOf(getValues('date')), termsOf(next))
        if (due !== null) setValue('due_date', due, DIRTY)
    }
    const testID = `${kind.testId}-terms`
    return (
        <View testID={testID}>
            <PaymentTermsField {...props} onChange={onChange} />
        </View>
    )
}

interface DayFieldProps {
    fieldKey: string
    label: string
    value: unknown
    disabled: boolean
    onChange: (value: string) => void
    // Focused once at mount (core DateField's rule).
    autoFocus?: boolean
}

// A document's day built-in on core DateField; the estimate's day fields reuse it.
export function DayField({
    fieldKey,
    label,
    value,
    disabled,
    onChange,
    autoFocus = false,
}: DayFieldProps) {
    const onDateChange = (next: string | null) => onChange(next ?? '')
    return (
        <DateField
            value={textOf(value) || null}
            onChange={onDateChange}
            withTime={false}
            disabled={disabled}
            accessibilityLabel={label}
            autoFocus={autoFocus}
            testID={`form-input-${fieldKey}`}
        />
    )
}

// Invoice date: a change also sets Due date from the terms, when there are terms. On an
// invoice that names an estimate the Customer is text, not an input, and on a payout the
// Customer is disabled (its link locks the party), as is the Vendor of a bill made from a
// purchase order and of an order a bill names, so the date takes the form's first focus
// (web only, as Customer's).
export function DocumentDateField(props: BuiltinFieldProps) {
    const { getValues, setValue } = useFormContext<FormValues>()
    const { estimateId, sourceLink, focusesFirstField, orderLinks } = useDocumentFormScope()
    const locksVendor = orderLinks?.locksVendor ?? false
    const isPartyFixed = estimateId !== '' || sourceLink.locksParty || locksVendor
    const isFirstField = isPartyFixed && focusesFirstField && Platform.OS === 'web'
    const onChange = (next: string) => {
        props.onChange(next)
        const due = dueDateFor(next, termsOf(getValues('terms')))
        if (due !== null) setValue('due_date', due, DIRTY)
    }
    return <DayField {...props} onChange={onChange} autoFocus={isFirstField} />
}

// Due date: a typed date is kept, and so are the terms.
export function DueDateField(props: BuiltinFieldProps) {
    return <DayField {...props} onChange={props.onChange} />
}

// Tax: "None" first, then the active rates and groups (an inactive stored choice is
// listed for the value it mounted with: TaxRateField's rule).
export function DocumentTaxField(props: BuiltinFieldProps) {
    const { kind } = useDocumentFormScope()
    const testID = `${kind.testId}-tax`
    return (
        <View testID={testID}>
            <TaxRateField {...props} />
        </View>
    )
}
