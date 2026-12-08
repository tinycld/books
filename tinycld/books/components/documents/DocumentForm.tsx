import { useBreakpoint } from '@tinycld/core/components/workspace/useBreakpoint'
import type { FormDefinition } from '@tinycld/core/lib/forms/definition'
import { log } from '@tinycld/core/lib/logger'
import { recoverLiveQueries } from '@tinycld/core/lib/recover-live-queries'
import { formatHint, ScopeProvider } from '@tinycld/core/lib/shortcuts'
import { useServerActionState } from '@tinycld/core/lib/use-writes-available'
import { FormErrorSummary } from '@tinycld/core/ui/form'
import { FormRenderer, NARROW_BELOW } from '@tinycld/core/ui/forms'
import { useContainerWidth } from '@tinycld/core/ui/forms/use-container-width'
import { router } from 'expo-router'
import {
    type ComponentProps,
    type ComponentType,
    type ReactNode,
    useEffect,
    useId,
    useMemo,
    useState,
} from 'react'
import { FormProvider, type UseFormReturn, useFormState, useWatch } from 'react-hook-form'
import { ScrollView, Text, View } from 'react-native'
import { SELF_HINTED_FIELDS } from '../../forms/document-fields'
import { estimateNumberOf, expiredOnOf, payoutMemoOf } from '../../hooks/document-data'
import { useBackToEntries } from '../../hooks/useBackToEntries'
import { useBookHref } from '../../hooks/useBookHref'
import { useCopyEstimateLink } from '../../hooks/useCopyEstimateLink'
import { useDocumentAttachments } from '../../hooks/useDocumentAttachments'
import {
    deleteDialogTexts,
    useDocumentDelete,
    useScreenHoldRelease,
} from '../../hooks/useDocumentDelete'
import { type DocumentFormState, useDocumentForm } from '../../hooks/useDocumentForm'
import { useDocumentSave } from '../../hooks/useDocumentSave'
import type { DocumentScreenData } from '../../hooks/useDocumentScreen'
import { useDocumentShortcuts } from '../../hooks/useDocumentShortcuts'
import { useFormLeaveGuard } from '../../hooks/useFormLeaveGuard'
import { usePdfDownload } from '../../hooks/usePdfDownload'
import { useOrderFormLinks } from '../../hooks/usePurchaseOrderBills'
import { invoiceLinkLabel } from '../../lib/credit-memo-link'
import { DOCUMENT_PDF_KEY } from '../../lib/document-actions'
import {
    DOCUMENT_FOOTER_MENU_SPACER,
    DOCUMENT_FOOTER_ROW,
    DOCUMENT_FOOTER_SPANS,
    type FooterSpan,
    type FooterSpans,
    footerSpansOf,
} from '../../lib/document-footer-layout'
import { documentFormTitle } from '../../lib/document-form-title'
import { canDeleteStatus, type DocumentStatus, quoteStatusOf } from '../../lib/document-lifecycle'
import { bigFigureText } from '../../lib/document-messages'
import { type DocumentTab, documentHref } from '../../lib/document-routes'
import { isSendKind, type SendKind } from '../../lib/document-send'
import {
    linkSourceLabel,
    payoutUnappliedText,
    purchaseOrderLinkLabel,
    refundSourceLabel,
    type SourceLinkKey,
} from '../../lib/document-source-links'
import { documentTaxOf, lineAmountViews, shownDocumentTotals } from '../../lib/document-tax'
import { lineTableRows } from '../../lib/document-values'
import { TOO_LARGE_TEXT } from '../../lib/entry-lines'
import { focusScreenControl } from '../../lib/focus-return'
import { formatMoney } from '../../lib/money'
import { purchaseTabOf } from '../../lib/purchase-lists'
import { withKeptOrderLines } from '../../lib/purchase-order-bills'
import type { PayoutLimits } from '../../lib/refund-payout'
import { todayIso } from '../../lib/register-range'
import { documentConflictText } from '../../lib/revision'
import { rootErrorOnly } from '../../lib/root-errors'
import {
    DOCUMENT_PARTIES,
    type DocumentFeatures,
    type DocumentLifecycle,
    type DocumentLineTable,
    type SalesDocumentKind,
} from '../../lib/sales-document-kinds'
import { hasSessionChanges, useAttachmentsStore } from '../../stores/attachments-store'
import type { BooksEstimates } from '../../types'
import { ConflictNotice } from '../ConflictNotice'
import { DeleteDraftDialog } from '../entries/DeleteDraftDialog'
import { DiscardDialog } from '../entries/DiscardDialog'
import { EntryBackLink } from '../entries/EntryHeader'
import { EntryLeaveContext } from '../entries/EntryLeaveContext'
import { CloseOverrideAction } from '../settings/CloseOverrideAction'
import { AttachmentsSection } from './AttachmentsSection'
import {
    DocumentActionBar,
    type DocumentActionBarProps,
    type DocumentMoreItem,
} from './DocumentActionBar'
import { DocumentHeader } from './DocumentHeader'
import { DocumentLoading } from './DocumentLoading'
import { DocumentPdfView } from './DocumentPdfView'
import { DocumentSaveBar, type DocumentSaveBarProps } from './DocumentSaveBar'
import { DocumentSentLine } from './DocumentSentLine'
import { DocumentTabs, openDocumentTab, TabPanel } from './DocumentTabs'
import { DocumentTotalsPanel, type DocumentTotalsView } from './DocumentTotalsPanel'
import {
    DocumentFormContext,
    type DocumentFormScope,
    DocumentLinesContext,
    type DocumentLinesView,
    NO_ORDER_LINKS,
    useDocumentFormScope,
} from './document-form-context'
import { useDocumentKind } from './document-kind-context'
import type { DocumentKind } from './document-kinds'
import { EstimateDeclineNote } from './EstimateDeclineNote'
import { SendDocumentDialog } from './send/SendDocumentDialog'

type EngineForm = UseFormReturn<Record<string, unknown>>

type DefinitionFields = FormDefinition['fields']

// One line table's part of the lines: the table built-in and the custom fields an admin
// put after it, up to the next table.
type LineTablePart = { table: DocumentLineTable; definition: FormDefinition }

// A field whose host component draws its hint (SELF_HINTED_FIELDS) loses the definition's
// description, so core's cell does not draw the hint a second time.
function withoutDrawnHint(field: DefinitionFields[number]) {
    if (!SELF_HINTED_FIELDS.has(field.key)) return field
    return { ...field, description: undefined }
}

// The descriptions withoutDrawnHint drops, by field key, for the host component that
// draws them (DocumentFormScope.hints). A field whose stored description is empty (an
// admin cleared it) gets the default description of the form's own host layout, so a
// kind never shows another kind's words.
function drawnHintsOf(
    definition: FormDefinition | null | undefined,
    host: DocumentFormState['host']
): Readonly<Record<string, string>> {
    const entries = (definition?.fields ?? []).flatMap(field => {
        if (!SELF_HINTED_FIELDS.has(field.key)) return []
        const hint = field.description || host.layout?.fields[field.key]?.description
        return hint ? [[field.key, hint] as const] : []
    })
    return Object.fromEntries(entries)
}

