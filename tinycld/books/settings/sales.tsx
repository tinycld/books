import { BookScope } from '../components/book/BookScope'
import { SectionPanelScreen } from '../components/settings/SectionPanel'

export default function SalesSettingsPanel() {
    return (
        <BookScope>
            <SectionPanelScreen section="sales" />
        </BookScope>
    )
}
