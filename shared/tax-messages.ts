// The refusals of sales tax: agencies, rates and groups. The server sends them, and a form can show one before the
// server has to

export const AGENCY_ACCOUNT_MISSING = 'The liability account does not exist.'
export const AGENCY_ACCOUNT_INACTIVE = 'The liability account is inactive.'
export const AGENCY_ACCOUNT_TYPE =
    'The liability account must be an Other current liability account.'

export const TAX_TYPE_FIXED = 'A tax rate stays a rate and a group stays a group.'
export const RATE_AGENCY_REQUIRED = 'Choose an agency.'
export const RATE_AGENCY_MISSING = 'The agency does not exist.'
export const RATE_AGENCY_INACTIVE = 'The agency is inactive.'
export const RATE_HAS_COMPONENTS = 'A tax rate holds no other rates.'
export const GROUP_HAS_OWN = 'A group has no rate or agency of its own.'
export const GROUP_MISSING = 'The group does not exist.'
export const GROUP_TOO_FEW = 'Choose at least two rates.'
export const GROUP_TOO_MANY = 'A group holds at most ten rates.'
export const GROUP_REPEATED = 'Each rate can be in a group once.'
export const COMPONENT_MISSING = 'A rate in this group does not exist.'
export const COMPONENT_IS_GROUP = 'A group cannot contain another group.'
export const DEFAULT_INACTIVE = 'Only an active rate or group can be the default.'
export const TAX_IS_DEFAULT = 'This is the default for new sales. Choose another default first.'

/** The fewest and the most rates of a group. */
export const MIN_GROUP_RATES = 2
export const MAX_GROUP_RATES = 10

export const agencyNameTaken = (name: string) => `An agency named “${name}” already exists.`
export const taxNameTaken = (name: string) => `A tax rate or group named “${name}” already exists.`
export const componentInactive = (name: string) => `“${name}” is inactive.`

export const agencyHasRatesMessage = (rates: number) =>
    rates === 1
        ? 'This agency has 1 tax rate. Delete it or move it to another agency first.'
        : `This agency has ${rates} tax rates. Delete them or move them to another agency first.`

export const agencyActiveRatesMessage = (rates: number) =>
    rates === 1
        ? 'Make its 1 active rate inactive first.'
        : `Make its ${rates} active rates inactive first.`

export const rateInGroupsMessage = (groups: number, name: string) =>
    groups === 1
        ? `This rate is in the group “${name}”. Remove it from the group first.`
        : `This rate is in ${groups} groups. Remove it from them first.`

export const rateInActiveGroupsMessage = (groups: number, name: string) =>
    groups === 1
        ? `Remove it from the group “${name}” or make the group inactive first.`
        : `Remove it from its ${groups} active groups or make them inactive first.`