// Where the band is cut: before `row` (the field a kind's FormBandRow is drawn before;
// null for a kind with none) and at `ruled` (the kind's `bandSplitAt`, the ruled row).
type BandCuts = { row: string | null; ruled: string | null }

// The band's fields in up to three parts (plan decision, checkpoint 4): with both cuts,
// the fields before the row, the fields from the row up to the ruled row (`dates`, empty
// when the row is drawn right before the ruled row: a bill's), and the ruled row; with
// only the row's cut, the fields before it and the rest, unruled (a credit memo's band);
// with only `ruled`, the fields before it and the ruled row.
function bandPartsOf(bandFields: DefinitionFields, cuts: BandCuts) {
    const at = (key: string | null) => (key ? bandFields.findIndex(f => f.key === key) : -1)
    const rowAt = at(cuts.row)
    const ruledAt = at(cuts.ruled)
    if (rowAt >= 0 && ruledAt >= rowAt) {
        return {
            band: bandFields.slice(0, rowAt),
            dates: bandFields.slice(rowAt, ruledAt),
            second: bandFields.slice(ruledAt),
            isSecondRuled: true,
        }
    }
    const splitAt = rowAt >= 0 ? rowAt : ruledAt
    if (splitAt < 0) return { band: bandFields, dates: [], second: [], isSecondRuled: false }
    return {
        band: bandFields.slice(0, splitAt),
        dates: [],
        second: bandFields.slice(splitAt),
        isSecondRuled: rowAt < 0,
    }
}

// The definition around the line tables: the header band (every field before the first
// line table, an admin's custom fields included; cut in parts by bandPartsOf), the lines
// (every field from the first line table through the last, custom fields between them
// included, split per table), and the footer (Message and Memo, with the totals:
// DocumentFooter). Each renderer validates nothing itself: the core hooks build the whole
// definition's schema at save.
function splitDefinition(
    definition: FormDefinition,
    cuts: BandCuts,
    lineTables: readonly DocumentLineTable[]
) {
    const part = (fields: DefinitionFields): FormDefinition => {
        const pages = new Set(fields.map(field => field.page))
        return { ...definition, fields, pages: definition.pages.filter(p => pages.has(p.key)) }
    }
    const fields = definition.fields.map(withoutDrawnHint)
    const tableAt = lineTables
        .map(table => ({ table, at: fields.findIndex(field => field.key === table.key) }))
        .filter(entry => entry.at >= 0)
        .sort((a, b) => a.at - b.at)
    const first = tableAt[0]?.at ?? -1
    const last = tableAt[tableAt.length - 1]?.at ?? -1
    const bandFields = first < 0 ? fields : fields.slice(0, first)
    const bandParts = bandPartsOf(bandFields, cuts)
    const tables: LineTablePart[] = tableAt.map(({ table, at }, index) => {
        const end = index + 1 < tableAt.length ? tableAt[index + 1].at : last + 1
        return { table, definition: part(fields.slice(at, end)) }
    })
    const footer = first < 0 ? [] : fields.slice(last + 1)
    return {
        band: part(bandParts.band),
        bandDates: part(bandParts.dates),
        bandSecond: part(bandParts.second),
        isSecondRuled: bandParts.isSecondRuled,
        tables,
        footer: part(footer),
    }
}

// The footer's fields the kind draws: no Message without the message feature.
function footerOf(footer: FormDefinition, features: DocumentFeatures): FormDefinition {
    if (features.message) return footer
    return { ...footer, fields: footer.fields.filter(field => field.key !== 'message') }
}

/**
 * The party the form names now (DOCUMENT_PARTIES: a sales kind's customer): the stored
 * one, then each pick. Read through the kind's data source (`useParty`), one live query of
 * its own, so every header field and line cell reads the same row; while it loads the
 * party fields show their loading text, and a failed read shows their error with Retry.
 */
function useFormParty(form: EngineForm, documentKind: DocumentKind) {
    const field = DOCUMENT_PARTIES[documentKind.doc.party].field
    const watched = useWatch({ control: form.control, name: field })
    const id = typeof watched === 'string' ? watched : ''
    const read = documentKind.data.useParty(id)
    return { party: read.data, isLoading: read.isLoading, isError: read.isError, retry: read.retry }
}

function moneyOrTooLarge(cents: number, isTooLarge: boolean, currency: string) {
    return isTooLarge ? TOO_LARGE_TEXT : formatMoney(cents, currency)
}

// Every line table's rows, keyed by the table's key. One watch of all the tables, so a
// change to any of them recomputes the totals once.
function useWatchedTables(form: EngineForm, tables: readonly DocumentLineTable[]) {
    const names = useMemo(() => tables.map(table => table.key), [tables])
    const watched = useWatch({ control: form.control, name: names })
    return Object.fromEntries(names.map((name, index) => [name, watched[index]]))
}

// The live totals, the big figure and each line's Amount cell, from every line table and
// the chosen tax: one pass per change for the whole form. A kind with more than one table
// shows each table's subtotal (only a table with a line whose amount is not 0) in place
// of one Subtotal; a kind without sales tax has no tax line.
function useDocumentTotals(form: EngineForm, scope: DocumentFormScope) {
    const { kind } = scope
    const values = useWatchedTables(form, kind.lineTables)
    const taxRate = useWatch({ control: form.control, name: 'tax_rate' })
    const { tax, label } = documentTaxOf(scope.taxRows, typeof taxRate === 'string' ? taxRate : '')
    const amounts = Object.fromEntries(
        kind.lineTables.map(table => [
            table.key,
            lineAmountViews(lineTableRows(values, table.key), scope.currency),
        ])
    )
    const totals = shownDocumentTotals(values, tax, scope.currency, kind.lineTables)
    const figure = bigFigureText(totals, scope.currency)
    const none = '—'
    const tooLarge = totals?.isTooLarge ?? false
    const taxAmount = totals ? moneyOrTooLarge(totals.taxTotal, tooLarge, scope.currency) : none
    const hasOneTable = kind.lineTables.length <= 1
    const subtotal = totals?.subtotal ?? null
    const subtotalText =
        subtotal === null ? none : moneyOrTooLarge(subtotal, tooLarge, scope.currency)
    const taxLine = kind.features.tax && label !== null ? { label, amount: taxAmount } : null
    const view: DocumentTotalsView = {
        subtotal: hasOneTable ? subtotalText : null,
        tableSubtotals: totals?.tableSubtotals ?? [],
        tax: taxLine,
        total: figure,
        last: figure,
    }
    return { view, figure, amounts }
}

