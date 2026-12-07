import { BookScope } from '../components/book/BookScope'
import { SectionPanelScreen } from '../components/settings/SectionPanel'

export default function NumberingSettingsPanel() {
    return (
        <BookScope>
            <SectionPanelScreen section="numbering" />
        </BookScope>
    )
}
