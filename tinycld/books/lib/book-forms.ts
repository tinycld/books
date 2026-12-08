import { z } from '@tinycld/core/ui/form'
import { BOOK_SLUG_PATTERN, RESERVED_BOOK_SLUGS } from './book-slug'

export const COPY_KINDS = ['accounts', 'products', 'tax_rates'] as const
export const DEFAULT_LEVELS = ['none', 'read_only', 'bookkeeper'] as const

export const COPY_KIND_OPTIONS = [
    { value: 'accounts', label: 'Chart of accounts' },
    { value: 'products', label: 'Products and services' },
    { value: 'tax_rates', label: 'Tax rates' },
]

export const DEFAULT_LEVEL_OPTIONS = [
    { value: 'none', label: 'No access' },
    { value: 'read_only', label: 'Read only' },
    { value: 'bookkeeper', label: 'Bookkeeper' },
]

// The same words as the New book dialog's choices, so a row says what was picked.
export function defaultLevelLabel(level: (typeof DEFAULT_LEVELS)[number]): string {
    return DEFAULT_LEVEL_OPTIONS.find(option => option.value === level)?.label ?? level
}

export function bookFormSchema(takenSlugs: ReadonlySet<string>) {
    return z
        .object({
            name: z.string().trim().min(1, 'Name the book.').max(120),
            slug: z
                .string()
                .regex(
                    BOOK_SLUG_PATTERN,
                    'Use lower-case letters, digits and dashes; start with a letter or digit.'
                )
                .refine(
                    slug => !RESERVED_BOOK_SLUGS.has(slug),
                    'Books uses this word. Choose another slug.'
                )
                .refine(slug => !takenSlugs.has(slug), 'Another book has this slug.'),
            default_level: z.enum(DEFAULT_LEVELS),
            copy_from: z.string(),
            copy_kinds: z.array(z.enum(COPY_KINDS)),
        })
        .refine(v => v.copy_from !== '' || v.copy_kinds.length === 0, {
            path: ['copy_kinds'],
            message: 'Choose a book to copy from.',
        })
}

export type BookFormValues = z.infer<ReturnType<typeof bookFormSchema>>

export const BLANK_BOOK: BookFormValues = {
    name: '',
    slug: '',
    default_level: 'none',
    copy_from: '',
    copy_kinds: [],
}

export const renameBookSchema = z.object({
    name: z.string().trim().min(1, 'Name the book.').max(120),
})

export type RenameBookValues = z.infer<typeof renameBookSchema>

export type BookActions = {
    canCreate: boolean
    canRename: boolean
    canArchive: boolean
    canDelete: boolean
    canManageMembers: boolean
}

// Books admins manage every book; an admin of one book only manages its members (Q58);
// the last book is never deleted (Q59).
export function bookActions(input: {
    isBooksAdmin: boolean
    isAdminOfBook: boolean
    bookCount: number
}): BookActions {
    const all = input.isBooksAdmin
    return {
        canCreate: all,
        canRename: all,
        canArchive: all,
        canDelete: all && input.bookCount > 1,
        canManageMembers: all || input.isAdminOfBook,
    }
}

// The next book sorts after every book there is.
export function nextBookSort(books: readonly { sort: number }[]): number {
    return books.reduce((max, book) => Math.max(max, book.sort), 0) + 1
}