// Whether core draws the lines table as cards: it measures the table's container and
// switches below NARROW_BELOW. The lines renderers are the only children of the measured
// view and take its full width, so they all read the same width.
function useLinesAreCards() {
    const { width, onLayout } = useContainerWidth()
    return { isCards: width > 0 && width < NARROW_BELOW, onLayout }
}

interface RendererProps {
    state: DocumentFormState
    definition: FormDefinition
    testID: string
}

// No `scroll`: the screen owns the one scroll view. `summary="root"`: field errors show
// inline only, and the screen's own summary shows server refusals. A purchase order's
// lines that a bill names are kept (withKeptOrderLines).
function PartRenderer({ state, definition, testID }: RendererProps) {
    const linked = (useDocumentFormScope().orderLinks ?? NO_ORDER_LINKS).lines
    const ui = useMemo(() => withKeptOrderLines(state.ui, linked), [state.ui, linked])
    if (definition.fields.length === 0) return null
    return (
        <FormRenderer
            layout="sections"
            host={state.host}
            ui={ui}
            definition={definition}
            form={state.form}
            context={state.context}
            recordId={state.recordId}
            summary="root"
            testID={testID}
        />
    )
}

const BAND_CLASS = 'rounded-xl border border-border bg-surface-secondary p-4'

// The built-in a kind's FormBandRow is drawn before, unless the kind names another
// (DocumentKind.formBandRowBefore): its Tab stops come after the first row's (the
// Customer's links) and before the date's.
const FORM_BAND_ROW_BEFORE = 'date'

// The stored estimate whose customer decline the band shows: its id and its SAVED status.
type DeclineNoteTarget = { estimateId: string; status: BooksEstimates['status'] | undefined }

interface BandProps {
    state: DocumentFormState
    first: FormDefinition
    // The fields from the date up to the ruled row, on a kind with a FormBandRow and a
    // ruled row (empty otherwise).
    dates: FormDefinition
    second: FormDefinition
    isSecondRuled: boolean
    // The kind's row after the first part (DocumentKind.FormBandRow), or undefined.
    FormRow: ComponentType | undefined
    sentLine: SentLineTarget | null
    declineNote: DeclineNoteTarget | null
}

// A stored quote that is sent by email: its sent line (spec §3.6) shows in the band.
type SentLineTarget = { kind: SendKind; documentId: string; testID: string }

// The header band; a kind that splits it draws the fields from `bandSplitAt` on as a
// ruled second row inside it (`<test id>-payment`). A kind with a FormBandRow is cut
// before the date too, and draws its row after the first part with the band's row gap (a
// field cell's bottom margin) above and below it. With no ruled row, the rest follows the
// FormBandRow unruled (`<test id>-payment`); with one, the fields up to it follow unruled
// (`<test id>-band-dates`), then the ruled row. A stored quote's sent line, then its
// customer decline note, sit directly under the last row.
function DocumentBand(props: BandProps) {
    const { state, first, dates, second, isSecondRuled, FormRow, sentLine, declineNote } = props
    const { testId } = state.kind
    const ids = {
        band: `${testId}-band`,
        form: `${testId}-band-form`,
        dates: `${testId}-band-dates`,
    }
    const middleRow = FormRow ? <FormRow /> : null
    return (
        <View testID={ids.band} className={BAND_CLASS}>
            <PartRenderer state={state} definition={first} testID={ids.form} />
            {middleRow}
            <BandDatesRow state={state} definition={dates} testID={ids.dates} />
            <BandSecondRow state={state} definition={second} isRuled={isSecondRuled} />
            <BandSentLine target={sentLine} />
            <BandDeclineNote target={declineNote} />
        </View>
    )
}

function BandSentLine({ target }: { target: SentLineTarget | null }) {
    if (target === null) return null
    return (
        <View className="mt-4">
            <DocumentSentLine
                kind={target.kind}
                documentId={target.documentId}
                testID={target.testID}
            />
        </View>
    )
}

// The band's unruled part between a FormBandRow and the ruled row: the row above ends
// with the band's row gap, so it adds no margin.
function BandDatesRow({ state, definition, testID }: RendererProps) {
    if (definition.fields.length === 0) return null
    return (
        <View testID={testID}>
            <PartRenderer state={state} definition={definition} testID={`${testID}-form`} />
        </View>
    )
}

function BandDeclineNote({ target }: { target: DeclineNoteTarget | null }) {
    if (target === null) return null
    return (
        <EstimateDeclineNote
            estimateId={target.estimateId}
            status={target.status}
            testID="estimate-decline-note"
            className="mt-4"
        />
    )
}

function BandSecondRow({
    state,
    definition,
    isRuled,
}: Omit<RendererProps, 'testID'> & { isRuled: boolean }) {
    if (definition.fields.length === 0) return null
    const { testId } = state.kind
    const ids = { row: `${testId}-payment`, form: `${testId}-payment-form` }
    // Unruled (a kind with a FormBandRow): the row above already ends with the band's row
    // gap (the last field cell's bottom margin, or the FormBandRow's own), so no margin.
    const rowClass = isRuled ? 'mt-4 border-t border-border pt-4' : undefined
    return (
        <View testID={ids.row} className={rowClass}>
            <PartRenderer state={state} definition={definition} testID={ids.form} />
        </View>
    )
}

// The section heading above a line table that has one.
function LineTableHeading({ part, testID }: { part: LineTablePart; testID: string }) {
    const { heading } = part.table
    if (heading === null) return null
    return (
        <Text testID={testID} className="text-sm font-semibold text-foreground">
            {heading}
        </Text>
    )
}

// No field has the line-count error's key, so a change to the lines never revalidates it
// (as an invoice's `lines` error is): it is cleared when a line table's value changes,
// the user adding or filling a line, until the next Post checks the lines again. A
// subscription to the form's value events (as useAccountForm's root error), not a sync of
// state.
function useClearLineCountError(form: EngineForm, errorKey: string, tableKeys: string[]) {
    const tableKey = tableKeys.join(',')
    useEffect(() => {
        const names = tableKey.split(',')
        return form.subscribe({
            name: names,
            formState: { values: true },
            callback: () => {
                if (form.getFieldState(errorKey).error) form.clearErrors(errorKey)
            },
        })
    }, [form, errorKey, tableKey])
}

// Post's line-count error, under the first shown table of a form with several tables
// (DocumentFormState.lineCountError). Read through useFormState, so a submit that files or
// clears it re-renders this line only.
// `isShown` false (a kind whose error summary shows it) keeps only the clearing.
function LineCountError({
    form,
    errorKey,
    tableKeys,
    testID,
    isShown,
}: {
    form: EngineForm
    errorKey: string
    tableKeys: string[]
    testID: string
    isShown: boolean
}) {
    useClearLineCountError(form, errorKey, tableKeys)
    const { errors } = useFormState({ control: form.control, name: errorKey })
    const message = errors[errorKey]?.message
    if (!isShown || typeof message !== 'string' || message === '') return null
    return (
        <Text testID={testID} accessibilityRole="alert" className="text-xs text-destructive">
            {message}
        </Text>
    )
}

