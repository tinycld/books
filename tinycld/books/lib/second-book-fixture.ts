// The e2e's second book. The owner reads both books; its default level is none, so the
// collaborator (a member with no member row in it) reads one book only.
export const SECOND_BOOK = {
    id: 'bookssecond0001',
    slug: 'second',
    name: 'Second Books',
    business_name: 'Second Books Co.',
} as const

// One customer of the second book, with a name no first-book fixture holds, for the
// cross-book reads, the search hit and the "two books stay separate" lists.
export const SECOND_BOOK_CUSTOMER = {
    id: 'custsecondbk001',
    display_name: 'Quillfeather Cross-Book Ltd',
} as const
