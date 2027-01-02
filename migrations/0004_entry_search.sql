-- ferrobase migration, format 1
-- up
CREATE TABLE "_new_books_journal_entries" (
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
INSERT INTO "_new_books_journal_entries" ("id", "auto_reverse_on", "book", "card_payment", "close_override", "created_by", "currency", "date", "doc_type", "document", "lines_note", "memo", "number", "number_key", "opening_key", "origin", "posted_at", "posted_by", "replaces", "reversal_key", "reverses", "revision", "seen", "sequence", "status", "total", "voided_at", "voided_by", "_version", "_seq")
SELECT "id", "auto_reverse_on", "book", "card_payment", "close_override", "created_by", "currency", "date", "doc_type", "document", "lines_note", "memo", "number", "number_key", "opening_key", "origin", "posted_at", "posted_by", "replaces", "reversal_key", "reverses", "revision", "seen", "sequence", "status", "total", "voided_at", "voided_by", "_version", "_seq" FROM "books_journal_entries";
DROP TABLE "books_journal_entries";
ALTER TABLE "_new_books_journal_entries" RENAME TO "books_journal_entries";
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
    tokenize='trigram remove_diacritics 1'
);
INSERT INTO "_books_journal_entries:fts"("_books_journal_entries:fts") VALUES ('rebuild');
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
-- down
DROP TRIGGER "_books_journal_entries:fts_ad";
DROP TRIGGER "_books_journal_entries:fts_ai";
DROP TRIGGER "_books_journal_entries:fts_au";
DROP TABLE "_books_journal_entries:fts";
CREATE TABLE "_new_books_journal_entries" (
    "id" TEXT PRIMARY KEY NOT NULL,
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
    "_seq" INTEGER NOT NULL DEFAULT 0
) STRICT;
INSERT INTO "_new_books_journal_entries" ("id", "auto_reverse_on", "book", "card_payment", "close_override", "created_by", "currency", "date", "doc_type", "document", "lines_note", "memo", "number", "number_key", "opening_key", "origin", "posted_at", "posted_by", "replaces", "reversal_key", "reverses", "revision", "seen", "sequence", "status", "total", "voided_at", "voided_by", "_version", "_seq")
SELECT "id", "auto_reverse_on", "book", "card_payment", "close_override", "created_by", "currency", "date", "doc_type", "document", "lines_note", "memo", "number", "number_key", "opening_key", "origin", "posted_at", "posted_by", "replaces", "reversal_key", "reverses", "revision", "seen", "sequence", "status", "total", "voided_at", "voided_by", "_version", "_seq" FROM "books_journal_entries";
DROP TABLE "books_journal_entries";
ALTER TABLE "_new_books_journal_entries" RENAME TO "books_journal_entries";
CREATE INDEX "ix_books_journal_entries:_seq" ON "books_journal_entries" ("_seq");
CREATE INDEX "ix_books_journal_entries:book,date" ON "books_journal_entries" ("book", "date");
CREATE UNIQUE INDEX "ix_books_journal_entries:book,doc_type,number_key" ON "books_journal_entries" ("book", "doc_type", "number_key");
CREATE INDEX "ix_books_journal_entries:book,doc_type,sequence" ON "books_journal_entries" ("book", "doc_type", "sequence");
CREATE INDEX "ix_books_journal_entries:book,status,date" ON "books_journal_entries" ("book", "status", "date");
CREATE INDEX "ix_books_journal_entries:close_override" ON "books_journal_entries" ("close_override");
CREATE INDEX "ix_books_journal_entries:document,doc_type" ON "books_journal_entries" ("document", "doc_type");
CREATE UNIQUE INDEX "ix_books_journal_entries:opening_key" ON "books_journal_entries" ("opening_key");
CREATE INDEX "ix_books_journal_entries:replaces" ON "books_journal_entries" ("replaces");
CREATE UNIQUE INDEX "ix_books_journal_entries:reversal_key" ON "books_journal_entries" ("reversal_key");
CREATE INDEX "ix_books_journal_entries:reverses" ON "books_journal_entries" ("reverses");
CREATE INDEX "ix_books_journal_entries:status,auto_reverse_on" ON "books_journal_entries" ("status", "auto_reverse_on");