function SectionLineCountError({ state, part }: { state: DocumentFormState; part: LineTablePart }) {
    const rule = state.lineCountError
    if (!rule || rule.tableKey !== part.table.key) return null
    const testID = `${state.kind.testId}-line-error`
    const tableKeys = state.kind.lineTables.map(table => table.key)
    const isShown = !LINE_COUNT_IN_SUMMARY[state.kind.lifecycle]
    return (
        <LineCountError
            form={state.form as EngineForm}
            errorKey={rule.errorKey}
            tableKeys={tableKeys}
            testID={testID}
            isShown={isShown}
        />
    )
}

// One line table of a kind with more than one, in its own wrapper
// (`<test id>-<table key>`, underscores as dashes) under its heading. A table the form
// does not show (hidden in the definition) draws nothing, heading included.
function LineTableSection({ state, part }: { state: DocumentFormState; part: LineTablePart }) {
    const tableField = part.definition.fields.find(field => field.key === part.table.key)
    if (tableField?.hidden) return null
    const base = `${state.kind.testId}-${part.table.key.replace(/_/g, '-')}`
    const ids = { section: base, heading: `${base}-heading`, form: `${base}-form` }
    return (
        <View testID={ids.section} className="gap-2">
            <LineTableHeading part={part} testID={ids.heading} />
            <PartRenderer state={state} definition={part.definition} testID={ids.form} />
            <SectionLineCountError state={state} part={part} />
        </View>
    )
}

/**
 * The lines: a kind with one line table draws it as the one renderer of the lines (the
 * sales kinds, `<test id>-lines-form`); a kind with more draws each table in its own
 * section, in form order.
 */
function DocumentLines({ state, tables }: { state: DocumentFormState; tables: LineTablePart[] }) {
    if (tables.length === 1) {
        const testID = `${state.kind.testId}-lines-form`
        return <PartRenderer state={state} definition={tables[0].definition} testID={testID} />
    }
    const sections = tables.map(part => (
        <LineTableSection key={part.table.key} state={state} part={part} />
    ))
    return <View className="gap-6">{sections}</View>
}

interface FooterProps {
    state: DocumentFormState
    definition: FormDefinition
    totals: DocumentTotalsView
    /** The lines draw as cards (or the screen is a phone): no Amount column to sit under. */
    isStacked: boolean
    /** The Attachments section under Memo; null for a kind without attachments. */
    attachments: ReactNode
}

// How far the wide totals reach left of the Qty slot, px, with the notes kept as far
// back: at the narrowest floors the Qty to Amount slots leave a label about 157 px, less
// than a tax label such as "Denver combined (8.71%)" needs on one line.
const TOTALS_REACH = 40
const NOTES_SPAN_END = { paddingRight: TOTALS_REACH }
const TOTALS_REACH_LEFT = { marginLeft: -TOTALS_REACH }

/**
 * Message and Memo beside the totals. On the wide grid the totals sit on the grid's
 * slots (lib/document-footer-layout.ts), so they end under Amount; their labels reach
 * TOTALS_REACH further left, into room the notes leave free. When the lines draw as cards
 * there is no Amount column, so the footer stacks full width: the totals right under the
 * lines, then Message, then Memo. A bill's or an expense's Attachments section follows
 * Memo in the notes span (stacked: after Memo), so Tab goes from Memo to its rows.
 */
function DocumentFooter({ state, definition, totals, isStacked, attachments }: FooterProps) {
    const { testId } = state.kind
    const ids = { footer: `${testId}-footer`, form: `${testId}-footer-form` }
    const spans = footerSpansOfKind(state.document)
    const renderer = <PartRenderer state={state} definition={definition} testID={ids.form} />
    if (isStacked) {
        return (
            <View testID={ids.footer} className="gap-4">
                <DocumentTotalsPanel totals={totals} />
                {renderer}
                {attachments}
            </View>
        )
    }
    return (
        <View testID={ids.footer} style={DOCUMENT_FOOTER_ROW}>
            <View style={spans.left}>
                <View style={NOTES_SPAN_END} className="gap-4">
                    {renderer}
                    {attachments}
                </View>
            </View>
            <View style={spans.totals}>
                <View style={TOTALS_REACH_LEFT}>
                    <DocumentTotalsPanel totals={totals} />
                </View>
            </View>
            <FooterRightSpan span={spans.right} />
            <View style={DOCUMENT_FOOTER_MENU_SPACER} />
        </View>
    )
}

// The footer's spans on the grid of the kind's last line table (the sales lines; a bill's
// product table, whose Amount slot has the account table's size and place).
function footerSpansOfKind(documentKind: DocumentKind): FooterSpans {
    const tables = documentKind.doc.lineTables
    const last = tables[tables.length - 1]
    const spec = last ? documentKind.lineSpecs[last.key] : undefined
    if (!spec) return DOCUMENT_FOOTER_SPANS
    return footerSpansOf(spec.columns, spec.rowKinds)
}

// The slots after Amount (the sales lines' Taxable). A grid with none draws no span, so
// the row has no extra gap before the menu box and the totals end where Amount ends.
function FooterRightSpan({ span }: { span: FooterSpan }) {
    if (span.flexGrow === 0) return null
    return <View style={span} />
}

// A correction says what posting it does to the document it replaces.
function ReplaceNote({ kind, number }: { kind: SalesDocumentKind; number: string }) {
    if (!number) return null
    const noun = kind.noun.toLowerCase()
    const text = `Posting this replaces ${noun} ${number} under the same number. The original is voided. Until you post, ${number} stays as it is.`
    const testID = `${kind.testId}-replace-note`
    return (
        <Text testID={testID} className="text-sm text-muted-foreground">
            {text}
        </Text>
    )
}

// Where a kind's line-count error shows (keyed by DocumentLifecycle): under the first
// shown table (a posting kind's Post rule, beside the lines), or in the error summary (an
// order: its save rule is one of the form's own refusals, purchase order spec §3.3).
const LINE_COUNT_IN_SUMMARY: Record<DocumentLifecycle, boolean> = {
    posting: false,
    quote: false,
    order: true,
}

// The server's (or the save's) root error; and, for a kind that shows it here, the
// line-count error the save filed at `lineCountKey`. The server's answer comes first.
function ErrorSummary({
    form,
    testID,
    lineCountKey,
}: {
    form: EngineForm
    testID: string
    lineCountKey: string | undefined
}) {
    const { errors: formErrors } = useFormState({ control: form.control })
    const lineCount = lineCountKey ? formErrors[lineCountKey]?.message : undefined
    const lineCountMessage =
        typeof lineCount === 'string' && lineCount !== '' ? lineCount : undefined
    const message = formErrors.root?.server?.message ?? lineCountMessage
    const errors = rootErrorOnly({ root: { message } })
    return (
        <>
            <FormErrorSummary
                errors={errors}
                isEnabled={message !== undefined}
                variant="destructive"
                title={null}
                showFieldNames={false}
                testID={testID}
            />
            <CloseOverrideAction message={message} />
        </>
    )
}

