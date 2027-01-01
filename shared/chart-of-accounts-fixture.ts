// Synthetic chart of accounts for tests.
// Amounts are integer minor units (cents).

const FIXTURE_BOOK_ID = '01JZZZZZZZZZZZZZZZZZZZZZZZ'

export interface BooksAccounts {
    id: string
    book: string
    parent: string
    name: string
    full_name: string
    number: string
    type: string
    detail_type: string
    description: string
    inactive: boolean
    form_1099_box: string
    currency: string
    created: string
    updated: string
}

export interface BooksAccountBalances {
    id: string
    book: string
    account: string
    period: string
    month_start: string
    debit_total: number
    credit_total: number
    currency: string
    created: string
    updated: string
}

type AccountSeed = Pick<BooksAccounts, 'id' | 'name' | 'type' | 'detail_type'> &
    Partial<Pick<BooksAccounts, 'number' | 'description' | 'inactive' | 'parent'>>

function account(seed: AccountSeed): Omit<BooksAccounts, 'full_name'> {
    return {
        book: FIXTURE_BOOK_ID,
        number: '',
        description: '',
        inactive: false,
        form_1099_box: '',
        parent: '',
        currency: 'USD',
        created: '2026-01-01 00:00:00.000Z',
        updated: '2026-01-01 00:00:00.000Z',
        ...seed,
    }
}

// Gives each row the parent path the server keeps in `full_name`. Rows list a
// parent before its children.
export function withFullNames(rows: Omit<BooksAccounts, 'full_name'>[]): BooksAccounts[] {
    const fullNames = new Map<string, string>()
    return rows.map(row => {
        const parentPath = row.parent ? fullNames.get(row.parent) : undefined
        if (row.parent && parentPath === undefined)
            throw new Error(`fixture: ${row.name} is listed before its parent`)
        const full_name = parentPath === undefined ? row.name : `${parentPath}:${row.name}`
        fullNames.set(row.id, full_name)
        return { ...row, full_name }
    })
}

