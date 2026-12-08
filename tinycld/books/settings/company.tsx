import { BookPanelScope } from '../components/settings/BookPanelScope'
import { SectionPanelScreen } from '../components/settings/SectionPanel'

export default function CompanySettingsPanel() {
    return (
        <BookPanelScope>
            <SectionPanelScreen section="company" />
        </BookPanelScope>
    )
}
