package books

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"slices"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// transfer_account_types.json is the one list of account types a transfer may
// move money between. The client mirrors it in tinycld/books/lib/transfer.ts
// (tests/transfer.test.ts compares the two).
//
//go:embed transfer_account_types.json
var transferAccountTypesJSON []byte

var transferAccountTypes = mustParseTransferAccountTypes(transferAccountTypesJSON)

const (
	docTypeJournal  = "journal"
	docTypeTransfer = "transfer"
)

// msgNotTransferAccount refuses an account of a type a transfer may not use:
// the line number, then the account's name. checkTransfer numbers the journal
// lines; a bank categorization numbers its form's lines (bank_categorize.go).
const msgNotTransferAccount = "Line %d: %s cannot be used in a transfer. Choose a bank, credit card, asset, liability or equity account."

func mustParseTransferAccountTypes(raw []byte) []string {
	var out []string
	if err := json.Unmarshal(raw, &out); err != nil {
		panic("books: transfer_account_types.json: " + err.Error())
	}
	return out
}

func isTransferAccountType(key string) bool {
	return slices.Contains(transferAccountTypes, key)
}

// entryNouns is the one place an entry's words follow its document type, so
// refusals (entryName), the audit log (entryLabel) and search (entryHitTitle)
// cannot drift apart when another type is added.
func entryNouns(docType string) (noun, this, draft string) {
	switch docType {
	case docTypeTransfer:
		return "Transfer", "This transfer", "Draft transfer"
	case docTypeInvoice:
		return "Invoice", "This invoice", "Draft invoice"
	case docTypeSalesReceipt:
		return "Sales receipt", "This sales receipt", "Draft sales receipt"
	case docTypeCreditMemo:
		return "Credit memo", "This credit memo", "Draft credit memo"
	case docTypeRefundReceipt:
		return "Refund receipt", "This refund receipt", "Draft refund receipt"
	case docTypeBill:
		return "Bill", "This bill", "Draft bill"
	case docTypeExpense:
		return "Expense", "This expense", "Draft expense"
	case docTypeVendorCredit:
		return "Vendor credit", "This vendor credit", "Draft vendor credit"
	case docTypePayment:
		return "Payment", "This payment", "Draft payment"
	case docTypeVendorRefund:
		return "Vendor refund", "This vendor refund", "Draft vendor refund"
	case docTypeDeposit:
		return "Deposit", "This deposit", "Draft deposit"
	case docTypeInventoryAdjustment:
		return "Inventory adjustment", "This inventory adjustment", "Draft inventory adjustment"
	case docTypeBillPayment:
		// A bill payment has no draft: it is created posted (bill_payments.go).
		return "Bill payment", "This bill payment", "Bill payment"
	case docTypeWriteOff:
		// A write-off has no draft: it is created posted (write_offs.go).
		return "Write-off", "This write-off", "Write-off"
	case docTypeEstimate:
		// An estimate has no draft: it is numbered when it is created.
		return "Estimate", "This estimate", "Estimate"
	case docTypePurchaseOrder:
		// A purchase order has no draft: it is numbered when it is created.
		return "Purchase order", "This purchase order", "Purchase order"
	}
	return "Journal entry", "This journal entry", "Draft journal entry"
}

// checkTransfer holds a transfer to its shape: money leaves one balance-sheet
// account (line 1, a credit) and enters another (line 2, a debit). It runs
// after validateLines, so the lines already balance, each has one side, and
// each account exists and is active; entryLines sorts by position, so line 1
// is From.
func checkTransfer(tx core.App, entry *core.Record, lines []*core.Record) error {
	if len(lines) != 2 {
		return refuse("A transfer has two lines: the account the money comes from and the account it goes to.")
	}
	if lines[0].GetInt("credit") == 0 {
		return refuse("Line 1: a transfer moves money out of this account, so it takes a credit.")
	}
	// validateLines makes this unreachable for two balanced lines whose line 1
	// is a credit; it stays as a guard should that check ever change.
	if lines[1].GetInt("debit") == 0 {
		return refuse("Line 2: a transfer moves money into this account, so it takes a debit.")
	}
	if lines[0].GetString("account") == lines[1].GetString("account") {
		return refuse("Line 2: choose an account other than the one the money comes from.")
	}
	for i, line := range lines {
		n := i + 1
		account, err := tx.FindRecordById("books_accounts", line.GetString("account"))
		if err != nil {
			return fmt.Errorf("books: read the account of line %d: %w", n, err)
		}
		if !isTransferAccountType(account.GetString("type")) {
			return refuse(msgNotTransferAccount, n, account.GetString("name"))
		}
	}
	if entry.GetString("auto_reverse_on") != "" {
		return refuse("A transfer cannot reverse automatically.")
	}
	return nil
}
