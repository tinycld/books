import {
    and,
    type Collection,
    coalesce,
    count,
    eq,
    type InitialQueryBuilder,
    max,
    sum,
    type UtilsRecord,
} from '@tanstack/db'
import { materialize } from 'pbtsdb'
import type {
    BooksAccountBalances,
    BooksAccounts,
    BooksBankConnections,
    BooksBankFiles,
    BooksBankTransactions,
    BooksReconciliations,
} from '../types'
import { compareNumbers, compareText } from './account-tree'
import { inBook } from './book-query'

// One row per connection. The balance side and the waiting-files side are each
// aggregated to one row per account / connection, so neither left join can duplicate a
// connection; a connection with no balance rows gets 0 and 0, and one with no waiting
// file gets a count of 0. The account is an inner join, not materialize(), because the
// strip sorts by the account. The strip is in chart order, the order of
// compareNumberThenName then compareId (lib/account-tree.ts), so the sort keys reuse its
// compares instead of the default string sort, which would put a number-less account
// first and '10500' before '900': number-less last (false sorts before true), numbers
// numerically, names without case, then id by code unit. The for-review side is grouped
// to one row per connection too, so a connection with many transactions stays one row and
// one with none gets a count of 0. It loads every for-review transaction of every
// connection: each card and the For review tab show the count (for-review decision 4).
// The account's reconciliation in progress comes through materialize() with findOne, so an
// account with several reconciliations stays one row; the More menu's Reconcile reads it
// with the account's inactive flag (reconcileButtonVisible).
// The key and insert-input type parameters follow accountsWithBalances
// (lib/accounts-query.ts): a pbtsdb collection omits server-stamped fields on insert, a
// plain collection does not; the query reads rows only.
export function bankConnectionsQuery<
    CK extends string | number,
    AK extends string | number,
    BK extends string | number,
    FK extends string | number,
    TK extends string | number,
    CI extends object,
    AI extends object,
    BI extends object,
    FI extends object,
    TI extends object,
    RK extends string | number,
    RI extends object,
>(
    connections: Collection<BooksBankConnections, CK, UtilsRecord, never, CI>,
    accounts: Collection<BooksAccounts, AK, UtilsRecord, never, AI>,
    balances: Collection<BooksAccountBalances, BK, UtilsRecord, never, BI>,
    files: Collection<BooksBankFiles, FK, UtilsRecord, never, FI>,
    transactions: Collection<BooksBankTransactions, TK, UtilsRecord, never, TI>,
    reconciliations: Collection<BooksReconciliations, RK, UtilsRecord, never, RI>,
    bookId: string
) {
    return (query: InitialQueryBuilder) => {
        const totals = query
            .from({ balance: balances })
            .where(({ balance }) => inBook(balance.book, bookId))
            .groupBy(({ balance }) => balance.account)
            .select(({ balance }) => ({
                account: balance.account,
                debit_total: sum(balance.debit_total),
                credit_total: sum(balance.credit_total),
            }))
        const waiting = query
            .from({ file: files })
            .where(({ file }) => and(eq(file.status, 'uploaded'), inBook(file.book, bookId)))
            .groupBy(({ file }) => file.connection)
            .select(({ file }) => ({
                connection: file.connection,
                count: count(file.id),
                last: max(file.created),
            }))
        const review = query
            .from({ txn: transactions })
            .where(({ txn }) => and(eq(txn.status, 'for_review'), inBook(txn.book, bookId)))
            .groupBy(({ txn }) => txn.connection)
            .select(({ txn }) => ({ connection: txn.connection, count: count(txn.id) }))
        return query
            .from({ connection: connections })
            .where(({ connection }) => inBook(connection.book, bookId))
            .innerJoin({ account: accounts }, ({ connection, account }) =>
                eq(connection.account, account.id)
            )
            .where(({ account }) => inBook(account.book, bookId))
            .leftJoin({ total: totals }, ({ account, total }) => eq(account.id, total.account))
            .leftJoin({ files: waiting }, ({ connection, files }) =>
                eq(connection.id, files.connection)
            )
            .leftJoin({ review }, ({ connection, review }) => eq(connection.id, review.connection))
            .orderBy(({ account }) => eq(account.number, ''))
            .orderBy(({ account }) => account.number, {
                stringSort: 'custom',
                compare: compareNumbers,
            })
            .orderBy(({ account }) => account.name, { stringSort: 'custom', compare: compareText })
            .orderBy(({ account }) => account.id, { stringSort: 'lexical' })
            .select(({ connection, account, total, files, review }) => ({
                id: connection.id,
                account: connection.account,
                accountName: account.name,
                accountNumber: account.number,
                accountType: account.type,
                accountInactive: account.inactive,
                inProgress: materialize(
                    query
                        .from({ r: reconciliations })
                        .where(({ r }) =>
                            and(
                                eq(r.account, account.id),
                                eq(r.status, 'in_progress'),
                                inBook(r.book, bookId)
                            )
                        )
                        .select(({ r }) => ({ id: r.id }))
                        .findOne()
                ),
                institution: connection.institution,
                accountMask: connection.account_mask,
                debitTotal: coalesce(total?.debit_total, 0),
                creditTotal: coalesce(total?.credit_total, 0),
                waitingCount: coalesce(files?.count, 0),
                lastUploadAt: files?.last,
                reviewCount: coalesce(review?.count, 0),
            }))
    }
}
