// The refusals of customers, vendors and their contacts. The server sends them, and a form can show one before the
// server has to

export const NAME_REQUIRED = 'Enter a name.'
export const EMAIL_INVALID = 'Enter a valid email address'
export const WEBSITE_INVALID = 'Enter a web address.'
export const ADDRESS_SHAPE =
    'An address has only street, street line 2, city, state or region, postal code and country, each at most 200 characters.'
export const FIELDS_TOO_LARGE = 'The custom fields are too large.'

export const customerNameTaken = (name: string) => `A customer named “${name}” already exists here.`
export const PARENT_MISSING = 'The parent customer does not exist.'
export const PARENT_NOT_TOP_LEVEL = 'A sub-customer cannot have sub-customers of its own.'
export const PARENT_SELF = 'A customer cannot be its own parent.'
export const PARENT_LOCKED = 'A customer with sub-customers cannot be a sub-customer.'
export const PARENT_INACTIVE = 'The parent customer is inactive.'
export const PARENT_ACTIVE_FIRST = 'Make the parent customer active first.'
export const HAS_SUB_CUSTOMERS = 'This customer has sub-customers, so it cannot be deleted.'
export const LINKS_KEPT = 'A record with links cannot be deleted and made again in one save.'
export const EXEMPTION_REASON_REQUIRED = 'Choose an exemption reason.'
export const DEFAULT_TAX_MISSING = 'The default sales tax does not exist.'
export const DEFAULT_TAX_INACTIVE = 'The default sales tax is inactive.'
export const activeSubCustomers = (count: number) =>
    count === 1
        ? 'This customer has 1 active sub-customer.'
        : `This customer has ${count} active sub-customers.`

export const vendorNameTaken = (name: string) => `A vendor named “${name}” already exists.`
export const EXPENSE_ACCOUNT_MISSING = 'The expense account does not exist.'
export const EXPENSE_ACCOUNT_INACTIVE = 'The expense account is inactive.'
export const EXPENSE_ACCOUNT_LEDGER =
    "A vendor's default expense account cannot be Accounts receivable or Accounts payable."
export const TAX_ID_DIGITS = 'A tax ID has 9 digits.'
export const TAX_ID_TYPE_REQUIRED = 'Choose whether the tax ID is an EIN or an SSN.'

export const LINE_BOTH_PARTIES = 'A line can name a customer or a vendor, not both.'
export const linePartyInactive = (name: string) =>
    `${name} is inactive. Choose an active customer or vendor.`
export const partyOnLines = (name: string) =>
    `${name} is on journal lines. Make it inactive instead.`

export const CONTACT_ONE_PARTY = 'A contact belongs to exactly one customer or vendor.'
export const CONTACT_PARTY_MISSING = 'That customer or vendor no longer exists.'