export const ACCOUNTS = withFullNames([
    // Assets
    account({
        id: 'acct_bank_0001',
        number: '1000',
        name: 'Cash and bank',
        type: 'bank',
        detail_type: 'cash_on_hand',
    }),
    account({
        id: 'acct_bank_0002',
        number: '1010',
        name: 'Operating checking',
        type: 'bank',
        detail_type: 'checking',
        parent: 'acct_bank_0001',
        description: 'Main account for payroll, vendors and customer receipts.',
    }),
    account({
        id: 'acct_bank_0003',
        number: '1020',
        name: 'Reserve savings',
        type: 'bank',
        detail_type: 'savings',
        parent: 'acct_bank_0001',
    }),
    account({
        id: 'acct_bank_0004',
        number: '1030',
        name: 'Payroll clearing (overdrawn between pay runs)',
        type: 'bank',
        detail_type: 'checking',
        parent: 'acct_bank_0001',
    }),
    account({
        id: 'acct_ar_00001',
        number: '1100',
        name: 'Accounts receivable',
        type: 'accounts_receivable',
        detail_type: 'accounts_receivable',
    }),
    account({
        id: 'acct_oca_0001',
        number: '1200',
        name: 'Undeposited funds',
        type: 'other_current_asset',
        detail_type: 'undeposited_funds',
    }),
    account({
        id: 'acct_oca_0002',
        name: 'Prepaid insurance, professional liability and cyber coverage (annual policy)',
        type: 'other_current_asset',
        detail_type: 'prepaid_expenses',
    }),
    account({
        id: 'acct_fa_00001',
        number: '1500',
        name: 'Fixed assets',
        type: 'fixed_asset',
        detail_type: 'other_fixed_asset',
    }),
    account({
        id: 'acct_fa_00002',
        number: '1510',
        name: 'Equipment',
        type: 'fixed_asset',
        detail_type: 'machinery_equipment',
        parent: 'acct_fa_00001',
    }),
    account({
        id: 'acct_fa_00003',
        number: '1511',
        name: 'Computers',
        type: 'fixed_asset',
        detail_type: 'machinery_equipment',
        parent: 'acct_fa_00002',
    }),
    account({
        id: 'acct_fa_00004',
        number: '1511.1',
        name: 'Laptops',
        type: 'fixed_asset',
        detail_type: 'machinery_equipment',
        parent: 'acct_fa_00003',
    }),
    account({
        id: 'acct_fa_00005',
        number: '1511.1A',
        name: 'Engineering laptops (leased to staff)',
        type: 'fixed_asset',
        detail_type: 'machinery_equipment',
        parent: 'acct_fa_00004',
    }),
    account({
        id: 'acct_fa_00006',
        number: '1590',
        name: 'Accumulated depreciation',
        type: 'fixed_asset',
        detail_type: 'accumulated_depreciation',
        parent: 'acct_fa_00001',
    }),
    account({
        id: 'acct_fa_00007',
        number: '1520',
        name: 'Old warehouse racking',
        type: 'fixed_asset',
        detail_type: 'furniture_fixtures',
        parent: 'acct_fa_00001',
        inactive: true,
    }),
    account({
        id: 'acct_oa_00001',
        number: '1700',
        name: 'Security deposits',
        type: 'other_asset',
        detail_type: 'security_deposits',
    }),
    // Liabilities
    account({
        id: 'acct_ap_00001',
        number: '2000',
        name: 'Accounts payable',
        type: 'accounts_payable',
        detail_type: 'accounts_payable',
    }),
    account({
        id: 'acct_cc_00001',
        number: '2100',
        name: 'Company credit card',
        type: 'credit_card',
        detail_type: 'credit_card',
    }),
    account({
        id: 'acct_ocl_0001',
        number: '2200',
        name: 'Payroll liabilities',
        type: 'other_current_liability',
        detail_type: 'payroll_liabilities',
    }),
    account({
        id: 'acct_ocl_0002',
        number: '2210',
        name: 'Sales tax payable',
        type: 'other_current_liability',
        detail_type: 'sales_tax_payable',
    }),
    account({
        id: 'acct_ocl_0003',
        number: '2250',
        name: 'Customer deposits',
        type: 'other_current_liability',
        detail_type: 'customer_deposits',
    }),
    account({
        id: 'acct_ltl_0001',
        number: '2500',
        name: 'Equipment loan',
        type: 'long_term_liability',
        detail_type: 'notes_payable',
    }),
    // Equity
    account({
        id: 'acct_eq_00001',
        number: '3000',
        name: 'Opening balance equity',
        type: 'equity',
        detail_type: 'opening_balance_equity',
    }),
    account({
        id: 'acct_eq_00002',
        number: '3100',
        name: "Owner's equity",
        type: 'equity',
        detail_type: 'owners_equity',
    }),
    account({
        id: 'acct_eq_00003',
        number: '3200',
        name: 'Owner draws',
        type: 'equity',
        detail_type: 'owner_draws',
    }),
    // Income
    account({
        id: 'acct_inc_0001',
        number: '4000',
        name: 'Sales',
        type: 'income',
        detail_type: 'product_sales',
    }),
    account({
        id: 'acct_inc_0002',
        number: '4010',
        name: 'Consulting services',
        type: 'income',
        detail_type: 'service_income',
        parent: 'acct_inc_0001',
    }),
    account({
        id: 'acct_inc_0003',
        number: '4090',
        name: 'Discounts and refunds given',
        type: 'income',
        detail_type: 'discounts_refunds',
        parent: 'acct_inc_0001',
    }),
    account({
        id: 'acct_inc_0004',
        name: 'Interest earned',
        type: 'other_income',
        detail_type: 'interest_earned',
    }),
    // Expenses
    account({
        id: 'acct_cogs_001',
        number: '5000',
        name: 'Cost of goods sold',
        type: 'cost_of_goods_sold',
        detail_type: 'supplies_materials',
    }),
    account({
        id: 'acct_exp_0001',
        number: '6000',
        name: 'Operating expenses',
        type: 'expense',
        detail_type: 'other_business_expenses',
    }),
    account({
        id: 'acct_exp_0002',
        number: '6100',
        name: 'Payroll',
        type: 'expense',
        detail_type: 'payroll_expenses',
        parent: 'acct_exp_0001',
    }),
    account({
        id: 'acct_exp_0003',
        number: '6110',
        name: 'Wages',
        type: 'expense',
        detail_type: 'payroll_expenses',
        parent: 'acct_exp_0002',
    }),
    account({
        id: 'acct_exp_0004',
        number: '6111',
        name: 'Engineering',
        type: 'expense',
        detail_type: 'payroll_expenses',
        parent: 'acct_exp_0003',
    }),
    account({
        id: 'acct_exp_0005',
        number: '6111.1',
        name: 'Platform team',
        type: 'expense',
        detail_type: 'payroll_expenses',
        parent: 'acct_exp_0004',
    }),
    account({
        id: 'acct_exp_0006',
        number: '6120',
        name: 'Payroll taxes',
        type: 'expense',
        detail_type: 'taxes_licenses',
        parent: 'acct_exp_0002',
    }),
    account({
        id: 'acct_exp_0007',
        number: '6200',
        name: 'Rent',
        type: 'expense',
        detail_type: 'rent_lease',
        parent: 'acct_exp_0001',
    }),
    account({
        id: 'acct_exp_0008',
        number: '6210',
        name: 'Utilities',
        type: 'expense',
        detail_type: 'utilities',
        parent: 'acct_exp_0001',
    }),
    account({
        id: 'acct_exp_0009',
        number: '6300',
        name: 'Legal and professional fees',
        type: 'expense',
        detail_type: 'legal_professional',
        parent: 'acct_exp_0001',
        inactive: true,
    }),
    account({
        id: 'acct_exp_0010',
        name: 'Travel, lodging and conference registration for the annual partner summit',
        type: 'expense',
        detail_type: 'travel',
    }),
    account({
        id: 'acct_exp_0011',
        number: '7000',
        name: 'Bank charges',
        type: 'other_expense',
        detail_type: 'penalties_settlements',
    }),
])

