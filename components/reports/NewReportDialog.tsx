// What a new report is about: one of the sources of books
import { openPage } from '@tinycld/core/client/lib/open-page'
import { useReportCatalog } from '@tinycld/core/client/reports/hooks/use-report-catalog'
import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import { Dialog } from '@tinycld/core/client/ui/dialog'
import { View } from 'react-native'
import { useBookHref } from '../../hooks/use-book'
import { isOfBooks } from '../../shared/report-groups'

// The list offers this dialog only when the sources are here, so it has no load and no error of its own
function Sources({ onClose }: { onClose: () => void }) {
    const { sources } = useReportCatalog()
    const href = useBookHref()
    const pick = (key: string) => {
        onClose()
        openPage(href(`reports/new?source=${key}`))
    }
    const rows = sources
        .filter(source => isOfBooks(source.key))
        .map(source => (
            <Button
                key={source.key}
                variant="outline"
                className="min-h-11"
                testID={`books-reports-new-source-${source.key}`}
                onPress={() => pick(source.key)}
            >
                <ButtonText>{source.label}</ButtonText>
            </Button>
        ))
    return <View className="gap-2">{rows}</View>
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
