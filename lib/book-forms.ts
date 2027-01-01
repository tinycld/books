import { z } from '@tinycld/core/client/ui/form'
import type { Rpc } from '../ferrobase-rpc'
import { BOOK_SLUG_PATTERN, RESERVED_BOOK_SLUGS } from '../shared/book-slug'

type NewBookArgs = Rpc['books.createBook']['args']
export type CopyKind = NonNullable<NewBookArgs['copyKinds']>[number]
export type DefaultLevel = NewBookArgs['defaultLevel']

const COPY_KINDS = ['accounts', 'products', 'tax_rates'] as const satisfies readonly CopyKind[]
const DEFAULT_LEVELS = [
    'none',
    'read_only',
    'bookkeeper',
] as const satisfies readonly DefaultLevel[]

export const SLUG_TAKEN = 'Another book has this slug.'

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

// The same words as the choices of the New book dialog, so a row says what was picked
export function defaultLevelLabel(level: string): string {
    return DEFAULT_LEVEL_OPTIONS.find(option => option.value === level)?.label ?? level
}

const name = z.string().trim().min(1, 'Name the book.').max(120)

// The names of the fields are the names of the arguments of `books.createBook`, so a refusal of the server lands on its
// field
export function bookFormSchema(takenSlugs: ReadonlySet<string>) {
    return z
        .object({
            name,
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
                .refine(slug => !takenSlugs.has(slug), SLUG_TAKEN),
            defaultLevel: z.enum(DEFAULT_LEVELS),
            copyFrom: z.string(),
            copyKinds: z.array(z.enum(COPY_KINDS)),
        })
        .refine(values => values.copyFrom !== '' || values.copyKinds.length === 0, {
            path: ['copyKinds'],
            message: 'Choose a book to copy from.',
        })
}

export type BookFormValues = z.infer<ReturnType<typeof bookFormSchema>>

export const BLANK_BOOK: BookFormValues = {
    name: '',
    slug: '',
    defaultLevel: 'none',
    copyFrom: '',
    copyKinds: [],
}

export const renameBookSchema = z.object({ name })

// A Books admin manages each book. An admin of one book manages its members only. The last book stays
export function bookActions(input: {
    isBooksAdmin: boolean
    isAdminOfBook: boolean
    bookCount: number
}) {
    const all = input.isBooksAdmin
    return {
        canCreate: all,
        canRename: all,
        canArchive: all,
        canDelete: all && input.bookCount > 1,
        canManageMembers: all || input.isAdminOfBook,
    }
}
