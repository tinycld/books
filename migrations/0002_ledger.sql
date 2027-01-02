-- ferrobase migration, format 1
-- up
CREATE TABLE "books_account_balances" (
    "id" TEXT PRIMARY KEY NOT NULL,
    "account" TEXT NOT NULL REFERENCES "books_accounts"("id") ON DELETE RESTRICT,
    "book" TEXT NOT NULL REFERENCES "books_books"("id") ON DELETE CASCADE,
    "credit_total" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_books_account_balances_credit_total" CHECK ("credit_total" BETWEEN -9007199254740991 AND 9007199254740991),
    "currency" TEXT,
    "debit_total" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_books_account_balances_debit_total" CHECK ("debit_total" BETWEEN -9007199254740991 AND 9007199254740991),
    "month_start" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "_version" INTEGER NOT NULL DEFAULT 1,
    "_seq" INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE UNIQUE INDEX "ix_books_account_balances:account,period" ON "books_account_balances" ("account", "period");
CREATE INDEX "ix_books_account_balances:book,period" ON "books_account_balances" ("book", "period");
CREATE INDEX "ix_books_account_balances:_seq" ON "books_account_balances" ("_seq");
CREATE TABLE "books_account_totals" (
    "id" TEXT PRIMARY KEY NOT NULL,
    "account" TEXT NOT NULL REFERENCES "books_accounts"("id") ON DELETE RESTRICT,
    "book" TEXT NOT NULL REFERENCES "books_books"("id") ON DELETE CASCADE,
    "credit_total" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_books_account_totals_credit_total" CHECK ("credit_total" BETWEEN -9007199254740991 AND 9007199254740991),
    "currency" TEXT,
    "debit_total" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_books_account_totals_debit_total" CHECK ("debit_total" BETWEEN -9007199254740991 AND 9007199254740991),
    "_version" INTEGER NOT NULL DEFAULT 1,
    "_seq" INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE UNIQUE INDEX "ix_books_account_totals:account" ON "books_account_totals" ("account");
CREATE INDEX "ix_books_account_totals:_seq" ON "books_account_totals" ("_seq");
CREATE TABLE "books_accounts" (
    "id" TEXT PRIMARY KEY NOT NULL,
    "book" TEXT NOT NULL REFERENCES "books_books"("id") ON DELETE CASCADE,
    "currency" TEXT,
    "description" TEXT,
    "detail_type" TEXT NOT NULL,
    "form_1099_box" TEXT CONSTRAINT "ck_books_accounts_form_1099_box" CHECK ("form_1099_box" IN ('nec_1', 'misc_1', 'misc_2', 'misc_3', 'misc_5', 'misc_6', 'misc_8', 'misc_9', 'misc_10', 'misc_11')),
    "full_name" TEXT,
    "inactive" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_books_accounts_inactive" CHECK ("inactive" IN (0, 1)),
    "name" TEXT NOT NULL,
    "name_key" TEXT,
    "number" TEXT,
    "parent" TEXT REFERENCES "books_accounts"("id") ON DELETE RESTRICT,
    "type" TEXT NOT NULL CONSTRAINT "ck_books_accounts_type" CHECK ("type" IN ('bank', 'accounts_receivable', 'other_current_asset', 'fixed_asset', 'other_asset', 'accounts_payable', 'credit_card', 'other_current_liability', 'long_term_liability', 'equity', 'income', 'other_income', 'cost_of_goods_sold', 'expense', 'other_expense')),
    "_version" INTEGER NOT NULL DEFAULT 1,
    "_seq" INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE UNIQUE INDEX "ix_books_accounts:book,number" ON "books_accounts" ("book", "number");
CREATE UNIQUE INDEX "ix_books_accounts:book,name_key" ON "books_accounts" ("book", "name_key");
CREATE INDEX "ix_books_accounts:parent" ON "books_accounts" ("parent");
CREATE INDEX "ix_books_accounts:book,detail_type" ON "books_accounts" ("book", "detail_type");
CREATE INDEX "ix_books_accounts:_seq" ON "books_accounts" ("_seq");
CREATE TABLE "books_journal_entries" (
    "id" TEXT NOT NULL UNIQUE,
    "auto_reverse_on" TEXT,
    "book" TEXT NOT NULL REFERENCES "books_books"("id") ON DELETE RESTRICT,
    "card_payment" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_books_journal_entries_card_payment" CHECK ("card_payment" IN (0, 1)),
    "close_override" TEXT REFERENCES "books_close_overrides"("id") ON DELETE RESTRICT,
    "created_by" TEXT REFERENCES "users"("id") ON DELETE SET NULL,
    "currency" TEXT,
    "date" TEXT NOT NULL,
    "doc_type" TEXT NOT NULL CONSTRAINT "ck_books_journal_entries_doc_type" CHECK ("doc_type" IN ('journal', 'transfer', 'invoice', 'sales_receipt', 'bill', 'expense', 'payment', 'bill_payment', 'credit_memo', 'vendor_credit', 'vendor_refund', 'refund_receipt', 'write_off', 'deposit', 'inventory_adjustment')),
    "document" TEXT,
    "lines_note" TEXT CONSTRAINT "ck_books_journal_entries_lines_note" CHECK (json_valid("lines_note") AND octet_length("lines_note") <= 65536),
    "memo" TEXT,
    "number" TEXT,
    "number_key" INTEGER CONSTRAINT "ck_books_journal_entries_number_key" CHECK ("number_key" BETWEEN -9007199254740991 AND 9007199254740991),
    "opening_key" TEXT,
    "origin" TEXT NOT NULL CONSTRAINT "ck_books_journal_entries_origin" CHECK ("origin" IN ('manual', 'reversal', 'auto_reversal', 'void_reversal', 'opening_balance', 'document')),
    "posted_at" INTEGER CONSTRAINT "ck_books_journal_entries_posted_at" CHECK ("posted_at" BETWEEN -8640000000000000 AND 8640000000000000),
    "posted_by" TEXT REFERENCES "users"("id") ON DELETE SET NULL,
    "replaces" TEXT REFERENCES "books_journal_entries"("id") ON DELETE RESTRICT,
    "reversal_key" TEXT,
    "reverses" TEXT REFERENCES "books_journal_entries"("id") ON DELETE RESTRICT,
    "revision" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_books_journal_entries_revision" CHECK ("revision" BETWEEN -9007199254740991 AND 9007199254740991),
    "seen" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_books_journal_entries_seen" CHECK ("seen" BETWEEN -9007199254740991 AND 9007199254740991),
    "sequence" INTEGER CONSTRAINT "ck_books_journal_entries_sequence" CHECK ("sequence" BETWEEN -9007199254740991 AND 9007199254740991),
    "status" TEXT NOT NULL DEFAULT 'draft' CONSTRAINT "ck_books_journal_entries_status" CHECK ("status" IN ('draft', 'posted', 'void')),
    "total" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_books_journal_entries_total" CHECK ("total" BETWEEN -9007199254740991 AND 9007199254740991),
    "voided_at" INTEGER CONSTRAINT "ck_books_journal_entries_voided_at" CHECK ("voided_at" BETWEEN -8640000000000000 AND 8640000000000000),
    "voided_by" TEXT REFERENCES "users"("id") ON DELETE SET NULL,
    "_version" INTEGER NOT NULL DEFAULT 1,
    "_seq" INTEGER NOT NULL DEFAULT 0,
    "_doc" INTEGER PRIMARY KEY
) STRICT;
CREATE UNIQUE INDEX "ix_books_journal_entries:book,doc_type,number_key" ON "books_journal_entries" ("book", "doc_type", "number_key");
CREATE UNIQUE INDEX "ix_books_journal_entries:reversal_key" ON "books_journal_entries" ("reversal_key");
CREATE UNIQUE INDEX "ix_books_journal_entries:opening_key" ON "books_journal_entries" ("opening_key");
CREATE INDEX "ix_books_journal_entries:book,date" ON "books_journal_entries" ("book", "date");
CREATE INDEX "ix_books_journal_entries:book,status,date" ON "books_journal_entries" ("book", "status", "date");
CREATE INDEX "ix_books_journal_entries:book,doc_type,sequence" ON "books_journal_entries" ("book", "doc_type", "sequence");
CREATE INDEX "ix_books_journal_entries:reverses" ON "books_journal_entries" ("reverses");
CREATE INDEX "ix_books_journal_entries:replaces" ON "books_journal_entries" ("replaces");
CREATE INDEX "ix_books_journal_entries:status,auto_reverse_on" ON "books_journal_entries" ("status", "auto_reverse_on");
CREATE INDEX "ix_books_journal_entries:document,doc_type" ON "books_journal_entries" ("document", "doc_type");
CREATE INDEX "ix_books_journal_entries:close_override" ON "books_journal_entries" ("close_override");
CREATE INDEX "ix_books_journal_entries:_seq" ON "books_journal_entries" ("_seq");
CREATE VIRTUAL TABLE "_books_journal_entries:fts" USING fts5(
    "number", "memo",
    content='books_journal_entries', content_rowid='_doc',
    tokenize='unicode61 remove_diacritics 2', prefix='2 3'
);
CREATE TRIGGER "_books_journal_entries:fts_ai" AFTER INSERT ON "books_journal_entries" BEGIN
    INSERT INTO "_books_journal_entries:fts"(rowid, "number", "memo") VALUES (new."_doc", new."number", new."memo");
END;
CREATE TRIGGER "_books_journal_entries:fts_ad" AFTER DELETE ON "books_journal_entries" BEGIN
    INSERT INTO "_books_journal_entries:fts"("_books_journal_entries:fts", rowid, "number", "memo") VALUES ('delete', old."_doc", old."number", old."memo");
END;
CREATE TRIGGER "_books_journal_entries:fts_au" AFTER UPDATE OF "number", "memo", "_doc" ON "books_journal_entries"
WHEN old."number" IS NOT new."number" OR old."memo" IS NOT new."memo" OR old."_doc" IS NOT new."_doc" BEGIN
    INSERT INTO "_books_journal_entries:fts"("_books_journal_entries:fts", rowid, "number", "memo") VALUES ('delete', old."_doc", old."number", old."memo");
    INSERT INTO "_books_journal_entries:fts"(rowid, "number", "memo") VALUES (new."_doc", new."number", new."memo");
END;
CREATE TABLE "books_journal_lines" (
    "id" TEXT PRIMARY KEY NOT NULL,
    "account" TEXT NOT NULL REFERENCES "books_accounts"("id") ON DELETE RESTRICT,
    "book" TEXT NOT NULL REFERENCES "books_books"("id") ON DELETE RESTRICT,
    "card_payment" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_books_journal_lines_card_payment" CHECK ("card_payment" IN (0, 1)),
    "credit" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_books_journal_lines_credit" CHECK ("credit" BETWEEN -9007199254740991 AND 9007199254740991),
    "currency" TEXT,
    "date" TEXT,
    "debit" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_books_journal_lines_debit" CHECK ("debit" BETWEEN -9007199254740991 AND 9007199254740991),
    "doc_type" TEXT,
    "entry" TEXT NOT NULL REFERENCES "books_journal_entries"("id") ON DELETE CASCADE,
    "memo" TEXT,
    "position" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_books_journal_lines_position" CHECK ("position" BETWEEN -9007199254740991 AND 9007199254740991),
    "posted" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_books_journal_lines_posted" CHECK ("posted" IN (0, 1)),
    "reverses_line" TEXT REFERENCES "books_journal_lines"("id") ON DELETE RESTRICT,
    "_version" INTEGER NOT NULL DEFAULT 1,
    "_seq" INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE INDEX "ix_books_journal_lines:entry,position" ON "books_journal_lines" ("entry", "position");
CREATE INDEX "ix_books_journal_lines:account,date" ON "books_journal_lines" ("account", "date");
CREATE INDEX "ix_books_journal_lines:account,posted,date" ON "books_journal_lines" ("account", "posted", "date");
CREATE INDEX "ix_books_journal_lines:reverses_line" ON "books_journal_lines" ("reverses_line");
CREATE INDEX "ix_books_journal_lines:_seq" ON "books_journal_lines" ("_seq");
CREATE TABLE "books_repair_runs" (
    "id" TEXT PRIMARY KEY NOT NULL,
    "book" TEXT NOT NULL REFERENCES "books_books"("id") ON DELETE CASCADE,
    "beat_at" INTEGER CONSTRAINT "ck_books_repair_runs_beat_at" CHECK ("beat_at" BETWEEN -8640000000000000 AND 8640000000000000),
    "finished_at" INTEGER CONSTRAINT "ck_books_repair_runs_finished_at" CHECK ("finished_at" BETWEEN -8640000000000000 AND 8640000000000000),
    "fixed" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_books_repair_runs_fixed" CHECK ("fixed" BETWEEN -9007199254740991 AND 9007199254740991),
    "next_period" TEXT,
    "report" TEXT CONSTRAINT "ck_books_repair_runs_report" CHECK (json_valid("report") AND octet_length("report") <= 262144),
    "started_at" INTEGER CONSTRAINT "ck_books_repair_runs_started_at" CHECK ("started_at" BETWEEN -8640000000000000 AND 8640000000000000),
    "started_by" TEXT REFERENCES "users"("id") ON DELETE SET NULL,
    "state" TEXT NOT NULL CONSTRAINT "ck_books_repair_runs_state" CHECK ("state" IN ('waiting', 'running', 'done', 'failed')),
    "_version" INTEGER NOT NULL DEFAULT 1,
    "_seq" INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE INDEX "ix_books_repair_runs:book,started_at" ON "books_repair_runs" ("book", "started_at");
CREATE INDEX "ix_books_repair_runs:state,beat_at" ON "books_repair_runs" ("state", "beat_at");
CREATE INDEX "ix_books_repair_runs:_seq" ON "books_repair_runs" ("_seq");
-- down
-- This step loses the data of: books_account_balances, books_account_totals, books_accounts, books_journal_entries, books_journal_lines, books_repair_runs
DROP TABLE "books_account_balances";
DROP TABLE "books_account_totals";
DROP TABLE "books_accounts";
DROP TRIGGER "_books_journal_entries:fts_ad";
DROP TRIGGER "_books_journal_entries:fts_ai";
DROP TRIGGER "_books_journal_entries:fts_au";
DROP TABLE "_books_journal_entries:fts";
DROP TABLE "books_journal_entries";
DROP TABLE "books_journal_lines";
DROP TABLE "books_repair_runs";
