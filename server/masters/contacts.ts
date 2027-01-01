// The checks of each write of a contact person, also of server code

import { hooks, reject, type Tx } from 'ferrobase:server'
import { FIELD_FIXED } from '@tinycld/books/shared/messages'
import { CONTACT_ONE_PARTY, CONTACT_PARTY_MISSING } from '@tinycld/books/shared/party-messages'
import { checkEmail, keepBook, otherBook, requireName } from './checks'

interface Contact {
    id: string
    book: string
    customer?: string | null
    vendor?: string | null
    name: string
    email?: string | null
    is_primary?: boolean | null
    primary_key?: string | null
}

const PARTIES = ['customer', 'vendor'] as const

const invalid = (message: string) => reject('party_invalid', message)

function checkValues(record: Contact) {
    record.customer ||= null
    record.vendor ||= null
    record.name = requireName('name', record.name)
    checkEmail(record)
}

// A contact stays with its party and in its book
function keepParty(record: Contact, old: Contact) {
    keepBook(record, old)
    for (const party of PARTIES) {
        if ((record[party] ?? null) !== (old[party] ?? null)) {
            throw reject('field_fixed', FIELD_FIXED, { field: party })
        }
    }
}

const partyBook = (db: Tx, party: 'customer' | 'vendor', id: string) =>
    party === 'customer'
        ? db.get('books/customers', id, { fields: ['book'] })
        : db.get('books/vendors', id, { fields: ['book'] })

async function checkParty(db: Tx, record: Contact) {
    const [party, second] = PARTIES.filter(name => record[name])
    if (party === undefined || second !== undefined) throw invalid(CONTACT_ONE_PARTY)
    const found = await partyBook(db, party, record[party] as string)
    if (found === null) throw invalid(CONTACT_PARTY_MISSING)
    if (found.book !== record.book) throw otherBook(party)
}

// One primary contact for each party: the others lose the mark before this one gets it. A customer and a vendor can
// have one id, so the key names the kind. The write here has full authority, so the read asks for the book and the
// party field of this contact, which the caller may write
async function setPrimary(db: Tx, record: Contact) {
    if (!record.is_primary) {
        record.primary_key = null
        return
    }
    const id = record.customer ?? record.vendor ?? ''
    const kind = record.customer ? 'customer' : 'vendor'
    const key = `${kind}:${id}`
    const party = kind === 'customer' ? { customer: { _eq: id } } : { vendor: { _eq: id } }
    const others = await db.find('books/party_contacts', {
        where: {
            ...party,
            book: { _eq: record.book },
            primary_key: { _eq: key },
            id: { _neq: record.id },
        },
        fields: ['book'],
        limit: 1,
    })
    for (const other of others) {
        await db.update('books/party_contacts', other.id, { is_primary: false })
    }
    record.primary_key = key
}

hooks.before('books/party_contacts', 'create', async ({ record, db }) => {
    checkValues(record)
    await checkParty(db, record)
    await setPrimary(db, record)
})

hooks.before('books/party_contacts', 'update', async ({ record, old, db }) => {
    checkValues(record)
    keepParty(record, old)
    await setPrimary(db, record)
})

// A delete and a new insert of one id are one change, which runs no update hook
hooks.beforeCommit('books/party_contacts', async ({ changes }) => {
    for (const { record, old } of changes) {
        if (record !== null && old !== null) keepParty(record, old)
    }
})
