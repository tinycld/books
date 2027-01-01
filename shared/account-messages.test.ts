import { describe, expect, test } from 'vitest'
import {
    ACCOUNT_AGENCY_ACTIVE,
    ACCOUNT_AGENCY_TYPE,
    ACCOUNT_CURRENCY_FIXED,
    ACCOUNT_CYCLE,
    ACCOUNT_NAME_TAKEN,
    ACCOUNT_NUMBER_TAKEN,
    ACCOUNT_PARENT_ACTIVE_FIRST,
    ACCOUNT_PARENT_INACTIVE,
    ACCOUNT_PARENT_MISSING,
    accountDeleteLinesMessage,
    accountDepthMessage,
    accountDetailTypeMessage,
    accountParentTypeMessage,
    accountSubAccountsMessage,
    accountTypeMessage,
    accountUsedByAgenciesMessage,
    accountUsedByProductsMessage,
    BOX_NEEDS_EXPENSE_TYPE,
    DELETE_BLOCKED_JOURNAL_LINES,
    DELETE_BLOCKED_SUB_ACCOUNTS,
    deleteBlockedMessage,
    deleteReasonNeedsHint,
    inactiveRefusalMessage,
    NEEDS_RETAINED_EARNINGS,
    SECOND_RETAINED_EARNINGS,
    typeLockMessage,
} from './account-messages'

// The texts of the old app, word for word
describe('the refusals of the chart', () => {
    test.each([
        [
            BOX_NEEDS_EXPENSE_TYPE,
            'Only expense accounts can be reported on a 1099. Set this account to Not reported in Settings → 1099s first.',
        ],
        [NEEDS_RETAINED_EARNINGS, 'Books needs one Retained earnings account. Rename it instead.'],
        [SECOND_RETAINED_EARNINGS, 'This chart already has a Retained earnings account.'],
        [
            ACCOUNT_PARENT_INACTIVE,
            'The parent account is inactive. Choose an active parent account.',
        ],
        [ACCOUNT_PARENT_ACTIVE_FIRST, 'Make the parent account active first.'],
        [ACCOUNT_CYCLE, 'An account cannot be placed inside its own sub-account.'],
        [ACCOUNT_PARENT_MISSING, 'The parent account does not exist.'],
        [ACCOUNT_CURRENCY_FIXED, "An account's currency cannot change."],
        [ACCOUNT_NAME_TAKEN, 'An account with this name exists.'],
        [ACCOUNT_NUMBER_TAKEN, 'An account with this number exists.'],
        [accountTypeMessage('cash'), 'cash is not an account type.'],
        [
            accountDetailTypeMessage('rent_lease', 'Bank'),
            'rent_lease is not a detail type of Bank accounts.',
        ],
        [
            accountParentTypeMessage('Expense'),
            'A sub-account must have the same type as its parent (Expense).',
        ],
        [accountDepthMessage(5), 'Accounts can be nested at most 5 levels deep.'],
        [
            accountDeleteLinesMessage(1),
            'This account is used on 1 journal lines and cannot be deleted. Make it inactive instead.',
        ],
        [
            accountSubAccountsMessage(1),
            'This account has 1 sub-accounts. Move or delete them first.',
        ],
    ])('%s', (text, expected) => {
        expect(text).toBe(expected)
    })
})

describe('typeLockMessage', () => {
    const LINES =
        'This account is used on 3 journal lines, so its type cannot change. Create a new account and move the activity with a journal entry.'

    test('words the journal line reason', () => {
        expect(typeLockMessage({ lines: 3, children: 0 })).toBe(LINES)
    })

    test('words the sub-account reason', () => {
        expect(typeLockMessage({ lines: 0, children: 2 })).toBe(
            "Sub-accounts share their parent's type. Change or move the 2 sub-accounts first."
        )
    })

    test('prefers the journal line reason when both apply', () => {
        expect(typeLockMessage({ lines: 1, children: 4 })).toContain('journal lines')
    })

    test('returns null when nothing locks the type', () => {
        expect(typeLockMessage({ lines: 0, children: 0 })).toBeNull()
    })
})

describe('the refusals for products and tax agencies', () => {
    test('a delete counts one product and more', () => {
        expect(accountUsedByProductsMessage(1)).toBe(
            'This account is used by 1 product or service and cannot be deleted. Make it inactive instead.'
        )
        expect(accountUsedByProductsMessage(3)).toBe(
            'This account is used by 3 products and services and cannot be deleted. Make it inactive instead.'
        )
    })

    test('a delete counts one tax agency and more', () => {
        expect(accountUsedByAgenciesMessage(1)).toBe(
            'This account is the liability account of 1 tax agency and cannot be deleted. Choose another account for the agency first.'
        )
        expect(accountUsedByAgenciesMessage(2)).toBe(
            'This account is the liability account of 2 tax agencies and cannot be deleted. Choose another account for them first.'
        )
    })

    test('an agency holds the type and the active state', () => {
        expect(ACCOUNT_AGENCY_TYPE).toBe(
            'This account is the liability account of a tax agency, so it stays an Other current liability account.'
        )
        expect(ACCOUNT_AGENCY_ACTIVE).toBe(
            'This account is the liability account of an active tax agency. Choose another account for the agency or make the agency inactive first.'
        )
    })
})

describe('inactiveRefusalMessage', () => {
    test('names the count of active sub-accounts', () => {
        expect(inactiveRefusalMessage(2)).toBe('Make the 2 active sub-accounts inactive first.')
    })
})

describe('deleteBlockedMessage', () => {
    test('gives nothing for an unused account', () => {
        expect(deleteBlockedMessage({ lines: 0, children: 0 })).toBeNull()
    })

    test('words the journal line and sub-account reasons', () => {
        expect(deleteBlockedMessage({ lines: 2, children: 0 })).toBe(DELETE_BLOCKED_JOURNAL_LINES)
        expect(deleteBlockedMessage({ lines: 0, children: 1 })).toBe(DELETE_BLOCKED_SUB_ACCOUNTS)
        expect(deleteReasonNeedsHint(DELETE_BLOCKED_JOURNAL_LINES)).toBe(true)
        expect(deleteReasonNeedsHint(DELETE_BLOCKED_SUB_ACCOUNTS)).toBe(true)
    })
})
