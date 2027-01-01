import { usePackage } from '@ferrobase/client/react'
import { errorToString } from '@tinycld/core/client/lib/errors'
import { useMutation } from '@tinycld/core/client/lib/mutations'
import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import { Dialog } from '@tinycld/core/client/ui/dialog'
import { Text, View } from 'react-native'
import type { AccountActions } from '../../hooks/use-account-actions'
import { useAccountLines } from '../../hooks/use-account-usage'
import type { Account } from '../../hooks/use-accounts'
import schema from '../../schema'
import { deleteBlockedMessage, deleteReasonNeedsHint } from '../../shared/account-messages'
import { useAccountsUiStore } from '../../stores/accounts-ui-store'

const HINT = 'It cannot be deleted. Make it inactive to hide it from lists.'

interface DialogProps {
    accounts: Account[]
    actions: AccountActions
}

function useDeleteAccount(close: () => void) {
    const accounts = usePackage('books').collection(schema.accounts)
    return useMutation({
        mutationFn: function* (id: string) {
            yield accounts.delete(id)
        },
        onSuccess: close,
    })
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

function DeleteContent({ account, accounts, actions }: DialogProps & { account: Account }) {
    const askDelete = useAccountsUiStore(s => s.askDelete)
    const close = () => askDelete(null)
    const usage = useAccountLines(account.id)
    const children = accounts.filter(each => each.parent === account.id).length
    const remove = useDeleteAccount(close)
    const reason = usage.isReady ? deleteBlockedMessage({ lines: usage.lines, children }) : null
    const isBlocked = reason !== null
    const isWorking = remove.isPending || actions.isWorking
    const failure = remove.error ? errorToString(remove.error) : (actions.error ?? '')

    const deactivate = () => actions.setInactive([account.id], true, close)
    let action = (
        <Dialog.ActionButton
            label="Delete"
            isDestructive
            isDisabled={isWorking}
            onPress={() => remove.mutate(account.id)}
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
    const showsAction = !(isBlocked && account.inactive)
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
                {showsAction ? action : null}
            </Dialog.Footer>
        </Dialog>
    )
}

export function DeleteAccountDialog({ accounts, actions }: DialogProps) {
    const deleteId = useAccountsUiStore(s => s.deleteId)
    const account = accounts.find(each => each.id === deleteId)
    if (!account) return null
    return (
        <DeleteContent key={account.id} account={account} accounts={accounts} actions={actions} />
    )
}
