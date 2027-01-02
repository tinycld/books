// The nodes of a definition of a report, so that a definition reads close to its JSON

/** One node of a formula, as core's definition holds it. */
export type Node = Readonly<Record<string, unknown>>

/** Links, then the field. */
export const path = (...names: string[]) =>
    names.map((name, at) => (at < names.length - 1 ? { link: name } : { field: name }))

export const fld = (...names: string[]): Node => ({ path: path(...names) })

export const link = (name: string): Node => ({ path: [{ link: name }] })

export const op = (name: string, ...args: Node[]): Node => ({ op: name, args })

export const lit = (value: unknown): Node => ({ value })

export const prm = (id: string): Node => ({ param: id })

/** The first (`from`) or the last (`to`) day of a param of a range of days. */
export const bound = (param: string, side: 'from' | 'to'): Node => ({ param, bound: side })

export const col = (id: string): Node => ({ col: id })

/** A field of the record of a group: links to one record, then the field. */
export const rec = (group: string, ...names: string[]): Node => ({
    record: group,
    path: path(...names),
})

/** The row of the report, from inside a lookup. */
export const outer = (...names: string[]): Node => ({ outer: path(...names) })

/** `value` of the rows of `source` that pass each term of `where`, picked as `pick` says. */
export const lookup = (source: string, pick: string, value: Node, ...where: Node[]): Node => ({
    op: 'lookup',
    source,
    where: where.length === 1 ? where[0] : op('and', ...where),
    value,
    pick,
})

/** As `lookup` with the sum, and 0 with no row. */
export const sumOf = (source: string, value: Node, ...where: Node[]): Node =>
    op('coalesce', lookup(source, 'sum', value, ...where), lit(0))
