import { z } from '@tinycld/core/client/ui/form'

const optionalColumn = z.number().nullable()

// Name and Type can start with no column, so the values stay `number | null` and the refinement makes them required
const requiredColumn = (message: string) =>
    optionalColumn.refine(column => column !== null, message)

export const columnMapSchema = z.object({
    number: optionalColumn,
    name: requiredColumn('Choose the column for Name'),
    type: requiredColumn('Choose the column for Type'),
    detail_type: optionalColumn,
    parent: optionalColumn,
    description: optionalColumn,
    inactive: optionalColumn,
})
