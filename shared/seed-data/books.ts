// The books of each seed environment but the one of the server tests of the access rules. The seed writes them, and
// the specs read their names here

export const MAIN_BOOK = {
    slug: 'main',
    // The name of the first book that the server makes
    name: 'Books',
    default_level: 'bookkeeper',
    sort: 0,
    settings: {
        business_name: 'Hartwell Supply Co.',
        ownership: 'corporation',
        tax_id: '12-3456789',
        address: '3540 E Broad St, Suite 210\nMansfield, TX 76063',
        phone: '+1 214 555 1234',
        email: 'books@hartwell.example',
        website: 'https://www.hartwell.example',
        // The setup of the first book stays open, as on a new installation
        setup_started: false,
        setup_completed: false,
    },
} as const

/** A member with no role in it has no access: for the switcher, and for the specs that two books stay separate. */
export const SECOND_BOOK = {
    slug: 'second',
    name: 'Second Books',
    default_level: 'none',
    sort: 1,
    settings: {
        business_name: 'Second Books Co.',
        setup_started: true,
        setup_completed: true,
    },
} as const

export const SEED_BOOKS = [MAIN_BOOK, SECOND_BOOK] as const
