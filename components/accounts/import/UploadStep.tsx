import { DropZone } from '@tinycld/core/client/components/DropZone'
import { useMutation } from '@tinycld/core/client/lib/mutations'
import type { ScopeOwner } from '@tinycld/core/client/lib/shortcuts'
import { One } from 'one'
import { Text, View } from 'react-native'
import type { AccountImport } from '../../../hooks/use-account-import'
import { importExampleCsv } from '../../../shared/account-import'
import { KEYS, KeyButton } from './ImportKeys'

function copyLabel(isSuccess: boolean, isError: boolean) {
    if (isSuccess) return 'Copied'
    return isError ? 'Could not copy' : 'Copy example'
}

// A page with no HTTPS has no clipboard, and the call then gives `false`
async function copyExample() {
    if (!(await One.Clipboard.setString(importExampleCsv))) {
        throw new Error('the clipboard did not take the example')
    }
}

function useCopyExample() {
    const copy = useMutation({ mutationFn: copyExample })
    return {
        copy: () => copy.mutate(),
        label: copyLabel(copy.isSuccess, copy.isError),
    }
}

function FileError({ message }: { message: string | null }) {
    if (!message) return null
    return (
        <Text role="alert" className="text-sm text-danger">
            {message}
        </Text>
    )
}

interface UploadStepProps {
    state: AccountImport
    scope: ScopeOwner
    onCancel: () => void
}

export function UploadStep({ state, scope, onCancel }: UploadStepProps) {
    const example = useCopyExample()
    const lines = importExampleCsv.split('\n').map(line => (
        <Text key={line} className="font-mono text-xs text-foreground">
            {line}
        </Text>
    ))
    return (
        <View className="gap-3">
            <DropZone
                onDrop={state.drop}
                isEnabled
                label="Drop the CSV file to import"
                testID="account-import-drop"
            >
                <View className="items-center gap-2 rounded-xl border border-dashed border-border p-6">
                    <Text className="text-sm text-foreground">
                        Drag a CSV file here, or choose one
                    </Text>
                    <KeyButton
                        label="Choose file"
                        shortcut={KEYS.choose}
                        scope={scope}
                        onPress={state.pick}
                    />
                </View>
            </DropZone>
            <FileError message={state.fileError} />
            <Text className="text-xs text-muted-foreground">
                One file, a header row is required, UTF-8. Up to 2000 rows and 1 MB.
            </Text>
            <Text className="text-xs text-muted-foreground">
                Imported balances are not supported.
            </Text>
            <View className="flex-row items-center justify-between">
                <Text className="text-sm font-semibold text-foreground">Example</Text>
                <KeyButton
                    label={example.label}
                    variant="outline"
                    testID="account-import-copy-example"
                    shortcut={KEYS.copy}
                    scope={scope}
                    onPress={example.copy}
                />
            </View>
            <View className="rounded-md bg-muted p-3">{lines}</View>
            <View className="flex-row justify-end">
                <KeyButton
                    label="Cancel"
                    variant="outline"
                    shortcut={KEYS.cancel}
                    scope={scope}
                    onPress={onCancel}
                />
            </View>
        </View>
    )
}
