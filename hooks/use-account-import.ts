// The import of a CSV file: choose it, map its columns, see the rows, and send the ready ones
import { type Connection, newId } from '@ferrobase/client'
import { useFerrobase } from '@ferrobase/client/react'
import { usePickFiles } from '@tinycld/core/client/file-viewer/use-pick-files'
import { errorToString } from '@tinycld/core/client/lib/errors'
import { log } from '@tinycld/core/client/lib/logger'
import { useForm, useWatch, zodResolver } from '@tinycld/core/client/ui/form'
import { useRef, useState } from 'react'
import type { Rpc } from '../ferrobase-rpc'
import { importChunks, ParentMissing, rowIds } from '../lib/account-import-chunks'
import { columnMapSchema } from '../lib/column-map-schema'
import { type CsvFile, readableCsv, readCsvText } from '../lib/csv-file'
import {
    autoMatchColumns,
    buildImportPreview,
    type ColumnMap,
    type ExistingAccount,
    type ImportField,
    type ImportRow,
    orderForInsert,
} from '../shared/account-import'
import { checkCsvLimits, MAX_IMPORT_ROWS } from '../shared/csv'
import { useBook } from './use-book'

type Step = 1 | 2 | 3 | 4

const NO_COLUMNS: ColumnMap = {
    number: null,
    name: null,
    type: null,
    detail_type: null,
    parent: null,
    description: null,
    inactive: null,
}

const READ_FAILED = 'This file could not be read. Choose a different file.'
const PICK_FAILED = 'The file could not be chosen. Try again.'
const ONE_FILE = 'Drop one file'
const ONLY_CSV = 'Only comma-separated (CSV) files are supported'
const CSV_TYPES = ['text/csv', 'text/comma-separated-values', 'application/vnd.ms-excel']

// Browsers often report no type for a .csv file, so either the name or the type will do
const looksLikeCsv = (file: File) =>
    file.name.toLowerCase().endsWith('.csv') || CSV_TYPES.includes(file.type)

function dropProblem(files: File[]) {
    if (files.length > 1) return ONE_FILE
    const [file] = files
    return file && !looksLikeCsv(file) ? ONLY_CSV : null
}

interface ImportRun {
    idOf: ReturnType<typeof rowIds>
    saved: Set<string>
    skipped: number
}

interface Failure {
    line: number
    name: string
    message: string
}

