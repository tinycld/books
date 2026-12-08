import { BookPanelScope } from '../components/settings/BookPanelScope'
import { SectionPanelScreen } from '../components/settings/SectionPanel'

export default function PurchasesSettingsPanel() {
    return (
        <BookPanelScope>
            <SectionPanelScreen section="purchases" />
        </BookPanelScope>
    )
}