// The bar by the kind's lifecycle: a posting kind's Save draft / Post bar, or a quote's
// Save bar.
function PostingActionBar({
    isVisible,
    ...props
}: DocumentActionBarProps & { isVisible: boolean }) {
    if (!isVisible) return null
    return <DocumentActionBar {...props} />
}

function QuoteSaveBar({ isVisible, ...props }: DocumentSaveBarProps & { isVisible: boolean }) {
    if (!isVisible) return null
    return <DocumentSaveBar {...props} />
}

// A quote's Send dialog: Save and send opens it on the saved quote once no save runs (a
// new quote's on the saved route's form, which has the record's id).
function FormSendDialog({
    isVisible,
    ...props
}: ComponentProps<typeof SendDocumentDialog> & { isVisible: boolean }) {
    if (!isVisible) return null
    return <SendDocumentDialog {...props} />
}

const PDF_HINT = formatHint(DOCUMENT_PDF_KEY).text

// The stored document's own row of the source its link names: a credit memo's
// `invoiceRow`, a refund's `salesReceiptRow` or `creditMemoRow`, a bill's `orderRow`;
// undefined when the record names another source (or none), or the row is not read.
function storedLinkLabelOf(record: DocumentScreenData['record'], id: string): string | undefined {
    const fields = record?.kindFields
    if (fields?.kind === 'credit_memo' && fields.invoice === id) {
        return fields.invoiceRow ? invoiceLinkLabel(fields.invoiceRow) : undefined
    }
    if (fields?.kind === 'bill' && fields.purchase_order === id) {
        return fields.orderRow ? purchaseOrderLinkLabel(fields.orderRow.number) : undefined
    }
    if (fields?.kind !== 'refund_receipt') return undefined
    if (fields.sales_receipt === id && fields.salesReceiptRow) {
        const { number, status } = fields.salesReceiptRow
        return refundSourceLabel({ key: 'sales_receipt', number, status })
    }
    if (fields.credit_memo === id && fields.creditMemoRow) {
        const { number, status } = fields.creditMemoRow
        return refundSourceLabel({ key: 'credit_memo', number, status })
    }
    return undefined
}

// The link row's label for the source the form names: a payout's memo ("Pays out credit
// memo 1001", from its limits, which exist only while the memo is posted); else read from
// the stored document's source row, or from the source a new form is made from (or a new
// correction keeps); '' when the form names none. While a refund's source row is not read
// yet, its words with the number part empty.
function sourceLinkLabelOf(
    data: DocumentScreenData,
    link: { key: SourceLinkKey | ''; id: string },
    payout: PayoutLimits | null
): string {
    const { key, id } = link
    if (key === '' || id === '') return ''
    if (payout) {
        return refundSourceLabel({
            key: 'credit_memo',
            number: payout.memoNumber,
            status: 'posted',
        })
    }
    const stored = storedLinkLabelOf(data.record, id)
    if (stored !== undefined) return stored
    const source = data.linkSource?.row.id === id ? data.linkSource : undefined
    if (source) return linkSourceLabel(source)
    if (key === 'invoice') return ''
    // The order is not read yet (a correction reads the order of the bill it replaces as
    // its link source, bill-data.ts).
    if (key === 'purchase_order') return purchaseOrderLinkLabel('').trimEnd()
    return refundSourceLabel({ key, number: '', status: '' }).trimEnd()
}

// The plain text the link row draws after the link: a payout's unapplied credit
// (" · $250.00 unapplied", from its limits); '' for every other link and a form with none.
function sourceLinkDetailOf(
    link: { key: SourceLinkKey | ''; id: string },
    payout: PayoutLimits | null
): string {
    if (link.key === '' || link.id === '' || !payout) return ''
    return payoutUnappliedText(payout.unapplied, payout.currency)
}

// The estimate a stored invoice was made from; '' for any other record.
function estimateIdOf(record: DocumentScreenData['record']): string {
    const fields = record?.kindFields
    return fields?.kind === 'invoice' ? fields.estimate : ''
}

// A stored estimate's customer link token; '' for a new form and any other kind. The
// server sets the token in the create write (collections.ts omits it on insert), so the
// optimistic row of a first save has none until the server's row lands.
function publicTokenOf(record: DocumentScreenData['record']): string {
    const fields = record?.kindFields
    return fields?.kind === 'estimate' ? (fields.public_token ?? '') : ''
}

// A posting kind deletes its stored draft (the route's, or the one a refused post
// wrote); a quote deletes a saved record its lifecycle allows (not a closed estimate).
function canDeleteOf(
    kind: SalesDocumentKind,
    isNew: boolean,
    status: DocumentStatus | undefined,
    writtenId: string | null
): boolean {
    if (kind.lifecycle === 'posting') return (!isNew && status === 'draft') || writtenId !== null
    return !isNew && status !== undefined && canDeleteStatus(kind.lifecycle, status)
}

// The form's parts by the kind's lifecycle (an exhaustive switch, so a new lifecycle fails
// tsc until it has its answers): `hasSaveBar` draws DocumentSaveBar (Save, Save & close,
// Save & new) in place of the posting bar; `formStatus` is the badge's status before a
// record is stored (a posting form shows only drafts; a new estimate is Pending, a new
// order Open); `badgeBeforeStored` draws that badge on a form whose record is not stored
// (an order has none until its first Save creates it as Open, purchase order spec §3.3,
// §3.5); `isQuote` adds the estimate's own parts (its decline note, its customer link,
// Convert to invoice, Save and send).
function formLifecycleOf(lifecycle: DocumentLifecycle): {
    hasSaveBar: boolean
    formStatus: DocumentStatus
    badgeBeforeStored: boolean
    isQuote: boolean
} {
    switch (lifecycle) {
        case 'posting':
            return {
                hasSaveBar: false,
                formStatus: 'draft',
                badgeBeforeStored: true,
                isQuote: false,
            }
        case 'quote':
            return {
                hasSaveBar: true,
                formStatus: 'pending',
                badgeBeforeStored: true,
                isQuote: true,
            }
        case 'order':
            return {
                hasSaveBar: true,
                formStatus: 'open',
                badgeBeforeStored: false,
                isQuote: false,
            }
    }
}

// Whether the form leaves to its own read view and All purchases (useFormLeave): an order's.
// Keyed by DocumentLifecycle, so a new lifecycle fails tsc until it has its answer.
const LEAVES_TO_READ_VIEW: Record<DocumentLifecycle, boolean> = {
    posting: false,
    quote: false,
    order: true,
}

