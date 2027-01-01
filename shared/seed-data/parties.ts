// The customers, vendors and contacts of the second book of the seed. The seed writes them, and the specs read their
// names here. Each has its code, so a later run of the seed keeps it

interface SeededParty {
    key: string
    display_name: string
    code: string
    email?: string
}

export const SEEDED_CUSTOMERS: (SeededParty & { parent?: string })[] = [
    {
        key: 'aspen',
        display_name: 'Aspen Ridge Dental',
        code: 'ARD',
        email: 'office@aspen.example',
    },
    { key: 'aspen-lab', display_name: 'Lab', code: 'LAB', parent: 'aspen' },
    { key: 'birch', display_name: 'Birch Street Bakery', code: 'BSB' },
]

export const SEEDED_VENDORS: SeededParty[] = [
    { key: 'paper', display_name: 'Cascade Paper', code: 'CP' },
    { key: 'power', display_name: 'Metro Power', code: 'MP' },
]

export const SEEDED_CONTACTS: (
    | { key: string; name: string; customer: string }
    | { key: string; name: string; vendor: string }
)[] = [
    { key: 'ada', name: 'Ada Reyes', customer: 'aspen' },
    { key: 'sam', name: 'Sam Okafor', vendor: 'paper' },
]
