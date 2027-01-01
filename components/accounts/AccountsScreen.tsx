import { HelpIcon } from '@tinycld/core/client/components/help/HelpIcon'
import { LoadingState } from '@tinycld/core/client/components/LoadingState'
import { useBreakpoint } from '@tinycld/core/client/components/workspace/use-breakpoint'
import { openPage } from '@tinycld/core/client/lib/open-page'
import { Button, ButtonText, ServerActionButton } from '@tinycld/core/client/ui/button'
import { useEffect, useState } from 'react'
import { type LayoutChangeEvent, Text, View } from 'react-native'
import { useAccountActions } from '../../hooks/use-account-actions'
import { type AccountTree, useAccountTree } from '../../hooks/use-account-tree'
import { useAccounts } from '../../hooks/use-accounts'
import { useBookHref } from '../../hooks/use-book'
import { useBookAccess } from '../../hooks/use-book-access'
import { useAccountsUiStore } from '../../stores/accounts-ui-store'
import { BookPage } from '../book/BookPage'
import { AccountPanel } from './AccountPanel'
import { AccountRows, TABLE_MIN_WIDTH } from './AccountRows'
import { AccountToolbar } from './AccountToolbar'
import { DeleteAccountDialog } from './DeleteAccountDialog'

function LoadError({ isVisible, onRetry }: { isVisible: boolean; onRetry: () => void }) {
    if (!isVisible) return null
    return (
        <View testID="accounts-error" className="items-start gap-2">
            <Text role="alert" className="text-sm text-danger">
                Could not load accounts
            </Text>
            <Button variant="outline" size="sm" onPress={onRetry}>
                <ButtonText>Retry</ButtonText>
            </Button>
        </View>
    )
}

function ActionError({ message, onDismiss }: { message: string; onDismiss: () => void }) {
    if (message === '') return null
    return (
        <View
            testID="accounts-action-error"
            className="flex-row items-center gap-2 rounded-lg bg-danger-soft p-3"
        >
            <Text role="alert" className="flex-1 text-sm text-danger">
                {message}
            </Text>
            <Button variant="ghost" size="sm" onPress={onDismiss}>
                <ButtonText>Dismiss</ButtonText>
            </Button>
        </View>
    )
}

function Loading({ isVisible }: { isVisible: boolean }) {
    return isVisible ? <LoadingState /> : null
}

function EmptyAccounts({ tree, canWrite }: { tree: AccountTree; canWrite: boolean }) {
    const href = useBookHref()
    const openNew = useAccountsUiStore(s => s.openNew)
    const isPhone = useBreakpoint() === 'mobile'
    const isNoMatch = tree.isFiltered || tree.hasHiddenInactive
    const create =
        canWrite && !isPhone ? (
            <ServerActionButton size="sm" onPress={() => openNew()}>
                <ButtonText>New account</ButtonText>
            </ServerActionButton>
        ) : null
    const importCsv = canWrite ? (
        <Button
            variant="outline"
            size="sm"
            testID="account-empty-import"
            onPress={() => openPage(href('accounts/import'))}
        >
            <ButtonText>Import from CSV</ButtonText>
        </Button>
    ) : null
    const clear = tree.isFiltered ? (
        <Button variant="outline" size="sm" onPress={tree.clearFilters}>
            <ButtonText>Clear filters</ButtonText>
        </Button>
    ) : null
    const inactive = tree.hasHiddenInactive ? (
        <Button
            variant="outline"
            size="sm"
            testID="account-empty-show-inactive"
            onPress={() => tree.setShowInactive(true)}
        >
            <ButtonText>Show inactive</ButtonText>
        </Button>
    ) : null
    return (
        <View testID="accounts-empty" className="items-center gap-3 p-6">
            <Text className="text-sm text-muted-foreground">
                {isNoMatch ? 'No accounts match' : 'No accounts yet'}
            </Text>
            <View className="flex-row flex-wrap justify-center gap-2">
                {clear}
                {inactive}
                {create}
                {importCsv}
            </View>
        </View>
    )
}

function TitleActions({ canWrite }: { canWrite: boolean }) {
    const openNew = useAccountsUiStore(s => s.openNew)
    const isPhone = useBreakpoint() === 'mobile'
    const create =
        canWrite && isPhone ? (
            <ServerActionButton size="sm" testID="account-new-header" onPress={() => openNew()}>
                <ButtonText>New account</ButtonText>
            </ServerActionButton>
        ) : null
    return (
        <View className="flex-row items-center justify-end gap-2">
            <HelpIcon topic="books:chart-of-accounts" />
            {create}
        </View>
    )
}

// The panel and the dialog are of this screen: another book or another screen must not find them open
function useCloseOnLeave() {
    useEffect(
        () => () => {
            const { close, askDelete } = useAccountsUiStore.getState()
            close()
            askDelete(null)
        },
        []
    )
}

export function AccountsScreen() {
    const { accounts, isReady, isError, retry } = useAccounts()
    const { canWrite } = useBookAccess()
    const tree = useAccountTree(accounts)
    const actions = useAccountActions()
    const deleteId = useAccountsUiStore(s => s.deleteId)
    const [width, setWidth] = useState(0)
    useCloseOnLeave()
    const measure = (event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)

    let body = <EmptyAccounts tree={tree} canWrite={canWrite} />
    if (tree.rows.length > 0) {
        body = (
            <AccountRows
                tree={tree}
                actions={actions}
                canWrite={canWrite}
                isTable={width >= TABLE_MIN_WIDTH}
            />
        )
    }
    const isShown = isReady && !isError
    const toolbar =
        accounts.length > 0 ? (
            <AccountToolbar tree={tree} actions={actions} canWrite={canWrite} />
        ) : null
    // The dialog shows its own failure
    const actionError = deleteId === null ? (actions.error ?? '') : ''
    return (
        <View className="flex-1 flex-row">
            <View className="min-w-0 flex-1">
                <BookPage title="Chart of Accounts">
                    <TitleActions canWrite={canWrite} />
                    <LoadError isVisible={isError} onRetry={retry} />
                    <ActionError message={actionError} onDismiss={actions.dismissError} />
                    <Loading isVisible={!isReady && !isError} />
                    <View className="gap-3" onLayout={measure}>
                        {isShown ? toolbar : null}
                        {isShown ? body : null}
                    </View>
                </BookPage>
            </View>
            <AccountPanel accounts={accounts} />
            <DeleteAccountDialog accounts={accounts} actions={actions} />
        </View>
    )
}
