import { useAuth } from '@tinycld/core/lib/auth'
import { useForm, zodResolver } from '@tinycld/core/ui/form'
import { useState } from 'react'
import { DEFAULT_LASTS } from '../lib/overrides'
import { type OverrideValues, overrideSchema } from '../lib/settings-schema'
import { useCloseOverrides } from './useCloseOverrides'
import { useMyCloseOverride } from './useMyCloseOverride'

/**
 * A Books admin's own close-date override, granted from the screen whose post the close
 * date refused. The admin states a reason and how long it lasts, as in Settings, so the
 * override is in the same log; the admin then posts again. Only an admin mounts it: the
 * reads of useCloseOverrides are an admin's.
 */
export function useSelfCloseOverride() {
    const { user } = useAuth()
    const { grant, grantableUsers } = useCloseOverrides()
    const mine = useMyCloseOverride()
    // The dialog flag is read by this screen part only
    const [isOpen, setOpen] = useState(false)
    const blank: OverrideValues = { user: user.id, reason: '', lasts: DEFAULT_LASTS }
    const form = useForm<OverrideValues>({
        resolver: zodResolver(overrideSchema),
        defaultValues: blank,
    })

    const dismiss = () => {
        setOpen(false)
        form.reset(blank)
    }

    const submit = form.handleSubmit(async values => {
        const outcome = await grant(values)
        if (outcome.ok) {
            dismiss()
            return
        }
        form.setError('root', { type: 'server', message: outcome.message })
    })

    return {
        hasOverride: mine.override !== undefined,
        isOpen,
        open: () => setOpen(true),
        // A dismiss mid-write would reset the form under the pending request
        close: () => {
            if (!form.formState.isSubmitting) dismiss()
        },
        form,
        self: grantableUsers.filter(person => person.id === user.id),
        submit: () => void submit(),
        isSubmitting: form.formState.isSubmitting,
    }
}
