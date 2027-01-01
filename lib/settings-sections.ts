export const SECTIONS = [
    { id: 'access', label: 'Access', summary: 'Who can open Books' },
    { id: 'books', label: 'Books', summary: 'Your books' },
] as const

export type SectionId = (typeof SECTIONS)[number]['id']

/** The Books section is for a Books admin and for the admin of a book. Access is for the admin of this book. */
export function canOpenSection(id: SectionId, who: { isAdmin: boolean; isBooksAdmin: boolean }) {
    return id === 'access' ? who.isAdmin : who.isBooksAdmin || who.isAdmin
}
