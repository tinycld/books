import { describe, expect, it } from 'vitest'
import { COMPANY_SETTINGS, EMPTY_SETTINGS } from '../tinycld/books/lib/books-settings-fixture'
import {
    DEPOSIT_ACCOUNT_IDS,
    DEPOSIT_ACCOUNTS,
} from '../tinycld/books/lib/sales-receipt-form-fixture'
import {
    canOpenSection,
    form1099Summary,
    purchasesSummary,
    SETTINGS_SECTIONS,
    salesSummary,
    sectionSummary,
    visibleSections,
} from '../tinycld/books/lib/settings-sections'
import { ACCOUNTS_1099, NO_EXPENSE_ACCOUNTS_1099 } from '../tinycld/books/lib/vendor-1099-fixture'

// The gate of the section list, the panel and the Access body (AccessSection).
describe('canOpenSection', () => {
    it('opens Access to an admin of an archived book, whose capped level is not admin (P16)', () => {
        expect(canOpenSection('access', { isAdmin: false, isBookAdmin: true })).toBe(true)
        expect(canOpenSection('access', { isAdmin: true, isBookAdmin: true })).toBe(true)
        expect(canOpenSection('access', { isAdmin: false, isBookAdmin: false })).toBe(false)
    })

    it('opens Books only to a Books admin or an admin, and no other admin gate opens it', () => {
        expect(canOpenSection('books', { isAdmin: false, isBooksAdmin: true })).toBe(true)
        expect(canOpenSection('books', { isAdmin: false, isBookAdmin: true })).toBe(false)
        expect(canOpenSection('access', { isAdmin: false, isBooksAdmin: true })).toBe(false)
    })

    it('opens every section that is not admin-only to anyone', () => {
        expect(canOpenSection('company', { isAdmin: false })).toBe(true)
    })
})

describe('visibleSections', () => {
    it('hides admin-only sections from a non-admin', () => {
        expect(visibleSections(false).some(s => s.adminOnly)).toBe(false)
        expect(visibleSections(false).map(s => s.id)).toContain('company')
    })

    // P15: an archived book caps a Books admin at read-only there; Books is where they unarchive.
    it('shows the Books section, and no other admin section, to a Books admin who is not admin of this book', () => {
        const ids = visibleSections(false, true).map(s => s.id)
        expect(ids).toContain('books')
        expect(ids).not.toContain('access')
        expect(visibleSections(false).map(s => s.id)).not.toContain('books')
    })

    // P16: an archived book caps the level but keeps is_admin, and its admin still manages its members.
    it('shows Access, and no other admin section, to an admin of this book whose level is capped', () => {
        const ids = visibleSections(false, false, true).map(s => s.id)
        expect(ids).toContain('access')
        expect(ids).not.toContain('books')
        expect(visibleSections(false, true, true).map(s => s.id)).toEqual(
            expect.arrayContaining(['access', 'books'])
        )
    })

    it('shows every section to an admin in order', () => {
        expect(visibleSections(true)).toEqual(SETTINGS_SECTIONS)
    })

    // Spec §3.11: the Sales section is shown to every Books user.
    it('shows the Sales section to a non-admin', () => {
        expect(visibleSections(false).map(s => s.id)).toContain('sales')
    })

    // Bill form spec §3.11: Purchases follows Sales and every Books user sees it.
    it('shows Purchases to a non-admin after Sales, and 1099s after Numbering', () => {
        expect(visibleSections(false).map(s => s.label)).toEqual([
            'Company',
            'Accounting',
            'Sales',
            'Purchases',
            'Numbering',
            '1099s',
        ])
        expect(visibleSections(false).map(s => s.id)).toEqual([
            'company',
            'accounting',
            'sales',
            'purchases',
            'numbering',
            'form-1099',
        ])
    })
})

describe('SETTINGS_SECTIONS', () => {
    it('puts Sales and Purchases between Accounting and Numbering, 1099s between Numbering and Access, and Books last', () => {
        expect(SETTINGS_SECTIONS.map(s => s.id)).toEqual([
            'company',
            'accounting',
            'sales',
            'purchases',
            'numbering',
            'form-1099',
            'access',
            'books',
        ])
    })

    it('summarises the Books section as your books', () => {
        expect(sectionSummary('books', { settings: undefined, sequenceCount: 0 })).toBe(
            'Your books'
        )
    })

    it('labels the Purchases entry Purchases and does not limit it to admins', () => {
        expect(SETTINGS_SECTIONS.find(s => s.id === 'purchases')).toEqual({
            id: 'purchases',
            label: 'Purchases',
            adminOnly: false,
        })
    })

    it('labels the 1099s entry 1099s and does not limit it to admins', () => {
        expect(SETTINGS_SECTIONS.find(s => s.id === 'form-1099')).toEqual({
            id: 'form-1099',
            label: '1099s',
            adminOnly: false,
        })
    })
})

