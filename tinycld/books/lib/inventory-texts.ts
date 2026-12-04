// The texts and the No bin value of the inventory screens. No imports: the fixtures and
// the plain-Node seed read this module too.

// '' is "No bin": stock that is in no bin location.
export const NO_BIN = ''
export const NO_BIN_LABEL = 'No bin'

// The texts the screens show (spec §3); the server's own refusals are in
// server/inventory_adjustments.go and are shown as they come.
export const INVENTORY_TEXTS = {
    noLines: 'Add a line to the inventory adjustment.',
    lineEmpty: 'Enter a quantity change, a value change, or both.',
    belowZero: 'Quantity on hand goes below zero.',
    lastCostHint: 'Empty uses the last cost.',
    atCost: 'At cost',
    shrinkageHint: 'Empty uses Inventory shrinkage. Books creates the account when you post.',
    memoHint: 'Only your team sees this.',
    noAccess: 'You need bookkeeper access to create inventory adjustments',
    notFound: 'Inventory adjustment not found',
    loadFailed: 'Could not load this inventory adjustment.',
    noEntry: 'No journal entry: this adjustment changed no value.',
    deleteDraft: 'Delete this draft inventory adjustment? This can’t be undone.',
    listEmpty: 'No inventory adjustments yet',
    binsEmpty: 'A bin location is a place where you keep stock, for example Aisle 3, shelf B.',
    binNameTaken: 'A bin location named Aisle 3, shelf B exists.',
    binInUse: 'Aisle 3, shelf B has stock or history. Make it inactive instead.',
    moveTooMany: 'Aisle 3, shelf B holds 32. Move 32 or fewer.',
    movementsEmpty: 'No stock movements yet. Post a bill, or adjust the stock.',
    noLowItems: 'No items are low on stock.',
    // A server refusal of a post, shown on its line ("Line n: …").
    lineRefusal: 'Line 3: A quantity increase cannot have a value below 0.',
    // The Void confirm (spec §3.4 "Void: confirm …"), its title and its question.
    voidTitle: 'Void inventory adjustment',
    voidBody: (number: string) =>
        `Void inventory adjustment ${number}? Its stock change is taken back.`,
    cannotEdit: 'This inventory adjustment cannot be edited',
    openingNotice:
        'Books made this adjustment for the opening stock of Shipping labels, 4 x 6 in, roll of 500. To change it, change the item’s opening stock.',
    recostNotice: 'Books made this adjustment when the cost of Bill 318 changed.',
    closedPeriod: 'The books are closed through June 30, 2026. Choose a later date.',
} as const
