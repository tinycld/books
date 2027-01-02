// `guard` first: a guard is there before the server code reads a setting while it loads
import './access/guard'
// The live check of a write comes before the other `before` hooks
import './access/live'
import './masters/live'
import './limits'
// The ledger: first the live check of a write, then the chart of accounts, then the drafts of the journal
import './ledger/live'
import './ledger/accounts'
import './ledger/drafts'
import './ledger/jobs'
// Customers, vendors, products and sales tax
import './masters'
import './access/bind'
import './access/overrides'
import './access/sequence-guard'
// After the live check, which answers a person who is no admin
import './access/guests'
import './access/offboard'
import './rpc'
import './reports'
// After each other `beforeCommit` hook that writes a record
import './audit'

export { unguardedCollections } from './access/guard'
