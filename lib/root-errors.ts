import type { FieldErrors } from '@tinycld/core/client/ui/form'

/** The summary shows only the refusal of no field: the others show at their fields. */
export function rootErrorOnly(errors: { root?: { message?: string } }): FieldErrors {
    const message = errors.root?.message
    return message ? { form: { type: 'server', message } } : {}
}
