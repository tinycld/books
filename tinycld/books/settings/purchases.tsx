import { BookScope } from '../components/book/BookScope'
import { SectionPanelScreen } from '../components/settings/SectionPanel'

export default function PurchasesSettingsPanel() {
    return (
        <BookScope>
            <SectionPanelScreen section="purchases" />
        </BookScope>
    )
}
