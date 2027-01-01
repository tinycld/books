// The refusals of the chart of accounts. The server sends them, and a form can show one before the server has to.
// A document of a later area adds its own delete reason, before the journal lines: a posted document has lines too

export const NEEDS_RETAINED_EARNINGS =
    'Books needs one Retained earnings account. Rename it instead.'
export const SECOND_RETAINED_EARNINGS = 'This chart already has a Retained earnings account.'
export const ACCOUNT_PARENT_INACTIVE =
    'The parent account is inactive. Choose an active parent account.'
export const ACCOUNT_PARENT_ACTIVE_FIRST = 'Make the parent account active first.'
export const ACCOUNT_CYCLE = 'An account cannot be placed inside its own sub-account.'
export const ACCOUNT_PARENT_MISSING = 'The parent account does not exist.'
export const ACCOUNT_CURRENCY_FIXED = "An account's currency cannot change."
export const ACCOUNT_NAME_REQUIRED = 'Account name is required'
export const ACCOUNT_NAME_TAKEN = 'An account with this name exists.'
export const ACCOUNT_NUMBER_TAKEN = 'An account with this number exists.'
export const BOX_NEEDS_EXPENSE_TYPE =
    'Only expense accounts can be reported on a 1099. Set this account to Not reported in Settings → 1099s first.'

export const accountTypeMessage = (type: string) => `${type} is not an account type.`
export const accountDetailTypeMessage = (detailType: string, typeLabel: string) =>
    `${detailType} is not a detail type of ${typeLabel} accounts.`
export const accountParentTypeMessage = (typeLabel: string) =>
    `A sub-account must have the same type as its parent (${typeLabel}).`
export const accountDepthMessage = (levels: number) =>
    `Accounts can be nested at most ${levels} levels deep.`
export const accountDeleteLinesMessage = (lines: number) =>
    `This account is used on ${lines} journal lines and cannot be deleted. Make it inactive instead.`
export const accountSubAccountsMessage = (children: number) =>
    `This account has ${children} sub-accounts. Move or delete them first.`

export const accountUsedByProductsMessage = (products: number) =>
    products === 1
        ? 'This account is used by 1 product or service and cannot be deleted. Make it inactive instead.'
        : `This account is used by ${products} products and services and cannot be deleted. Make it inactive instead.`
export const accountUsedByAgenciesMessage = (agencies: number) =>
    agencies === 1
        ? 'This account is the liability account of 1 tax agency and cannot be deleted. Choose another account for the agency first.'
        : `This account is the liability account of ${agencies} tax agencies and cannot be deleted. Choose another account for them first.`
export const ACCOUNT_AGENCY_TYPE =
    'This account is the liability account of a tax agency, so it stays an Other current liability account.'
export const ACCOUNT_AGENCY_ACTIVE =
    'This account is the liability account of an active tax agency. Choose another account for the agency or make the agency inactive first.'

export function typeLockMessage(usage: { lines: number; children: number }): string | null {
    if (usage.lines > 0) {
        return `This account is used on ${usage.lines} journal lines, so its type cannot change. Create a new account and move the activity with a journal entry.`
    }
    if (usage.children > 0) {
        return `Sub-accounts share their parent's type. Change or move the ${usage.children} sub-accounts first.`
    }
    return null
}

export function inactiveRefusalMessage(activeChildren: number): string {
    return `Make the ${activeChildren} active sub-accounts inactive first.`
}

export const DELETE_BLOCKED_JOURNAL_LINES = 'This account is used on journal lines'
export const DELETE_BLOCKED_SUB_ACCOUNTS = 'This account has sub-accounts'

/** Shown before a delete is tried, in the order of the server. */
export function deleteBlockedMessage(usage: { lines: number; children: number }): string | null {
    if (usage.lines > 0) return DELETE_BLOCKED_JOURNAL_LINES
    if (usage.children > 0) return DELETE_BLOCKED_SUB_ACCOUNTS
    return null
}

// These two reasons do not say that the account cannot be deleted or what to do
export function deleteReasonNeedsHint(reason: string): boolean {
    return reason === DELETE_BLOCKED_JOURNAL_LINES || reason === DELETE_BLOCKED_SUB_ACCOUNTS
}
