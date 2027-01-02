// What a new report is about: one of the sources of books
import { LoadingState } from '@tinycld/core/client/components/LoadingState'
import { openPage } from '@tinycld/core/client/lib/open-page'
import { useReportCatalog } from '@tinycld/core/client/reports/hooks/use-report-catalog'
import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import { Dialog } from '@tinycld/core/client/ui/dialog'
import { Text, View } from 'react-native'
import { useBookHref } from '../../hooks/use-book'

function CatalogError({ isVisible, onRetry }: { isVisible: boolean; onRetry: () => void }) {
    if (!isVisible) return null
    return (
        <View testID="books-reports-new-error" className="items-start gap-2">
            <Text role="alert" className="text-sm text-danger">
                Could not load the choices
            </Text>
            <Button variant="outline" size="sm" onPress={onRetry}>
                <ButtonText>Retry</ButtonText>
            </Button>
        </View>
    )
}

function Loading({ isVisible }: { isVisible: boolean }) {
    return isVisible ? <LoadingState /> : null
}

function Sources({ onClose }: { onClose: () => void }) {
    const { sources, isReady, isError, retry } = useReportCatalog()
    const href = useBookHref()
    const pick = (key: string) => {
        onClose()
        openPage(href(`reports/new?source=${key}`))
    }
    const rows = sources
        .filter(source => source.key.startsWith('books.'))
        .map(source => (
            <Button
                key={source.key}
                variant="outline"
                testID={`books-reports-new-source-${source.key}`}
                onPress={() => pick(source.key)}
            >
                <ButtonText>{source.label}</ButtonText>
            </Button>
        ))
    return (
        <View className="gap-2">
            <Loading isVisible={!isReady && !isError} />
            <CatalogError isVisible={isError} onRetry={retry} />
            {rows}
        </View>
    )
}

export function NewReportDialog({
    isVisible,
    onClose,
}: {
    isVisible: boolean
    onClose: () => void
}) {
    if (!isVisible) return null
    return (
        <Dialog isOpen onClose={onClose} title="New report" testID="books-reports-new-dialog">
            <Dialog.Body>
                <Sources onClose={onClose} />
            </Dialog.Body>
            <Dialog.Footer>
                <Dialog.CancelButton onPress={onClose} />
            </Dialog.Footer>
        </Dialog>
    )
}