// Where the form leaves to. Cancel: a saved purchase order's form goes to its read view
// (spec §3.2), which replaces the `?edit=1` route; every other form, and a new order, goes
// the screen's way back. A delete: an order's form opens All purchases (the read view the
// form replaced is gone with it), pushed as the read view's delete is, so Back reaches
// the deleted order's route; every other form goes the screen's way back.
function useFormLeave(
    kind: SalesDocumentKind,
    record: DocumentScreenData['record'],
    back: () => void
) {
    const bookHref = useBookHref()
    if (!LEAVES_TO_READ_VIEW[kind.lifecycle]) return { cancel: back, afterDelete: back }
    const listHref = bookHref(purchaseTabOf('all').path)
    const afterDelete = () => router.push(listHref)
    if (!record) return { cancel: back, afterDelete }
    const readHref = bookHref(documentHref(kind, record))
    return { cancel: () => router.replace(readHref), afterDelete }
}

// Convert to invoice: a quote, while writes are available, on a Pending or Accepted
// status in the form (a change to Rejected hides it before the save).
function canConvertOf(kind: SalesDocumentKind, canWrite: boolean, status: unknown): boolean {
    if (kind.lifecycle !== 'quote' || !canWrite) return false
    return status === 'pending' || status === 'accepted'
}

// Download PDF of the saved draft, from the More row and ⌘P. A new form has nothing
// printed yet; while a save runs the More menu is disabled, and so is the key.
function useDraftPdf(kind: SalesDocumentKind, draftId: string | undefined, isSaving: boolean) {
    const download = usePdfDownload()
    const canDownload = draftId !== undefined && !isSaving && !download.isPending
    const run = () => {
        if (draftId === undefined) return
        download.mutate({ kind: kind.key, id: draftId, fallbackName: kind.pdfStem('') })
    }
    const item: DocumentMoreItem = {
        id: 'download-pdf',
        label: 'Download PDF',
        keys: PDF_HINT,
        isDisabled: !canDownload,
        onSelect: run,
    }
    return { canDownload, run, item }
}

/**
 * The rows the form's Attachments section lists, with its Retry. The screen reads the
 * route's document and the one a correction replaces. A new form whose draft is written
 * (its attachments step failed, or its post was refused) stays on `new`, where the route
 * names no document, so the section then reads the written draft (and the replaced
 * document) here; Retry recovers that read.
 */
function useFormAttachments(
    data: DocumentScreenData,
    kind: SalesDocumentKind,
    writtenId: string | null,
    replaces: string
) {
    const readsWritten = kind.features.attachments && writtenId !== null
    const written = useDocumentAttachments({
        kind,
        recordId: readsWritten ? writtenId : undefined,
        replaces: readsWritten && replaces !== '' ? replaces : undefined,
    })
    if (!readsWritten) return { attachments: data.attachments, retry: data.retry }
    const retry = () => {
        void recoverLiveQueries({
            ...written.recovery,
            onError: error => log.error(`books.${kind.key}`, error, { operation: 'attachments' }),
        })
    }
    return { attachments: written, retry }
}

interface DocumentFormProps {
    data: DocumentScreenData
    tab: DocumentTab
    // Reads the stored document again and mounts a new form on it (DocumentScreen); it
    // rejects when the read fails.
    onReload: () => Promise<void>
    // The form's attachments session (DocumentScreen); '' for a kind without attachments.
    attachmentSession: string
    // Whether its first field takes the focus at mount (DocumentScreen useOpensForm).
    focusesFirstField: boolean
}

/**
 * A sales document form, new, draft, correction or copy: the header band, the lines
 * table, the footer (DocumentFooter: Message, Memo and the totals), and the sticky bar of
 * the kind's lifecycle (DocumentActionBar, or a quote's DocumentSaveBar); or, on the PDF
 * view tab, the saved document's PDF above the same bar. Keyed on its
 * form key by the screen, so a new route mounts a fresh form; a tab change keeps it.
 */