type BalanceSeed = Pick<BooksAccountBalances, 'account' | 'period' | 'debit_total' | 'credit_total'>

function balance(seed: BalanceSeed): BooksAccountBalances {
    return {
        id: `bal_${seed.account.slice(-8)}_${seed.period.replace('-', '')}`,
        book: FIXTURE_BOOK_ID,
        month_start: `${seed.period}-01`,
        currency: 'USD',
        created: '2026-01-01 00:00:00.000Z',
        updated: '2026-01-01 00:00:00.000Z',
        ...seed,
    }
}

// Two periods per account so the screen sums across periods.
export const BALANCES = [
    balance({
        account: 'acct_bank_0002',
        period: '2026-08',
        debit_total: 4_820_000,
        credit_total: 2_105_050,
    }),
    balance({
        account: 'acct_bank_0002',
        period: '2026-09',
        debit_total: 3_100_000,
        credit_total: 1_980_025,
    }),
    balance({
        account: 'acct_bank_0003',
        period: '2026-09',
        debit_total: 5_000_000,
        credit_total: 0,
    }),
    balance({
        account: 'acct_bank_0004',
        period: '2026-09',
        debit_total: 120_000,
        credit_total: 342_075,
    }),
    balance({
        account: 'acct_ar_00001',
        period: '2026-08',
        debit_total: 1_850_000,
        credit_total: 900_000,
    }),
    balance({
        account: 'acct_ar_00001',
        period: '2026-09',
        debit_total: 1_240_000,
        credit_total: 1_100_000,
    }),
    balance({
        account: 'acct_oca_0001',
        period: '2026-09',
        debit_total: 310_000,
        credit_total: 310_000,
    }),
    balance({
        account: 'acct_oca_0002',
        period: '2026-08',
        debit_total: 1_440_000,
        credit_total: 360_000,
    }),
    balance({
        account: 'acct_fa_00003',
        period: '2026-08',
        debit_total: 2_600_000,
        credit_total: 0,
    }),
    balance({
        account: 'acct_fa_00004',
        period: '2026-08',
        debit_total: 1_980_000,
        credit_total: 0,
    }),
    balance({
        account: 'acct_fa_00005',
        period: '2026-08',
        debit_total: 8_450_000,
        credit_total: 0,
    }),
    balance({
        account: 'acct_fa_00006',
        period: '2026-09',
        debit_total: 0,
        credit_total: 1_725_000,
    }),
    balance({
        account: 'acct_fa_00007',
        period: '2026-03',
        debit_total: 640_000,
        credit_total: 640_000,
    }),
    balance({ account: 'acct_oa_00001', period: '2026-01', debit_total: 450_000, credit_total: 0 }),
    balance({
        account: 'acct_ap_00001',
        period: '2026-08',
        debit_total: 700_000,
        credit_total: 2_150_000,
    }),
    balance({
        account: 'acct_ap_00001',
        period: '2026-09',
        debit_total: 900_000,
        credit_total: 1_320_500,
    }),
    balance({
        account: 'acct_cc_00001',
        period: '2026-09',
        debit_total: 410_000,
        credit_total: 786_340,
    }),
    balance({
        account: 'acct_ocl_0001',
        period: '2026-09',
        debit_total: 1_900_000,
        credit_total: 2_240_000,
    }),
    balance({
        account: 'acct_ocl_0002',
        period: '2026-09',
        debit_total: 120_000,
        credit_total: 98_000,
    }),
    balance({ account: 'acct_ocl_0003', period: '2026-09', debit_total: 0, credit_total: 500_000 }),
    balance({
        account: 'acct_ltl_0001',
        period: '2026-09',
        debit_total: 250_000,
        credit_total: 6_000_000,
    }),
    balance({
        account: 'acct_eq_00001',
        period: '2026-01',
        debit_total: 0,
        credit_total: 7_500_000,
    }),
    balance({
        account: 'acct_eq_00002',
        period: '2026-01',
        debit_total: 0,
        credit_total: 2_500_000,
    }),
    balance({
        account: 'acct_eq_00003',
        period: '2026-09',
        debit_total: 1_200_000,
        credit_total: 0,
    }),
    balance({ account: 'acct_inc_0001', period: '2026-09', debit_total: 0, credit_total: 120_000 }),
    balance({
        account: 'acct_inc_0002',
        period: '2026-08',
        debit_total: 0,
        credit_total: 6_400_000,
    }),
    balance({
        account: 'acct_inc_0002',
        period: '2026-09',
        debit_total: 0,
        credit_total: 7_150_000,
    }),
    balance({ account: 'acct_inc_0003', period: '2026-09', debit_total: 380_000, credit_total: 0 }),
    balance({ account: 'acct_inc_0004', period: '2026-09', debit_total: 0, credit_total: 21_340 }),
    balance({ account: 'acct_cogs_001', period: '2026-09', debit_total: 815_250, credit_total: 0 }),
    balance({ account: 'acct_exp_0001', period: '2026-09', debit_total: 95_000, credit_total: 0 }),
    balance({
        account: 'acct_exp_0004',
        period: '2026-09',
        debit_total: 4_200_000,
        credit_total: 0,
    }),
    balance({
        account: 'acct_exp_0005',
        period: '2026-09',
        debit_total: 3_150_000,
        credit_total: 75_000,
    }),
    balance({ account: 'acct_exp_0006', period: '2026-09', debit_total: 910_000, credit_total: 0 }),
    balance({
        account: 'acct_exp_0007',
        period: '2026-08',
        debit_total: 1_200_000,
        credit_total: 0,
    }),
    balance({
        account: 'acct_exp_0007',
        period: '2026-09',
        debit_total: 1_200_000,
        credit_total: 0,
    }),
    balance({ account: 'acct_exp_0008', period: '2026-09', debit_total: 184_220, credit_total: 0 }),
    balance({ account: 'acct_exp_0009', period: '2026-05', debit_total: 250_000, credit_total: 0 }),
    balance({
        account: 'acct_exp_0010',
        period: '2026-09',
        debit_total: 1_385_990,
        credit_total: 0,
    }),
    // Credit memo against a debit-normal account: income of this size goes negative.
    balance({
        account: 'acct_exp_0011',
        period: '2026-09',
        debit_total: 4_500,
        credit_total: 12_500,
    }),
] satisfies BooksAccountBalances[]

export const NO_ACCOUNTS: BooksAccounts[] = []
