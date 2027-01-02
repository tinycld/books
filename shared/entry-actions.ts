// What a person may do with an entry, as the menu of its row and its page offer it. The server decides each change:
// this only leaves out what it would refuse, and what has no screen yet

export type EntryActionId = 'open' | 'edit' | 'reverse' | 'void' | 'delete'

interface EntryState {
    status: string
    origin: string
    doc_type: string
    /** A posted reversal of the entry exists: a draft or a void one does not count */
    isReversed: boolean
}

const INVENTORY_ADJUSTMENT = 'inventory_adjustment'

export function entryActions(entry: EntryState, canWrite: boolean): EntryActionId[] {
    if (!canWrite) return ['open']
    if (entry.status === 'draft') return ['open', 'delete']
    const isFixed =
        entry.status !== 'posted' ||
        entry.origin === 'void_reversal' ||
        entry.origin === 'document' ||
        entry.doc_type === INVENTORY_ADJUSTMENT
    if (isFixed) return ['open']
    const actions: EntryActionId[] = ['open']
    const isTransfer = entry.doc_type === 'transfer'
    if (entry.origin === 'manual' && !isTransfer) actions.push('edit')
    if (!isTransfer && !entry.isReversed) actions.push('reverse')
    actions.push('void')
    return actions
}

/** The journal form writes only a journal entry of a person: another one has its own screen, or none yet */
export const isJournalForm = ({ doc_type, origin }: Pick<EntryState, 'doc_type' | 'origin'>) =>
    doc_type === 'journal' && origin === 'manual'

/** What the page says of an entry that the journal does not change */
export function entryChangeNote(docType: string, origin: string): string | null {
    if (docType === INVENTORY_ADJUSTMENT) {
        return 'Books posts this entry for an inventory item. It changes only when the opening stock of the item or the document it re-costs changes.'
    }
    if (docType === 'transfer') {
        return 'This is a transfer. It is not edited on the journal screens.'
    }
    if (origin === 'opening_balance') {
        return 'This is the opening balance entry. It is not edited on the journal screens.'
    }
    if (origin === 'document') {
        return 'This entry belongs to a document. It changes only with that document.'
    }
    return null
}
