// The refusals of a delete whose record too many records link to. Server code uses this file, and it has no `Intl`

const countText = (count: number) => String(count).replace(/\B(?=(\d{3})+$)/g, ',')

export const rateDefaultOfTooMany = (customers: number) =>
    `This tax rate is the default of ${countText(customers)} customers. Make it inactive instead.`

export const accountOfTooManyVendors = (vendors: number) =>
    `This account is the expense account of ${countText(vendors)} vendors. Make it inactive instead.`

export const vendorOfTooManyProducts = (products: number) =>
    `This vendor is the preferred vendor of ${countText(products)} products. Make it inactive instead.`
