import type { BooksAccounts, BooksSettings } from '../types'
import type { DepositAccountRow } from './deposit-accounts'
import { formatMoney } from './money'
import { PURCHASE_LINES_LABELS } from './purchase-lines'
import { formatDay } from './register-range'
import { setAccountLabel } from './sales-settings'
import { FISCAL_MONTHS } from './setup-schema'

export type SectionId =
    | 'company'
    | 'accounting'
    | 'sales'
    | 'purchases'
    | 'numbering'
    | 'form-1099'
    | 'access'
    | 'books'

export type SettingsSection = { id: SectionId; label: string; adminOnly: boolean }

export const SETTINGS_SECTIONS: SettingsSection[] = [
    { id: 'company', label: 'Company', adminOnly: false },
    { id: 'accounting', label: 'Accounting', adminOnly: false },
    { id: 'sales', label: 'Sales', adminOnly: false },
    { id: 'purchases', label: 'Purchases', adminOnly: false },
    { id: 'numbering', label: 'Numbering', adminOnly: false },
    { id: 'form-1099', label: '1099s', adminOnly: false },
    { id: 'access', label: 'Access', adminOnly: true },
    // Admin-only, but see visibleSections: it manages every book, not this one.
    { id: 'books', label: 'Books', adminOnly: true },
]

// An archived book caps every level at read-only, so two admin sections do not follow the
// capped level. The Books section is listed for a Books admin, because unarchiving is done
// from it (P15); it gates itself on the user's rows in every book. Access is listed for an
// admin of this book (books_access.is_admin, which the archive keeps), because the server
// lets them manage the book's members there (migration 2100000061, P16).
// The one gate of the section list, the panel and the section bodies.
export function canOpenSection(
    id: SectionId,
    gates: { isAdmin: boolean; isBooksAdmin?: boolean; isBookAdmin?: boolean }
): boolean {
    const adminOnly = SETTINGS_SECTIONS.find(s => s.id === id)?.adminOnly ?? false
    if (gates.isAdmin || !adminOnly) return true
    if (id === 'books') return gates.isBooksAdmin === true
    if (id === 'access') return gates.isBookAdmin === true
    return false
}

export function visibleSections(
    isAdmin: boolean,
    isBooksAdmin = false,
    isBookAdmin = false
): SettingsSection[] {
    return SETTINGS_SECTIONS.filter(s =>
        canOpenSection(s.id, { isAdmin, isBooksAdmin, isBookAdmin })
    )
}

export type SectionPanelState = 'loading' | 'error' | 'no-access' | 'admin-only' | 'body'

interface SectionPanelReads {
    isAccessReady: boolean
    isAccessError: boolean
    canRead: boolean
    isAdmin: boolean
    // books_access.is_admin, not capped in an archived book.
    isBookAdmin: boolean
    isSettingsReady: boolean
    isSettingsError: boolean
    hasSettings: boolean
}

/**
 * What one settings section shows when it stands alone. The access answers come first: a
 * person with no Books level cannot read the settings row, so that read tells nothing.
 */
export function sectionPanelState(section: SectionId, reads: SectionPanelReads): SectionPanelState {
    if (reads.isAccessError) return 'error'
    if (!reads.isAccessReady) return 'loading'
    if (!reads.canRead) return 'no-access'
    // The Books section does not come here (SectionPanel draws it apart), so it counts as no Books admin.
    if (!canOpenSection(section, { isAdmin: reads.isAdmin, isBookAdmin: reads.isBookAdmin })) {
        return 'admin-only'
    }
    if (reads.isSettingsError) return 'error'
    if (!reads.isSettingsReady) return 'loading'
    // A ready read with no settings row has nothing to show.
    return reads.hasSettings ? 'body' : 'error'
}

/**
 * A section body that was drawn stays while a later read loads or fails: it can hold a
 * form with text the user has not saved, and a frame in its place would drop that text.
 * Lost access still removes it.
 */
export function keepsSectionBody(state: SectionPanelState, wasDrawn: boolean): boolean {
    if (state === 'body') return true
    return wasDrawn && (state === 'loading' || state === 'error')
}

function accountingSummary(settings: BooksSettings | undefined): string {
    const month = FISCAL_MONTHS[(settings?.fiscal_year_start_month ?? 1) - 1] ?? FISCAL_MONTHS[0]
    const base = `Fiscal year starts in ${month}`
    const closeDate = settings?.close_date
    return closeDate ? `${base}; books closed through ${formatDay(closeDate)}` : base
}

function mappedText(count: number): string {
    if (count === 0) return 'No accounts mapped'
    return count === 1 ? '1 account mapped' : `${count} accounts mapped`
}

// The Settings section-list line. Without the accounts (still loading or failed), the
// threshold stands alone rather than claiming a count.
export function form1099Summary(
    settings: Pick<BooksSettings, 'threshold_1099' | 'currency'> | undefined,
    accounts: readonly Pick<BooksAccounts, 'form_1099_box'>[] | undefined
): string {
    if (!settings) return '1099 threshold and accounts'
    const threshold = `Threshold ${formatMoney(settings.threshold_1099, settings.currency)}`
    if (!accounts) return threshold
    const mapped = accounts.filter(account => account.form_1099_box !== '').length
    return `${threshold} · ${mappedText(mapped)}`
}

// The Sales line. Without the deposit accounts (still loading or failed), a set account
// is "an account": the summary never claims a name it has not read.
export function salesSummary(
    settings: Pick<BooksSettings, 'sales_deposit_account' | 'default_customer_message'> | undefined,
    accounts: readonly DepositAccountRow[] | undefined
): string {
    if (!settings) return 'Sales deposits and default message'
    const setId = settings.sales_deposit_account
    const deposit =
        setId === ''
            ? 'Sales deposited to: Ask'
            : `Sales deposited to ${setAccountLabel(setId, accounts ?? [], 'an account')}`
    return settings.default_customer_message === '' ? deposit : `${deposit} · Default message set`
}

// The Purchases line. Without the settings (still loading or failed), it names the
// setting and claims no value.
export function purchasesSummary(
    settings: Pick<BooksSettings, 'purchase_lines'> | undefined
): string {
    if (!settings) return 'Purchase lines'
    return `Purchase lines: ${PURCHASE_LINES_LABELS[settings.purchase_lines]}`
}

export function sectionSummary(
    id: SectionId,
    data: {
        settings: BooksSettings | undefined
        sequenceCount: number
        accounts1099?: readonly Pick<BooksAccounts, 'form_1099_box'>[]
        depositAccounts?: readonly DepositAccountRow[]
    }
): string {
    if (id === 'company') return data.settings?.business_name || 'Name your business'
    if (id === 'accounting') return accountingSummary(data.settings)
    if (id === 'sales') return salesSummary(data.settings, data.depositAccounts)
    if (id === 'purchases') return purchasesSummary(data.settings)
    if (id === 'numbering') {
        return data.sequenceCount === 1 ? '1 document type' : `${data.sequenceCount} document types`
    }
    if (id === 'form-1099') return form1099Summary(data.settings, data.accounts1099)
    if (id === 'books') return 'Your books'
    return 'Who can open Books'
}
