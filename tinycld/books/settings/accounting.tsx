import { BookPanelScope } from '../components/settings/BookPanelScope'
import { SectionPanelScreen } from '../components/settings/SectionPanel'

export default function AccountingSettingsPanel() {
    return (
        <BookPanelScope>
            <SectionPanelScreen section="accounting" />
        </BookPanelScope>
    )
}
