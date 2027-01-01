import { DropZone } from '@tinycld/core/client/components/DropZone'
import { useMutation } from '@tinycld/core/client/lib/mutations'
import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import { One } from 'one'
import { Text, View } from 'react-native'
import type { AccountImport } from '../../../hooks/use-account-import'
import { importExampleCsv } from '../../../shared/account-import'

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

export function UploadStep({ state, onCancel }: { state: AccountImport; onCancel: () => void }) {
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
                    <Button size="sm" onPress={state.pick}>
                        <ButtonText>Choose file</ButtonText>
                    </Button>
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
                <Button
                    variant="outline"
                    size="sm"
                    testID="account-import-copy-example"
                    onPress={example.copy}
                >
                    <ButtonText>{example.label}</ButtonText>
                </Button>
            </View>
            <View className="rounded-md bg-muted p-3">{lines}</View>
            <View className="flex-row justify-end">
                <Button variant="outline" size="sm" onPress={onCancel}>
                    <ButtonText>Cancel</ButtonText>
                </Button>
            </View>
        </View>
    )
}
