// The import of accounts from a CSV file, in three steps and a summary
import { LoadingState } from '@tinycld/core/client/components/LoadingState'
import { openPage } from '@tinycld/core/client/lib/open-page'
import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import { Text, View } from 'react-native'
import { type AccountImport, useAccountImport } from '../../../hooks/use-account-import'
import { useAccounts } from '../../../hooks/use-accounts'
import { useBookHref } from '../../../hooks/use-book'
import { useBookAccess } from '../../../hooks/use-book-access'
import { BookPage } from '../../book/BookPage'
import { MapStep } from './MapStep'
import { PreviewStep } from './PreviewStep'
import { UploadStep } from './UploadStep'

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

function Summary({ state, onDone }: { state: AccountImport; onDone: () => void }) {
    return (
        <View className="items-start gap-2">
            <Text className="text-base font-semibold text-foreground">Import complete</Text>
            <Text className="text-sm text-foreground">{`${state.result?.created ?? 0} created`}</Text>
            <Text className="text-sm text-foreground">{`${state.result?.skipped ?? 0} skipped`}</Text>
            <Button size="sm" testID="account-import-done" onPress={onDone}>
                <ButtonText>Chart of Accounts</ButtonText>
            </Button>
        </View>
    )
}

function Wizard() {
    const { accounts } = useAccounts()
    const state = useAccountImport(accounts)
    const href = useBookHref()
    const back = () => openPage(href('accounts'))
    const bodies = {
        1: <UploadStep state={state} onCancel={back} />,
        2: <MapStep state={state} />,
        3: <PreviewStep state={state} />,
        4: <Summary state={state} onDone={back} />,
    }
    return (
        <View className="w-full max-w-3xl gap-4">
            <Steps step={state.step} />
            {bodies[state.step]}
        </View>
    )
}

function Content() {
    const { isReady, isError, retry } = useAccounts()
    const access = useBookAccess()
    if (isError) {
        return (
            <View testID="account-import-error" className="items-start gap-2">
                <Text role="alert" className="text-sm text-danger">
                    Could not load accounts
                </Text>
                <Button variant="outline" size="sm" testID="account-import-retry" onPress={retry}>
                    <ButtonText>Retry</ButtonText>
                </Button>
            </View>
        )
    }
    if (!isReady || access.isLoading) return <LoadingState />
    if (!access.canWrite) {
        return (
            <Text role="alert" className="text-sm text-foreground">
                You need bookkeeper access
            </Text>
        )
    }
    return <Wizard />
}

export function ImportScreen() {
    return (
        <BookPage title="Import accounts">
            <Content />
        </BookPage>
    )
}
