import { usePackage } from '@ferrobase/client/react'
import { errorToString } from '@tinycld/core/client/lib/errors'
import { log } from '@tinycld/core/client/lib/logger'
import { useMutation } from '@tinycld/core/client/lib/mutations'
import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import { Dialog } from '@tinycld/core/client/ui/dialog'
import { useRef, useState } from 'react'
import { Text, View } from 'react-native'
import { useAccountActions } from '../../hooks/use-account-actions'
import { useAccountLines } from '../../hooks/use-account-usage'
import type { Account } from '../../hooks/use-accounts'
import schema from '../../schema'
import { deleteBlockedMessage, deleteReasonNeedsHint } from '../../shared/account-messages'
import { useAccountsUiStore } from '../../stores/accounts-ui-store'

const HINT = 'It cannot be deleted. Make it inactive to hide it from lists.'

function useDeleteAccount(close: () => void) {
    const accounts = usePackage('books').collection(schema.accounts)
    // Two presses in one tick see the same state, so a ref
    const inFlight = useRef(false)
    const remove = useMutation({
        mutationFn: function* (id: string) {
            yield accounts.delete(id)
        },
        onSuccess: close,
        // The dialog shows the failure, so no notice of core
        onError: error =>
            log.info('books.accounts', 'delete failed', { reason: errorToString(error) }),
        onSettled: () => {
            inFlight.current = false
        },
    })
    const run = (id: string) => {
        if (inFlight.current) return
        inFlight.current = true
        remove.mutate(id)
    }
    return {
        run,
        isPending: remove.isPending,
        failure: remove.error ? errorToString(remove.error) : '',
    }
}

function UsageError({ isVisible, onRetry }: { isVisible: boolean; onRetry: () => void }) {
    if (!isVisible) return null
    return (
        <View className="items-start gap-2">
            <Text role="alert" className="text-sm text-danger">
                Books could not check where this account is used.
            </Text>
            <Button variant="outline" size="sm" onPress={onRetry}>
                <ButtonText>Retry</ButtonText>
            </Button>
        </View>
    )
}

function Note({ text, tone = 'text-foreground' }: { text: string; tone?: string }) {
    if (text === '') return null
    return <Text className={`text-sm ${tone}`}>{text}</Text>
}

interface ContentProps {
    account: Account
    accounts: Account[]
    remove: ReturnType<typeof useDeleteAccount>
    onDelete: () => void
}

function DeleteContent({ account, accounts, remove, onDelete }: ContentProps) {
    const askDelete = useAccountsUiStore(s => s.askDelete)
    const close = () => askDelete(null)
    const usage = useAccountLines(account.id)
    // Of this dialog only: an error of a change on the screen is not about this delete
    const actions = useAccountActions()
    const children = accounts.filter(each => each.parent === account.id).length
    const reason = usage.isReady ? deleteBlockedMessage({ lines: usage.lines, children }) : null
    const isBlocked = reason !== null
    const isWorking = remove.isPending || actions.isWorking
    const failure = remove.failure || (actions.error ?? '')

    const deactivate = () => actions.setInactive([account.id], true, close)
    let action = (
        <Dialog.ActionButton
            label="Delete"
            isDestructive
            isDisabled={isWorking}
            onPress={onDelete}
        />
    )
    if (!usage.isReady) {
        action = <Dialog.ActionButton label="Checking..." isDisabled onPress={() => {}} />
    }
    if (isBlocked) {
        action = (
            <Dialog.ActionButton
                label="Make inactive"
                isDisabled={isWorking}
                onPress={deactivate}
            />
        )
    }
    const shownAction = isBlocked && account.inactive ? null : action
    return (
        <Dialog
            isOpen
            onClose={() => {
                if (!isWorking) close()
            }}
            title={isBlocked ? "This account can't be deleted" : 'Delete account?'}
        >
            <Dialog.Body>
                <View className="gap-2" testID="delete-account-dialog-body">
                    <UsageError isVisible={usage.isError} onRetry={usage.retry} />
                    <Note text={reason ?? ''} />
                    <Note text={reason && deleteReasonNeedsHint(reason) ? HINT : ''} />
                    <Note text={account.name} tone="font-semibold text-foreground" />
                    <Note text={failure} tone="text-danger" />
                </View>
            </Dialog.Body>
            <Dialog.Footer>
                <Dialog.CancelButton onPress={close} />
                {shownAction}
            </Dialog.Footer>
        </Dialog>
    )
}

/**
 * One ask to delete. The delete is here, above the content: its row leaves the list at once and comes back after a
 * refusal, and the failure must stay through that.
 */
function DeleteSession({ id, accounts }: { id: string; accounts: Account[] }) {
    const askDelete = useAccountsUiStore(s => s.askDelete)
    const remove = useDeleteAccount(() => askDelete(null))
    const [sent, setSent] = useState<Account | null>(null)
    const listed = accounts.find(each => each.id === id)
    const account = listed ?? (remove.isPending || remove.failure ? sent : null)
    if (!account) return null
    const onDelete = () => {
        setSent(account)
        remove.run(id)
    }
    return (
        <DeleteContent account={account} accounts={accounts} remove={remove} onDelete={onDelete} />
    )
}

export function DeleteAccountDialog({ accounts }: { accounts: Account[] }) {
    const deleteId = useAccountsUiStore(s => s.deleteId)
    if (deleteId === null) return null
    return <DeleteSession key={deleteId} id={deleteId} accounts={accounts} />
}
