import { BookScope } from '../components/book/BookScope'
import { SectionPanelScreen } from '../components/settings/SectionPanel'

export default function CompanySettingsPanel() {
    return (
        <BookScope>
            <SectionPanelScreen section="company" />
        </BookScope>
    )
}
