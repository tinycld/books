// A transfer moves money between two accounts of the balance sheet. Server code refuses another account, and the screen
// of the transfers offers these types only

export const TRANSFER_ACCOUNT_TYPES: readonly string[] = [
    'bank',
    'other_current_asset',
    'fixed_asset',
    'other_asset',
    'credit_card',
    'other_current_liability',
    'long_term_liability',
    'equity',
]

export const isTransferAccount = ({ type }: { type: string }) =>
    TRANSFER_ACCOUNT_TYPES.includes(type)