export function DocumentForm({
    data,
    tab,
    onReload,
    attachmentSession,
    focusesFirstField,
}: DocumentFormProps) {
    const documentKind = useDocumentKind()
    const { doc: kind } = documentKind
    const state = useDocumentForm(documentKind, {
        record: data.record,
        lines: data.lines,
        party: data.party,
        currency: data.currency,
        taxRows: data.taxOptions.rows,
        startValues: data.startValues,
        start: data.start,
        deposit: data.deposit,
        defaultMessage: data.defaultMessage,
        payoutMemo: payoutMemoOf(data.record, data.linkSource),
    })
    const form = state.form as EngineForm
    // A save from the PDF tab that ends with a field error shows the form, where the
    // error is.
    const revealErrors = () => {
        if (tab === 'pdf') openDocumentTab('edit')
    }
    const estimateId = state.estimate || estimateIdOf(data.record)
    const { onBack: back } = useBackToEntries(estimateId)
    const leaves = useFormLeave(kind, data.record, back)
    const leave = leaves.cancel
    // A kind sent by email offers Post and send or Save and send (email-share spec §3.3
    // "Form"); a quote's form draws its own Send dialog, which Save and send of an
    // unchanged stored quote opens at once. A purchase order is sent from its read view
    // only (isSendKind: not a form's send kind).
    const sendKind = isSendKind(kind.key) && kind.features.email ? kind.key : null
    const lifecycleParts = formLifecycleOf(kind.lifecycle)
    const isQuoteKind = lifecycleParts.isQuote
    const sendOwner = useId()
    const save = useDocumentSave(state, {
        tab,
        onFieldErrors: revealErrors,
        leave,
        writer: data.writer,
        onReload,
        attachmentSession,
        sendOwner: isQuoteKind ? sendOwner : undefined,
    })
    const serverState = useServerActionState()
    const formAttachments = useFormAttachments(data, kind, save.writtenId, state.replaces)
    // Pending files and pending removals are an edit: leaving asks first.
    const hasAttachmentChanges = useAttachmentsStore(s =>
        hasSessionChanges(s.sessions[attachmentSession])
    )
    const formParty = useFormParty(form, documentKind)
    const expiredOn = expiredOnOf(data.record, todayIso())
    const estimateNumber = estimateNumberOf(data.record, data.estimateSource)
    // Per mounted form: the band's address inputs belong to this form only, so a form
    // opened later starts with them folded.
    const instanceId = useId()
    const bandKey = `${data.formKey}#${instanceId}`
    const partyFills = documentKind.partyFills
    const heldLink = state.sourceLink
    const sourceLinkText = sourceLinkLabelOf(data, heldLink, state.payout)
    const sourceLinkDetail = sourceLinkDetailOf(heldLink, state.payout)
    const sourceLink = useMemo(
        () => ({ ...heldLink, label: sourceLinkText, detail: sourceLinkDetail }),
        [heldLink, sourceLinkText, sourceLinkDetail]
    )
    const hints = useMemo(
        () => drawnHintsOf(state.definition, state.host),
        [state.definition, state.host]
    )
    const replacesPosted = data.isCorrection
    // A stored purchase order's lines and Vendor that its bills fix (spec §3.8).
    const linkedOrderId = kind.key === 'purchase_order' ? (data.record?.id ?? '') : ''
    const orderLinks = useOrderFormLinks(linkedOrderId, data.lines, data.currency)
    const scope = useMemo<DocumentFormScope>(
        () => ({
            kind,
            partyFills,
            bandKey,
            currency: data.currency,
            party: formParty.party,
            isPartyLoading: formParty.isLoading,
            partyLoadFailed: formParty.isError,
            retryParty: formParty.retry,
            taxRows: data.taxOptions.rows,
            expiredOn,
            estimateNumber,
            estimateId,
            sourceLink,
            hints,
            focusesFirstField,
            replacesPosted,
            orderLinks,
        }),
        [
            kind,
            partyFills,
            bandKey,
            data.currency,
            data.taxOptions.rows,
            formParty.party,
            formParty.isLoading,
            formParty.isError,
            formParty.retry,
            expiredOn,
            estimateNumber,
            estimateId,
            sourceLink,
            hints,
            focusesFirstField,
            replacesPosted,
            orderLinks,
        ]
    )
    const totals = useDocumentTotals(form, scope)
    const linesLayout = useLinesAreCards()
    const linesView = useMemo<DocumentLinesView>(
        () => ({ amounts: totals.amounts, isCards: linesLayout.isCards }),
        [totals.amounts, linesLayout.isCards]
    )
    const [isDiscardOpen, setDiscardOpen] = useState(false)
    // The stored draft: the route's own, or the one a new form wrote before its post was
    // refused.
    const draftId = state.recordId ?? save.writtenId ?? undefined
    const deletion = useDocumentDelete(kind, draftId, leaves.afterDelete)
    useScreenHoldRelease(draftId)
    const canDelete = canDeleteOf(kind, state.isNew, data.record?.status, save.writtenId)
    const convertStatus = useWatch({ control: form.control, name: 'status' })
    const canConvert = canConvertOf(kind, data.canWrite, convertStatus)
    const isPhone = useBreakpoint() === 'mobile'
    const onPostAndNew = () => {
        void save.post(true)
    }
    const onSave = () => {
        void save.save()
    }
    const onSaveAndNew = () => {
        void save.saveAndNew()
    }
    const onConvert = () => {
        void save.convert()
    }
    const onPostAndSend = () => {
        void save.postAndSend()
    }
    const onSaveAndSend = () => {
        void save.saveAndSend()
    }
    // Undefined on a kind that is not sent by email: its bar has no send action.
    const postAndSend = sendKind !== null && !isQuoteKind ? onPostAndSend : undefined
    const saveAndSend = sendKind !== null && isQuoteKind ? onSaveAndSend : undefined
    const isBusy = save.isSaving || deletion.isPending
    const isEdited = save.isDirty || hasAttachmentChanges
    // Discard drops the pending files and restores the rows marked for removal: the
    // session is emptied, not dropped, as another mounted screen of the same document
    // may hold it.
    const clearAttachments = () => {
        if (attachmentSession !== '') useAttachmentsStore.getState().clear(attachmentSession)
    }
    const leaveGuard = useFormLeaveGuard({
        isDirty: isEdited,
        isWriting: isBusy || deletion.isSuccess,
        cancel: () => (isEdited ? setDiscardOpen(true) : leave()),
        leave,
        question: {
            isOpen: isDiscardOpen,
            discard: () => {
                setDiscardOpen(false)
                clearAttachments()
                leave()
            },
            keepEditing: () => setDiscardOpen(false),
        },
        onDiscard: clearAttachments,
    })
    const customerLink = useCopyEstimateLink(publicTokenOf(data.record))
    const pdf = useDraftPdf(kind, draftId, isBusy)
    const pdfVersion = documentKind.data.useVersion(draftId)
    const shortcuts = useDocumentShortcuts({
        kind,
        isSaving: isBusy,
        canDelete,
        deleteRecord: deletion.open,
        isPhone,
        postAndNew: onPostAndNew,
        send: postAndSend ?? saveAndSend,
        save: onSave,
        saveAndNew: onSaveAndNew,
        canConvert,
        convert: onConvert,
        canCopyLink: customerLink.isOffered,
        copyLink: customerLink.copy,
        canDownloadPdf: pdf.canDownload,
        downloadPdf: pdf.run,
    })
    // A kind with a row inside the band (FormBandRow) cuts it before the date too, or
    // before the field the kind names (a bill's Terms).
    const bandRowBefore = documentKind.FormBandRow
        ? (documentKind.formBandRowBefore ?? FORM_BAND_ROW_BEFORE)
        : null
    const bandSplitAt = kind.bandSplitAt
    const parts = useMemo(() => {
        if (!state.definition) return null
        const cuts = { row: bandRowBefore, ruled: bandSplitAt }
        return splitDefinition(state.definition, cuts, kind.lineTables)
    }, [state.definition, bandRowBefore, bandSplitAt, kind.lineTables])

    if (!state.isReady || !parts) return <DocumentLoading />

    const cancel = leaveGuard.cancel
    const onSaveDraft = () => {
        void save.saveDraft()
    }
    const onPost = () => {
        void save.post(false)
    }
    const onSaveAndClose = () => {
        void save.saveAndClose()
    }
    const isQuote = lifecycleParts.isQuote
    const hasSaveBar = lifecycleParts.hasSaveBar
    // The PDF tab's save of a new form: the bar's Save draft, or a quote's or an order's Save.
    const onPdfSave = hasSaveBar ? onSave : onSaveDraft
    // Download PDF only on a kind with a PDF.
    const moreItems = kind.features.pdf ? [pdf.item] : []
    const footer = footerOf(parts.footer, kind.features)
    const pdfDocumentId = draftId ?? null
    // A quote and an order are titled by the stored number, so each reads as stored only
    // once its row is here (a written id alone has no number yet); a posting draft is
    // stored once written.
    const isStored = hasSaveBar ? data.record !== undefined : draftId !== undefined
    const title = documentFormTitle(kind, data.replacesNumber, isStored, data.record?.number ?? '')
    // A posting form shows only drafts: a post's optimistic status shows here only once
    // the read view replaces the form. A quote's and an order's badges follow the saved row
    // (a new estimate is Pending; a new order has no badge until stored), never the unsaved
    // Status.
    const status = hasSaveBar ? (data.record?.status ?? lifecycleParts.formStatus) : 'draft'
    // The kind's own badge of the saved row (an order's "Partly received").
    const recordBadge = data.record ? documentKind.recordBadge?.(data.record) : undefined
    const isBadgeHidden = !isStored && !lifecycleParts.badgeBeforeStored
    const isExpired = expiredOn !== null
    const isEditTab = tab === 'edit'
    const isPdfTab = tab === 'pdf'
    const isFooterStacked = isPhone || linesLayout.isCards
    // A queued Save and send opens its dialog once no save runs.
    const isSendable = !save.isSaving
    const convertAction = isQuote ? { isOffered: canConvert, onPress: onConvert } : null
    const removeAction = hasSaveBar ? { isOffered: canDelete, onPress: deletion.open } : null
    // Only a stored quote has a customer link: a new form never shows the action.
    const copyLinkAction =
        isQuote && data.record !== undefined
            ? { isOffered: customerLink.isOffered, onPress: customerLink.copy }
            : null
    // The decline note follows the saved row, never the unsaved Status.
    const declineNote =
        isQuote && data.record !== undefined
            ? { estimateId: data.record.id, status: quoteStatusOf(data.record.status) }
            : null
    const sentLine =
        isQuote && sendKind !== null && data.record !== undefined
            ? { kind: sendKind, documentId: data.record.id, testID: `${kind.testId}-sent-line` }
            : null
    const hasSendDialog = isQuote && sendKind !== null
    // A queued Save and send's dialog gives the focus back to the bar's Save and send, or to
    // the band's first field where it is a More row (phone).
    const sendReturnIds = [`${kind.testId}-save-send`, `${kind.testId}-band-form`]
    const returnSendFocus = () => focusScreenControl(save.surfaceRef.current, sendReturnIds)
    const deleteTexts = deleteDialogTexts(kind, data.record?.number ?? '')
    const ids = {
        form: `${kind.testId}-form`,
        errorSummary: `${kind.testId}-error-summary`,
        conflict: `${kind.testId}-conflict`,
        lines: `${kind.testId}-lines`,
    }
    const summaryLineCountKey = LINE_COUNT_IN_SUMMARY[kind.lifecycle]
        ? state.lineCountError?.errorKey
        : undefined
    const conflictText = documentConflictText(kind.noun, kind.lifecycle)
    const conflictAction = `Load the current ${kind.noun.toLowerCase()}`
    // The form's files are pending until a save (spec §3.2). The form is only a writer's,
    // on a document that is not void. While a save or a delete runs, add, Retry and Remove
    // wait: the save's attachments step takes the files the session held when it started,
    // so a file added meanwhile would only stop the save, and a Retry would race the step.
    const isAttachmentsDisabled = serverState.isDisabled || isBusy
    const attachmentsSection = kind.features.attachments ? (
        <AttachmentsSection
            kind={kind}
            attachments={formAttachments.attachments}
            recordId={draftId}
            isVoid={false}
            replacedByNumber=""
            canWrite={data.canWrite}
            isDisabled={isAttachmentsDisabled}
            mode="form"
            formSession={attachmentSession}
            replacesNumber={data.replacesNumber}
            scopeOwner={shortcuts.scopeOwner}
            onRetry={formAttachments.retry}
        />
    ) : null

    return (
        <DocumentFormContext.Provider value={scope}>
            <ScopeProvider owner={shortcuts.scopeOwner}>
                <EntryLeaveContext.Provider value={cancel}>
                    <FormProvider {...form}>
                        <View
                            ref={save.surfaceRef}
                            testID={ids.form}
                            className="flex-1 bg-background"
                        >
                            <ScrollView
                                className="flex-1"
                                contentContainerClassName="gap-4 px-4 pt-2 pb-6"
                                keyboardShouldPersistTaps="handled"
                            >
                                <EntryBackLink />
                                <DocumentHeader
                                    title={title}
                                    status={status}
                                    figure={totals.figure}
                                    isExpired={isExpired}
                                    badge={recordBadge}
                                    isBadgeHidden={isBadgeHidden}
                                />
                                <ReplaceNote kind={kind} number={data.replacesNumber} />
                                <DocumentTabs
                                    selected={tab}
                                    firstLabel="Edit"
                                    scopeOwner={shortcuts.scopeOwner}
                                />
                                <ErrorSummary
                                    form={form}
                                    testID={ids.errorSummary}
                                    lineCountKey={summaryLineCountKey}
                                />
                                <ConflictNotice
                                    isVisible={save.isConflict}
                                    text={conflictText}
                                    actionLabel={conflictAction}
                                    testID={ids.conflict}
                                    onReload={save.reload}
                                />
                                <TabPanel isVisible={isEditTab}>
                                    <DocumentBand
                                        state={state}
                                        first={parts.band}
                                        dates={parts.bandDates}
                                        second={parts.bandSecond}
                                        isSecondRuled={parts.isSecondRuled}
                                        FormRow={documentKind.FormBandRow}
                                        sentLine={sentLine}
                                        declineNote={declineNote}
                                    />
                                    <View testID={ids.lines} onLayout={linesLayout.onLayout}>
                                        <DocumentLinesContext.Provider value={linesView}>
                                            <DocumentLines state={state} tables={parts.tables} />
                                        </DocumentLinesContext.Provider>
                                    </View>
                                    <DocumentFooter
                                        state={state}
                                        definition={footer}
                                        totals={totals.view}
                                        isStacked={isFooterStacked}
                                        attachments={attachmentsSection}
                                    />
                                </TabPanel>
                                <TabPanel isVisible={isPdfTab}>
                                    <DocumentPdfView
                                        documentId={pdfDocumentId}
                                        version={pdfVersion}
                                        isDirty={save.isDirty}
                                        isSaving={save.isSaving}
                                        onSave={onPdfSave}
                                    />
                                </TabPanel>
                            </ScrollView>
                            <PostingActionBar
                                isVisible={!hasSaveBar}
                                isSaving={save.isSaving}
                                canDeleteDraft={canDelete}
                                isPhone={isPhone}
                                onCancel={cancel}
                                onSaveDraft={onSaveDraft}
                                onPost={onPost}
                                onPostAndNew={onPostAndNew}
                                onPostAndSend={postAndSend}
                                onDeleteDraft={deletion.open}
                                moreItems={moreItems}
                                scopeOwner={shortcuts.scopeOwner}
                            />
                            <QuoteSaveBar
                                isVisible={hasSaveBar}
                                isSaving={save.isSaving}
                                isPhone={isPhone}
                                onCancel={cancel}
                                onSave={onSave}
                                onSaveAndClose={onSaveAndClose}
                                onSaveAndNew={onSaveAndNew}
                                onSaveAndSend={saveAndSend}
                                convert={convertAction}
                                copyLink={copyLinkAction}
                                remove={removeAction}
                                moreItems={moreItems}
                                scopeOwner={shortcuts.scopeOwner}
                            />
                            <FormSendDialog
                                isVisible={hasSendDialog}
                                owner={sendOwner}
                                recordId={state.recordId}
                                isSendable={isSendable}
                                returnFocus={returnSendFocus}
                            />
                            <DiscardDialog title="Discard changes?" {...leaveGuard.dialog} />
                            <DeleteDraftDialog
                                isVisible={deletion.isOpen}
                                onConfirm={deletion.confirm}
                                onCancel={deletion.cancel}
                                isPending={deletion.isPending}
                                errorMessage={deletion.errorMessage}
                                {...deleteTexts}
                            />
                        </View>
                    </FormProvider>
                </EntryLeaveContext.Provider>
            </ScopeProvider>
        </DocumentFormContext.Provider>
    )
}
