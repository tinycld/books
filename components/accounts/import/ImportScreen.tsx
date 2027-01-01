// The import of accounts from a CSV file, in three steps and a summary
import { LoadingState } from '@tinycld/core/client/components/LoadingState'
import { openPage } from '@tinycld/core/client/lib/open-page'
import { type ScopeOwner, useShortcutScope } from '@tinycld/core/client/lib/shortcuts'
import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import type { ReactNode } from 'react'
import { Text, View } from 'react-native'
import { type AccountImport, useAccountImport } from '../../../hooks/use-account-import'
import { useAccounts } from '../../../hooks/use-accounts'
import { useBookHref } from '../../../hooks/use-book'
import { useBookAccess } from '../../../hooks/use-book-access'
import { BookPage } from '../../book/BookPage'
import { KEYS, KeyButton } from './ImportKeys'
import { MapStep } from './MapStep'
import { PreviewStep } from './PreviewStep'
import { UploadStep } from './UploadStep'

const TITLE = 'Import accounts'
const STEPS = ['Upload', 'Map columns', 'Import']

function Steps({ step }: { step: number }) {
    const items = STEPS.map((label, index) => {
        const isCurrent = step === index + 1
        const tone = isCurrent ? 'font-semibold text-foreground' : 'text-muted-foreground'
        return (
            <Text
                key={label}
                accessibilityLabel={`Step ${index + 1}: ${label}`}
                aria-current={isCurrent ? 'step' : undefined}
                className={`text-sm ${tone}`}
            >
                {`${index + 1}. ${label}`}
            </Text>
        )
    })
    return <View className="flex-row flex-wrap gap-4">{items}</View>
}

interface SummaryProps {
    state: AccountImport
    scope: ScopeOwner
    onDone: () => void
}

function Summary({ state, scope, onDone }: SummaryProps) {
    return (
        <View className="items-start gap-2">
            <Text className="text-base font-semibold text-foreground">Import complete</Text>
            <Text className="text-sm text-foreground">{`${state.result?.created ?? 0} created`}</Text>
            <Text className="text-sm text-foreground">{`${state.result?.skipped ?? 0} skipped`}</Text>
            <KeyButton
                label="Chart of Accounts"
                testID="account-import-done"
                shortcut={KEYS.next}
                scope={scope}
                onPress={onDone}
            />
        </View>
    )
}

// The state of the import is above the page, which changes its frame for the preview
function Wizard() {
    const { accounts } = useAccounts()
    const state = useAccountImport(accounts)
    const href = useBookHref()
    const scope = useShortcutScope('list')
    const back = () => openPage(href('accounts'))
    const bodies = {
        1: <UploadStep state={state} scope={scope} onCancel={back} />,
        2: <MapStep state={state} scope={scope} />,
        3: <PreviewStep state={state} scope={scope} />,
        4: <Summary state={state} scope={scope} onDone={back} />,
    }
    const isPreview = state.step === 3
    const frame = isPreview ? 'min-h-0 flex-1' : ''
    return (
        <BookPage title={TITLE} isFixed={isPreview}>
            <View className={`w-full max-w-3xl gap-4 ${frame}`}>
                <Steps step={state.step} />
                {bodies[state.step]}
            </View>
        </BookPage>
    )
}

function LoadError({ onRetry }: { onRetry: () => void }) {
    return (
        <View testID="account-import-error" className="items-start gap-2">
            <Text role="alert" className="text-sm text-danger">
                Could not load accounts
            </Text>
            <Button variant="outline" size="sm" testID="account-import-retry" onPress={onRetry}>
                <ButtonText>Retry</ButtonText>
            </Button>
        </View>
    )
}

function NoAccess() {
    return (
        <Text role="alert" className="text-sm text-foreground">
            You need bookkeeper access
        </Text>
    )
}

export function ImportScreen() {
    const { isReady, isError, retry } = useAccounts()
    const access = useBookAccess()
    let notice: ReactNode = null
    if (!access.canWrite) notice = <NoAccess />
    if (!isReady || access.isLoading) notice = <LoadingState />
    if (isError) notice = <LoadError onRetry={retry} />
    if (notice === null) return <Wizard />
    return <BookPage title={TITLE}>{notice}</BookPage>
}