describe('sectionSummary', () => {
    const data = (settings: typeof COMPANY_SETTINGS | undefined) => ({
        settings,
        sequenceCount: 1,
    })

    it('reads the fiscal year start month', () => {
        const jan = { ...EMPTY_SETTINGS, fiscal_year_start_month: 1 }
        const jul = { ...EMPTY_SETTINGS, fiscal_year_start_month: 7 }
        expect(sectionSummary('accounting', data(jan))).toBe('Fiscal year starts in January')
        expect(sectionSummary('accounting', data(jul))).toBe('Fiscal year starts in July')
    })

    it('appends the close date clause when set', () => {
        expect(sectionSummary('accounting', data(COMPANY_SETTINGS))).toBe(
            'Fiscal year starts in January; books closed through Sep 30, 2026'
        )
    })

    it('summarises the company by name or a prompt', () => {
        expect(sectionSummary('company', data(COMPANY_SETTINGS))).toBe('Hartwell Supply Co.')
        expect(sectionSummary('company', data({ ...COMPANY_SETTINGS, business_name: '' }))).toBe(
            'Name your business'
        )
    })

    it('summarises 1099s by the threshold and the mapped accounts', () => {
        const summary = sectionSummary('form-1099', {
            settings: COMPANY_SETTINGS,
            sequenceCount: 1,
            accounts1099: [{ form_1099_box: 'nec_1' }, { form_1099_box: '' }],
        })
        expect(summary.endsWith('· 1 account mapped')).toBe(true)
        expect(summary).toBe('Threshold $2,000.00 · 1 account mapped')
    })
})

describe('salesSummary', () => {
    const ask = { sales_deposit_account: '', default_customer_message: '' }
    const set1200 = {
        sales_deposit_account: DEPOSIT_ACCOUNT_IDS.undeposited,
        default_customer_message: '',
    }

    it('says Ask with "Ask" and no default message', () => {
        expect(salesSummary(ask, DEPOSIT_ACCOUNTS)).toBe('Sales deposited to: Ask')
    })

    it('names the set account by number and name', () => {
        expect(salesSummary(set1200, DEPOSIT_ACCOUNTS)).toBe(
            'Sales deposited to 1200 Undeposited funds'
        )
    })

    it('adds " · Default message set" when the default message is not empty', () => {
        expect(salesSummary({ ...ask, default_customer_message: 'Thanks' }, DEPOSIT_ACCOUNTS)).toBe(
            'Sales deposited to: Ask · Default message set'
        )
        expect(
            salesSummary({ ...set1200, default_customer_message: 'Thanks' }, DEPOSIT_ACCOUNTS)
        ).toBe('Sales deposited to 1200 Undeposited funds · Default message set')
    })

    // Plan decision: the summary never claims a name it has not read.
    it('says "an account" while the accounts are not loaded and an account is set', () => {
        expect(salesSummary(set1200, undefined)).toBe('Sales deposited to an account')
    })

    it('is what sectionSummary shows for the sales section', () => {
        expect(
            sectionSummary('sales', {
                settings: { ...COMPANY_SETTINGS, ...set1200 },
                sequenceCount: 1,
                depositAccounts: DEPOSIT_ACCOUNTS,
            })
        ).toBe('Sales deposited to 1200 Undeposited funds')
    })
})

// Expense form spec §3.10: the one setting covers bills and expenses, so the Purchases
// section-list line names the Purchase lines setting.
describe('purchasesSummary', () => {
    it('names each Purchase lines setting by its label', () => {
        expect(purchasesSummary({ purchase_lines: 'both' })).toBe(
            'Purchase lines: Accounts and products'
        )
        expect(purchasesSummary({ purchase_lines: 'accounts' })).toBe(
            'Purchase lines: Accounts only'
        )
        expect(purchasesSummary({ purchase_lines: 'products' })).toBe(
            'Purchase lines: Products only'
        )
    })

    it('says Purchase lines while the settings load or after they fail', () => {
        expect(purchasesSummary(undefined)).toBe('Purchase lines')
    })

    it('is what sectionSummary shows for the purchases section', () => {
        expect(
            sectionSummary('purchases', {
                settings: { ...COMPANY_SETTINGS, purchase_lines: 'accounts' },
                sequenceCount: 1,
            })
        ).toBe('Purchase lines: Accounts only')
        expect(sectionSummary('purchases', { settings: undefined, sequenceCount: 1 })).toBe(
            'Purchase lines'
        )
    })
})

describe('form1099Summary', () => {
    const usd = { threshold_1099: 200000, currency: 'USD' }

    it('reads the threshold and counts the mapped accounts', () => {
        expect(form1099Summary(usd, ACCOUNTS_1099)).toBe('Threshold $2,000.00 · 3 accounts mapped')
    })

    it('says 1 account mapped for one mapped row', () => {
        const oneMapped = ACCOUNTS_1099.filter(
            account => account.form_1099_box === '' || account.number === '6100'
        )
        expect(oneMapped.filter(account => account.form_1099_box !== '')).toHaveLength(1)
        expect(form1099Summary(usd, oneMapped)).toBe('Threshold $2,000.00 · 1 account mapped')
    })

    it('says No accounts mapped when no row has a box', () => {
        expect(form1099Summary(usd, NO_EXPENSE_ACCOUNTS_1099)).toBe(
            'Threshold $2,000.00 · No accounts mapped'
        )
        expect(form1099Summary(usd, [])).toBe('Threshold $2,000.00 · No accounts mapped')
    })

    it('shows the threshold alone while the accounts are not known', () => {
        expect(form1099Summary(usd, undefined)).toBe('Threshold $2,000.00')
    })

    it('names the section without settings', () => {
        expect(form1099Summary(undefined, ACCOUNTS_1099)).toBe('1099 threshold and accounts')
    })

    it('prints the threshold in the book currency', () => {
        expect(form1099Summary({ threshold_1099: 200000, currency: 'EUR' }, [])).toBe(
            'Threshold €2,000.00 · No accounts mapped'
        )
    })
})
