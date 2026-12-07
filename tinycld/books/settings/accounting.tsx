import { BookScope } from '../components/book/BookScope'
import { SectionPanelScreen } from '../components/settings/SectionPanel'

export default function AccountingSettingsPanel() {
    return (
        <BookScope>
            <SectionPanelScreen section="accounting" />
        </BookScope>
    )
}
