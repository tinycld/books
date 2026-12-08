import {
    and,
    type Collection,
    eq,
    gte,
    type InitialQueryBuilder,
    inArray,
    lt,
    lte,
    sum,
    type UtilsRecord,
} from '@tanstack/db'
import { materialize } from 'pbtsdb'
import type {
    BooksAccountBalances,
    BooksAccounts,
    BooksCustomers,
    BooksJournalEntries,
    BooksJournalLines,
    BooksReconcileLines,
    BooksReconciliations,
    BooksVendors,
} from '../types'
import { inBook } from './book-query'
import { monthStartOf, periodOf, type RegisterRange } from './register-range'

// The insert-input parameters are generic because a pbtsdb collection omits server-stamped
// fields on insert while a plain collection does not; the queries read rows only.
type Rows<T extends object, I extends object> = Collection<
    T,
    string | number,
    UtilsRecord,
    never,
    I
>

export type RegisterParties<CI extends object, VI extends object> = {
    customers: Rows<BooksCustomers, CI>
    vendors: Rows<BooksVendors, VI>
}

// The entry comes through materialize, so the lines side always drives the query
// and a missing entry cannot drop a line. Each entry line materializes its customer's
// and vendor's display name (the entry drawer's Name). The line's `books_reconcile_lines` row
// (its id is the line id) gives the Status word: a line on an account that cannot be
// reconciled has none. That row materializes the statement day of the reconciliation it
// names (the entry drawer's "Statement of"); absent for a row with no reconciliation or
// while the reconciliation is not loaded.
export function registerLinesQuery<
    LI extends object,
    EI extends object,
    CI extends object,
    VI extends object,
    RI extends object,
    SI extends object,
>(
    lines: Rows<BooksJournalLines, LI>,
    entries: Rows<BooksJournalEntries, EI>,
    accountId: string,
    range: RegisterRange,
    parties: RegisterParties<CI, VI>,
    reconcileLines: Rows<BooksReconcileLines, RI>,
    reconciliations: Rows<BooksReconciliations, SI>,
    bookId: string
) {
    return (query: InitialQueryBuilder) =>
        query
            .from({ line: lines })
            .where(({ line }) =>
                and(
                    eq(line.account, accountId),
                    eq(line.posted, true),
                    gte(line.date, monthStartOf(range.start)),
                    lte(line.date, range.end),
                    inBook(line.book, bookId)
                )
            )
            .select(({ line }) => ({
                ...line,
                entryRecord: materialize(
                    query
                        .from({ e: entries })
                        .where(({ e }) => and(eq(e.id, line.entry), inBook(e.book, bookId)))
                        .findOne()
                ),
                entryLines: materialize(
                    query
                        .from({ l: lines })
                        .where(({ l }) => and(eq(l.entry, line.entry), inBook(l.book, bookId)))
                        .select(({ l }) => ({
                            ...l,
                            customerRow: materialize(
                                query
                                    .from({ c: parties.customers })
                                    .where(({ c }) =>
                                        and(eq(c.id, l.customer), inBook(c.book, bookId))
                                    )
                                    .select(({ c }) => ({ display_name: c.display_name }))
                                    .findOne()
                            ),
                            vendorRow: materialize(
                                query
                                    .from({ v: parties.vendors })
                                    .where(({ v }) =>
                                        and(eq(v.id, l.vendor), inBook(v.book, bookId))
                                    )
                                    .select(({ v }) => ({ display_name: v.display_name }))
                                    .findOne()
                            ),
                        }))
                ),
                reconcileRow: materialize(
                    query
                        .from({ r: reconcileLines })
                        .where(({ r }) => and(eq(r.id, line.id), inBook(r.book, bookId)))
                        .select(({ r }) => ({
                            id: r.id,
                            reconciliation: r.reconciliation,
                            finished: r.finished,
                            bank_matched: r.bank_matched,
                            statement: materialize(
                                query
                                    .from({ s: reconciliations })
                                    .where(({ s }) =>
                                        and(eq(s.id, r.reconciliation), inBook(s.book, bookId))
                                    )
                                    .select(({ s }) => ({ statement_date: s.statement_date }))
                                    .findOne()
                            ),
                        }))
                        .findOne()
                ),
            }))
}

export function openingTotalsQuery<BI extends object>(
    balances: Rows<BooksAccountBalances, BI>,
    accountId: string,
    range: RegisterRange,
    bookId: string
) {
    return (query: InitialQueryBuilder) =>
        query
            .from({ balance: balances })
            .where(({ balance }) =>
                and(
                    eq(balance.account, accountId),
                    lt(balance.period, periodOf(range.start)),
                    inBook(balance.book, bookId)
                )
            )
            .groupBy(({ balance }) => balance.account)
            .select(({ balance }) => ({
                account: balance.account,
                debit_total: sum(balance.debit_total),
                credit_total: sum(balance.credit_total),
            }))
}

export function reversalOriginsQuery<EI extends object>(
    entries: Rows<BooksJournalEntries, EI>,
    ids: readonly string[],
    bookId: string
) {
    return (query: InitialQueryBuilder) =>
        query
            .from({ e: entries })
            .where(({ e }) => and(inArray(e.id, [...ids]), inBook(e.book, bookId)))
            .select(({ e }) => ({ id: e.id, number: e.number }))
}

export function subAccountQuery<AI extends object>(
    accounts: Rows<BooksAccounts, AI>,
    accountId: string,
    bookId: string
) {
    return (query: InitialQueryBuilder) =>
        query
            .from({ account: accounts })
            .where(({ account }) =>
                and(eq(account.parent, accountId), inBook(account.book, bookId))
            )
            .orderBy(({ account }) => account.id)
            .select(({ account }) => ({ id: account.id }))
            .limit(1)
}

export function anyActivityQuery<BI extends object>(
    balances: Rows<BooksAccountBalances, BI>,
    accountId: string,
    bookId: string
) {
    return (query: InitialQueryBuilder) =>
        query
            .from({ balance: balances })
            .where(({ balance }) =>
                and(eq(balance.account, accountId), inBook(balance.book, bookId))
            )
            .orderBy(({ balance }) => balance.id)
            .select(({ balance }) => ({ account: balance.account }))
            .limit(1)
}
