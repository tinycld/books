import { NewReportDialog } from '@tinycld/core/reports/components/hub/NewReportDialog'
import { Button, ButtonText } from '@tinycld/core/ui/button'
import { ScrollView, Text, View } from 'react-native'
import { BooksReportList } from '../../../components/reports/BooksReportList'
import { useBooksNewReport } from '../../../hooks/useBooksNewReport'
import { useBooksReportList } from '../../../hooks/useBooksReportList'
import { useFabClearanceStyle } from '../../../lib/fab-clearance'

function NewReportButton({ isVisible, onPress }: { isVisible: boolean; onPress: () => void }) {
    if (!isVisible) return null
    return (
        <Button size="sm" variant="outline" testID="books-reports-new" onPress={onPress}>
            <ButtonText>New report</ButtonText>
        </Button>
    )
}

/**
 * `reports`: the Books reports, inside Books. Core's report view opens this route
 * for Back when there is no history (a report opened from a link or after a reload), so
 * Back from a Books report always stays in Books.
 */
export default function BooksReportsScreen() {
    const list = useBooksReportList()
    const newReport = useBooksNewReport()
    // The phone New button floats over the scroller, so the last row needs room to clear it.
    const fabClearance = useFabClearanceStyle()
    return (
        <ScrollView
            testID="books-reports-screen"
            className="flex-1 bg-background"
            contentContainerClassName="gap-1 p-4"
            contentContainerStyle={fabClearance}
        >
            <View className="flex-row items-center justify-between gap-2 px-3 pb-2">
                <Text accessibilityRole="header" className="text-xl font-semibold text-foreground">
                    Reports
                </Text>
                <NewReportButton isVisible={newReport.canCreate} onPress={newReport.open} />
            </View>
            <BooksReportList
                isVisible
                scope="screen"
                reports={list.reports}
                isLoading={list.isLoading}
                isError={list.isError}
                onRetry={list.retry}
            />
            <NewReportDialog
                isOpen={newReport.isChoosing}
                sources={newReport.sources}
                onPick={newReport.pick}
                onClose={newReport.close}
            />
        </ScrollView>
    )
}
