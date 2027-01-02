-- ferrobase migration, format 1
-- up
ALTER TABLE "books_journal_lines" ADD COLUMN "customer" TEXT REFERENCES "books_customers"("id") ON DELETE RESTRICT;
ALTER TABLE "books_journal_lines" ADD COLUMN "vendor" TEXT REFERENCES "books_vendors"("id") ON DELETE RESTRICT;
CREATE INDEX "ix_books_journal_lines:customer" ON "books_journal_lines" ("customer");
CREATE INDEX "ix_books_journal_lines:vendor" ON "books_journal_lines" ("vendor");
-- down
-- This step loses the data of: books_journal_lines.customer, books_journal_lines.vendor
CREATE TABLE "_new_books_journal_lines" (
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
INSERT INTO "_new_books_journal_lines" ("id", "account", "book", "card_payment", "credit", "currency", "date", "debit", "doc_type", "entry", "memo", "position", "posted", "reverses_line", "_version", "_seq")
SELECT "id", "account", "book", "card_payment", "credit", "currency", "date", "debit", "doc_type", "entry", "memo", "position", "posted", "reverses_line", "_version", "_seq" FROM "books_journal_lines";
DROP TABLE "books_journal_lines";
ALTER TABLE "_new_books_journal_lines" RENAME TO "books_journal_lines";
CREATE INDEX "ix_books_journal_lines:_seq" ON "books_journal_lines" ("_seq");
CREATE INDEX "ix_books_journal_lines:account,date" ON "books_journal_lines" ("account", "date");
CREATE INDEX "ix_books_journal_lines:account,posted,date" ON "books_journal_lines" ("account", "posted", "date");
CREATE INDEX "ix_books_journal_lines:entry,position" ON "books_journal_lines" ("entry", "position");
CREATE INDEX "ix_books_journal_lines:reverses_line" ON "books_journal_lines" ("reverses_line");