export function useAccountImport(existing: ExistingAccount[]) {
    const book = useBook()
    const connection = useFerrobase().connection as Connection<Rpc>
    const { pickFiles } = usePickFiles()
    const [step, setStep] = useState<Step>(1)
    const [fileError, setFileError] = useState<string | null>(null)
    const [parsed, setParsed] = useState<{ header: string[]; rows: string[][] } | null>(null)
    const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
    const [failure, setFailure] = useState<Failure | null>(null)
    const [result, setResult] = useState<{ created: number; skipped: number } | null>(null)
    // The preview of a run. The rows that it creates turn to "Skipped" in a new preview
    const [frozen, setFrozen] = useState<ImportRow[] | null>(null)
    // Two presses in one tick see the same state, so refs
    const inFlight = useRef(false)
    const chosen = useRef(0)
    // The runs of one file with one mapping: the ids of its rows, the ids of the accounts that its calls saved, and
    // the count of the rows that its first preview skipped
    const run = useRef<ImportRun | null>(null)

    const mapForm = useForm<ColumnMap>({
        resolver: zodResolver(columnMapSchema),
        defaultValues: NO_COLUMNS,
    })
    const columnMap: ColumnMap = { ...NO_COLUMNS, ...useWatch({ control: mapForm.control }) }

    const preview =
        frozen ??
        (step === 3 && parsed ? buildImportPreview({ rows: parsed.rows, columnMap, existing }) : [])

    const chooseFile = async (file: CsvFile) => {
        chosen.current += 1
        const mine = chosen.current
        setFileError(null)
        const tooBig = checkCsvLimits(file.size, 0)
        if (tooBig) {
            setFileError(tooBig)
            return
        }
        let text: string
        try {
            text = await readCsvText(file)
        } catch (error) {
            log.error('books.import', error)
            if (mine === chosen.current) setFileError(READ_FAILED)
            return
        }
        // A slower, earlier read must not replace the file chosen after it
        if (mine !== chosen.current) return
        const outcome = readableCsv(text)
        if (typeof outcome === 'string') {
            setFileError(outcome)
            return
        }
        run.current = null
        setParsed(outcome)
        mapForm.reset(autoMatchColumns(outcome.header))
        setStep(2)
    }

    const pick = async () => {
        setFileError(null)
        try {
            const [picked] = await pickFiles({
                sources: ['documents'],
                multiple: false,
                mimeTypes: CSV_TYPES,
            })
            if (picked) await chooseFile(picked)
        } catch (error) {
            log.error('books.import', error)
            setFileError(PICK_FAILED)
        }
    }

    const drop = (files: File[]) => {
        const problem = dropProblem(files)
        setFileError(problem)
        const [file] = files
        if (!problem && file) {
            void chooseFile({ name: file.name, size: file.size, type: file.type, file })
        }
    }

    const setColumn = (field: ImportField, index: number | null) => {
        mapForm.setValue(field, index, { shouldDirty: true })
        if (index !== null) mapForm.clearErrors(field)
    }

    const clearRun = () => {
        setProgress(null)
        setFailure(null)
    }

    const goToPreview = mapForm.handleSubmit(() => {
        clearRun()
        setStep(3)
    })

    const goToMap = () => {
        run.current = null
        clearRun()
        setStep(2)
    }

    const reset = () => {
        chosen.current += 1
        run.current = null
        mapForm.reset(NO_COLUMNS)
        setParsed(null)
        setFileError(null)
        setResult(null)
        clearRun()
        setStep(1)
    }

    // Each call saves all of its rows or none. The preview of a second run skips the rows of the calls before
    const send = async (rows: ImportRow[], { idOf, saved, skipped }: ImportRun) => {
        const chunks = importChunks(orderForInsert(rows), existing, idOf, MAX_IMPORT_ROWS)
        const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0)
        let done = 0
        setProgress({ done, total })
        for (const chunk of chunks) {
            const { problems } = await connection.call('books.importAccounts', {
                book: book.id,
                rows: chunk.map(each => each.account),
            })
            const [problem] = problems
            if (problem) {
                const row = chunk[problem.row]
                setFailure({
                    line: row?.line ?? 0,
                    name: row?.account.name ?? '',
                    message: problem.message,
                })
                return
            }
            done += chunk.length
            // A set: a call after a lost answer counts its rows one time
            for (const { account } of chunk) saved.add(account.id)
            setProgress({ done, total })
        }
        setResult({ created: saved.size, skipped })
        run.current = null
        setStep(4)
    }

    const runImport = async () => {
        if (inFlight.current || step !== 3) return
        if (!preview.some(row => row.status === 'ready')) return
        inFlight.current = true
        run.current ??= {
            idOf: rowIds(newId),
            saved: new Set(),
            skipped: preview.filter(row => row.status === 'skipped').length,
        }
        setFrozen(preview)
        setFailure(null)
        try {
            await send(preview, run.current)
        } catch (error) {
            log.error('books.import', error)
            const row = error instanceof ParentMissing ? error.row : undefined
            setFailure({
                line: row?.line ?? 0,
                name: row?.name ?? '',
                message: errorToString(error),
            })
        } finally {
            inFlight.current = false
            setFrozen(null)
        }
    }

    return {
        step,
        fileError,
        header: parsed?.header ?? [],
        columnMap,
        setColumn,
        mapForm,
        isRunning: frozen !== null,
        preview,
        readyCount: preview.filter(row => row.status === 'ready').length,
        pick: () => void pick(),
        drop,
        goToMap,
        goToPreview: () => void goToPreview(),
        runImport: () => void runImport(),
        progress,
        failure,
        result,
        reset,
    }
}

export type AccountImport = ReturnType<typeof useAccountImport>
