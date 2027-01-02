/**
 * The screens of one account, in the menu of its row. The task of each screen adds its link here, "Transfer" and
 * "Reconcile" with banking.
 */
export const ACCOUNT_SCREEN_LINKS: readonly { label: string; path: (id: string) => string }[] = [
    { label: 'View register', path: id => `accounts/${id}` },
]
