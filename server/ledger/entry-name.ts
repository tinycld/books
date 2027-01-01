/** The noun of an entry, and its words with no number: in a refusal, and in the log. */
interface Nouns {
    noun: string
    this: string
    draft: string
}

const plain = (noun: string): Nouns => {
    const lower = noun.toLowerCase()
    return { noun, this: `This ${lower}`, draft: `Draft ${lower}` }
}

// A bill payment and a write-off have no draft: they are made posted
const posted = (noun: string): Nouns => ({ ...plain(noun), draft: noun })

const NOUNS: Readonly<Record<string, Nouns>> = {
    journal: plain('Journal entry'),
    transfer: plain('Transfer'),
    invoice: plain('Invoice'),
    sales_receipt: plain('Sales receipt'),
    credit_memo: plain('Credit memo'),
    refund_receipt: plain('Refund receipt'),
    bill: plain('Bill'),
    expense: plain('Expense'),
    vendor_credit: plain('Vendor credit'),
    payment: plain('Payment'),
    vendor_refund: plain('Vendor refund'),
    deposit: plain('Deposit'),
    inventory_adjustment: plain('Inventory adjustment'),
    bill_payment: posted('Bill payment'),
    write_off: posted('Write-off'),
}

export function entryNouns(docType: string): Nouns {
    return NOUNS[docType] ?? plain('Journal entry')
}

interface Named {
    readonly doc_type: string
    readonly number?: string | null
}

/** "Journal entry 12", or "This journal entry". */
export function entryName({ doc_type, number }: Named): string {
    const nouns = entryNouns(doc_type)
    return number ? `${nouns.noun} ${number}` : nouns.this
}

/** "Journal entry 12", or "Draft journal entry 2030-05-10". */
export function entryLabel(entry: Named & { readonly date: string }): string {
    const nouns = entryNouns(entry.doc_type)
    return entry.number ? `${nouns.noun} ${entry.number}` : `${nouns.draft} ${entry.date}`
}
