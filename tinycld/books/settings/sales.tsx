import { BookPanelScope } from '../components/settings/BookPanelScope'
import { SectionPanelScreen } from '../components/settings/SectionPanel'

export default function SalesSettingsPanel() {
    return (
        <BookPanelScope>
            <SectionPanelScreen section="sales" />
        </BookPanelScope>
    )
}
