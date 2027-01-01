// The rules of the account form, and the change between its values and the columns of a row
import { z } from '@tinycld/core/client/ui/form'
import { accountTypeDef } from '../shared/account-types'

export const accountFormSchema = z
    .object({
        name: z
            .string()
            .trim()
            .min(1, 'Account name is required')
            .max(200, 'Use 200 characters or fewer'),
        number: z
            .string()
            .max(20, 'Use 20 characters or fewer')
            .regex(/^[0-9A-Za-z.-]*$/, 'Use letters, digits, dots and dashes only'),
        type: z.string().min(1, 'Choose an account type'),
        detail_type: z.string().min(1, 'Choose a detail type'),
        parent: z.string(),
        description: z.string().max(1000, 'Use 1000 characters or fewer'),
    })
    .superRefine((values, ctx) => {
        if (values.type === '' || accountTypeDef(values.type)) return
        ctx.addIssue({ code: 'custom', path: ['type'], message: 'Choose a valid account type' })
    })
    .superRefine((values, ctx) => {
        const detailTypes = accountTypeDef(values.type)?.detailTypes
        if (!detailTypes || values.detail_type === '') return
        if (detailTypes.some(detail => detail.key === values.detail_type)) return
        ctx.addIssue({
            code: 'custom',
            path: ['detail_type'],
            message: 'This detail type does not belong to the account type',
        })
    })

export type AccountFormValues = z.infer<typeof accountFormSchema>

interface AccountColumns {
    name: string
    number?: string | null
    type: string
    detail_type: string
    parent?: string | null
    description?: string | null
}

export const BLANK_ACCOUNT: AccountFormValues = {
    name: '',
    number: '',
    type: '',
    detail_type: '',
    parent: '',
    description: '',
}

export const accountFormValues = (row: AccountColumns): AccountFormValues => ({
    name: row.name,
    number: row.number ?? '',
    type: row.type,
    detail_type: row.detail_type,
    parent: row.parent ?? '',
    description: row.description ?? '',
})

// The columns of the changed values. An account with no number or no parent has null there
export function accountWrite(changes: Partial<AccountFormValues>) {
    const { number, parent, ...rest } = changes
    return {
        ...rest,
        ...(number !== undefined && { number: number || null }),
        ...(parent !== undefined && { parent: parent || null }),
    }
}
