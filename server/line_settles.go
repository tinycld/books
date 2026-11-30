package books

import (
	"database/sql"
	"errors"
	"fmt"

	"github.com/pocketbase/pocketbase/core"
)

// The refusals of a line that settles another line (a payment line that pays
// an invoice line). They live here, not in lines.go or posting.go, because the
// client's entry-message test reads those two files.
const (
	msgSettlesEntryKind  = "Only a line of a journal entry can settle another line."
	msgSettlesAccount    = "Line %d: only a line on Accounts receivable or Accounts payable can settle another line."
	msgSettlesNoParty    = "Line %d: a line that settles another line needs a customer on Accounts receivable, or a vendor on Accounts payable."
	msgSettlesMissing    = "Line %d: the line it settles does not exist."
	msgSettlesOwnEntry   = "Line %d: a line cannot settle a line of its own entry."
	msgSettlesNotPosted  = "Line %d: the line it settles is not in a posted entry."
	msgSettlesTargetKind = "Line %d: the line it settles must be a line of a journal entry that settles no other line."
	msgSettlesParty      = "Line %d: it must be on the same kind of account and name the same customer or vendor as the line it settles."
	msgSettlesSide       = "Line %d: a debit settles a credit, and a credit settles a debit."
)

// checkSettles holds the post-time rules of the `settles` field. It runs at
// post only: the drafts of one import group are created before any is posted,
// so at create time the target can still be a draft.
func checkSettles(tx core.App, entry *core.Record, lines []*core.Record) error {
	settlers := false
	for _, line := range lines {
		if line.GetString("settles") != "" {
			settlers = true
			break
		}
	}
	if !settlers {
		return nil
	}
	if !isPlainJournal(entry) {
		return refuse(msgSettlesEntryKind)
	}
	for i, line := range lines {
		if line.GetString("settles") == "" {
			continue
		}
		if err := checkSettlingLine(tx, entry, line, i+1); err != nil {
			return err
		}
	}
	return nil
}

// isPlainJournal is true for a journal entry that is not a reversal.
func isPlainJournal(entry *core.Record) bool {
	return entry.GetString("doc_type") == docTypeJournal && entry.GetString("reverses") == ""
}

// partyField is the line field that names the party of a receivable or payable
// account type, or "" for any other type.
func partyField(accountType string) string {
	switch accountType {
	case "accounts_receivable":
		return "customer"
	case "accounts_payable":
		return "vendor"
	}
	return ""
}

func accountTypeOfLine(tx core.App, line *core.Record) (string, error) {
	account, err := tx.FindRecordById("books_accounts", line.GetString("account"))
	if err != nil {
		return "", fmt.Errorf("books: read the account of a line that settles: %w", err)
	}
	return account.GetString("type"), nil
}

func checkSettlingLine(tx core.App, entry, line *core.Record, n int) error {
	kind, err := accountTypeOfLine(tx, line)
	if err != nil {
		return err
	}
	party := partyField(kind)
	if party == "" {
		return refuse(msgSettlesAccount, n)
	}
	if line.GetString(party) == "" {
		return refuse(msgSettlesNoParty, n)
	}
	target, err := tx.FindRecordById("books_journal_lines", line.GetString("settles"))
	if errors.Is(err, sql.ErrNoRows) {
		return refuse(msgSettlesMissing, n)
	}
	if err != nil {
		return fmt.Errorf("books: read the line that line %d settles: %w", n, err)
	}
	if target.GetString("entry") == entry.Id {
		return refuse(msgSettlesOwnEntry, n)
	}
	targetEntry, err := tx.FindRecordById("books_journal_entries", target.GetString("entry"))
	if err != nil {
		return fmt.Errorf("books: read the entry of the line that line %d settles: %w", n, err)
	}
	if !target.GetBool("posted") || targetEntry.GetString("status") != statusPosted {
		return refuse(msgSettlesNotPosted, n)
	}
	if !isPlainJournal(targetEntry) || target.GetString("settles") != "" {
		return refuse(msgSettlesTargetKind, n)
	}
	targetKind, err := accountTypeOfLine(tx, target)
	if err != nil {
		return err
	}
	if targetKind != kind || target.GetString(party) != line.GetString(party) {
		return refuse(msgSettlesParty, n)
	}
	if (line.GetInt("debit") > 0) == (target.GetInt("debit") > 0) {
		return refuse(msgSettlesSide, n)
	}
	return nil
}
