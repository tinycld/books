import type { ComponentType } from 'react'
import type { SectionId } from '../../lib/settings-sections'
import type { BooksSettings } from '../../types'
import { AccessSection } from './AccessSection'
import { AccountingSection } from './AccountingSection'
import { CompanySection } from './CompanySection'
import { Form1099Section } from './Form1099Section'
import { NumberingSection } from './NumberingSection'
import { PurchasesSection } from './PurchasesSection'
import { SalesSection } from './SalesSection'

// The settings row comes from the panel, which keeps it while a reload of the read runs,
// so a section with a form never unmounts it with its unsaved text.
interface BodyProps {
    settings: BooksSettings
    isAdmin: boolean
    // books_access.is_admin, which an archived book does not cap (P16).
    isBookAdmin: boolean
}

interface SectionBodyProps extends BodyProps {
    section: SectionId
}

const BODIES: Partial<Record<SectionId, ComponentType<BodyProps>>> = {
    company: CompanySection,
    accounting: AccountingSection,
    sales: SalesSection,
    purchases: PurchasesSection,
    numbering: NumberingSection,
    'form-1099': Form1099Section,
    access: AccessSection,
    // `books` spans books, so SectionPanel draws BooksSection without this book's reads.
}

export function SectionBody({ section, ...props }: SectionBodyProps) {
    const Body = BODIES[section]
    if (!Body) return null
    return <Body {...props} />
}
