// A chosen CSV file: its text, and why it cannot be used
import type { PickedFile } from '@tinycld/core/client/file-viewer/picked-file'
import { One } from 'one'
import { checkCsvLimits, parseCsv } from '../shared/csv'

export type CsvFile = PickedFile

const ONLY_COMMA =
    'Only comma-separated (CSV) files are supported. Save the file with commas between columns.'
const NEEDS_DATA = 'The file needs a header row and at least one data row.'

// A file of the browser on web, a file on the disk on native
export async function readCsvText({ file }: CsvFile): Promise<string> {
    if ('uri' in file) return new One.FileSystem.File(file.uri).text()
    return file.text()
}

/** The header and the rows, or the reason to refuse the file. */
export function readableCsv(text: string) {
    // The size of the text too: a picker can report no size
    const tooBig = checkCsvLimits(new TextEncoder().encode(text).length, 0)
    if (tooBig) return tooBig
    const { header, rows, error } = parseCsv(text)
    if (error) return error
    // A semicolon or tab file parses as one wide column, so the header gives it away
    if (header.length === 1 && /[;\t]/.test(header[0] ?? '')) return ONLY_COMMA
    if (rows.length === 0) return NEEDS_DATA
    return checkCsvLimits(undefined, rows.length) ?? { header, rows }
}
