-- ferrobase migration, format 1
-- up
CREATE TABLE "books_admins" (
    "id" TEXT PRIMARY KEY NOT NULL,
    "user" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
    "_version" INTEGER NOT NULL DEFAULT 1,
    "_seq" INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE UNIQUE INDEX "ix_books_admins:user" ON "books_admins" ("user");
CREATE INDEX "ix_books_admins:_seq" ON "books_admins" ("_seq");
CREATE TABLE "books_book_access" (
    "id" TEXT PRIMARY KEY NOT NULL,
    "book" TEXT NOT NULL REFERENCES "books_books"("id") ON DELETE CASCADE,
    "can_write" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_books_book_access_can_write" CHECK ("can_write" IN (0, 1)),
    "is_admin" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_books_book_access_is_admin" CHECK ("is_admin" IN (0, 1)),
    "is_books_admin" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_books_book_access_is_books_admin" CHECK ("is_books_admin" IN (0, 1)),
    "level" TEXT NOT NULL CONSTRAINT "ck_books_book_access_level" CHECK ("level" IN ('read_only', 'bookkeeper', 'admin')),
    "source" TEXT NOT NULL CONSTRAINT "ck_books_book_access_source" CHECK ("source" IN ('org_role', 'books_admin', 'member', 'default', 'package')),
    "user" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
    "_version" INTEGER NOT NULL DEFAULT 1,
    "_seq" INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE UNIQUE INDEX "ix_books_book_access:user,book" ON "books_book_access" ("user", "book");
CREATE INDEX "ix_books_book_access:book" ON "books_book_access" ("book");
CREATE INDEX "ix_books_book_access:_seq" ON "books_book_access" ("_seq");
CREATE TABLE "books_book_members" (
    "id" TEXT PRIMARY KEY NOT NULL,
    "book" TEXT NOT NULL REFERENCES "books_books"("id") ON DELETE CASCADE,
    "role" TEXT NOT NULL CONSTRAINT "ck_books_book_members_role" CHECK ("role" IN ('read_only', 'bookkeeper', 'admin')),
    "user" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
    "_version" INTEGER NOT NULL DEFAULT 1,
    "_seq" INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE UNIQUE INDEX "ix_books_book_members:book,user" ON "books_book_members" ("book", "user");
CREATE INDEX "ix_books_book_members:user" ON "books_book_members" ("user");
CREATE INDEX "ix_books_book_members:_seq" ON "books_book_members" ("_seq");
CREATE TABLE "books_books" (
    "id" TEXT PRIMARY KEY NOT NULL,
    "archived" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_books_books_archived" CHECK ("archived" IN (0, 1)),
    "create_request" TEXT,
    "created_by" TEXT REFERENCES "users"("id") ON DELETE SET NULL,
    "default_level" TEXT NOT NULL CONSTRAINT "ck_books_books_default_level" CHECK ("default_level" IN ('none', 'read_only', 'bookkeeper')),
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "sort" INTEGER CONSTRAINT "ck_books_books_sort" CHECK ("sort" BETWEEN -9007199254740991 AND 9007199254740991),
    "_version" INTEGER NOT NULL DEFAULT 1,
    "_seq" INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE UNIQUE INDEX "ix_books_books:slug" ON "books_books" ("slug");
CREATE INDEX "ix_books_books:_seq" ON "books_books" ("_seq");
CREATE TABLE "books_close_overrides" (
    "id" TEXT PRIMARY KEY NOT NULL,
    "book" TEXT NOT NULL REFERENCES "books_books"("id") ON DELETE CASCADE,
    "expires_at" INTEGER NOT NULL CONSTRAINT "ck_books_close_overrides_expires_at" CHECK ("expires_at" BETWEEN -8640000000000000 AND 8640000000000000),
    "granted_by" TEXT REFERENCES "users"("id") ON DELETE SET NULL,
    "reason" TEXT NOT NULL,
    "user" TEXT NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
    "_version" INTEGER NOT NULL DEFAULT 1,
    "_seq" INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE INDEX "ix_books_close_overrides:user,book,expires_at" ON "books_close_overrides" ("user", "book", "expires_at");
CREATE INDEX "ix_books_close_overrides:book" ON "books_close_overrides" ("book");
CREATE INDEX "ix_books_close_overrides:_seq" ON "books_close_overrides" ("_seq");
CREATE TABLE "books_doc_sequences" (
    "id" TEXT PRIMARY KEY NOT NULL,
    "book" TEXT NOT NULL REFERENCES "books_books"("id") ON DELETE CASCADE,
    "doc_type" TEXT NOT NULL CONSTRAINT "ck_books_doc_sequences_doc_type" CHECK ("doc_type" IN ('journal', 'transfer', 'invoice', 'sales_receipt', 'credit_memo', 'refund_receipt', 'estimate', 'bill', 'purchase_order', 'expense', 'vendor_credit', 'payment', 'bill_payment', 'vendor_refund', 'write_off', 'deposit', 'inventory_adjustment', 'statement')),
    "last_used" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_books_doc_sequences_last_used" CHECK ("last_used" BETWEEN -9007199254740991 AND 9007199254740991),
    "next_number" INTEGER NOT NULL CONSTRAINT "ck_books_doc_sequences_next_number" CHECK ("next_number" BETWEEN -9007199254740991 AND 9007199254740991),
    "prefix" TEXT,
    "_version" INTEGER NOT NULL DEFAULT 1,
    "_seq" INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE UNIQUE INDEX "ix_books_doc_sequences:book,doc_type" ON "books_doc_sequences" ("book", "doc_type");
CREATE INDEX "ix_books_doc_sequences:_seq" ON "books_doc_sequences" ("_seq");
CREATE TABLE "books_settings" (
    "id" TEXT PRIMARY KEY NOT NULL,
    "address" TEXT,
    "book" TEXT NOT NULL REFERENCES "books_books"("id") ON DELETE CASCADE,
    "business_name" TEXT,
    "close_date" TEXT,
    "costing_locked" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_books_settings_costing_locked" CHECK ("costing_locked" IN (0, 1)),
    "costing_method" TEXT NOT NULL DEFAULT 'fifo' CONSTRAINT "ck_books_settings_costing_method" CHECK ("costing_method" IN ('fifo', 'average')),
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "default_customer_message" TEXT,
    "email" TEXT,
    "fiscal_year_start_month" INTEGER NOT NULL DEFAULT 1 CONSTRAINT "ck_books_settings_fiscal_year_start_month" CHECK ("fiscal_year_start_month" BETWEEN -9007199254740991 AND 9007199254740991),
    "logo" TEXT CONSTRAINT "ck_books_settings_logo" CHECK (length("logo") = 26),
    "ownership" TEXT CONSTRAINT "ck_books_settings_ownership" CHECK ("ownership" IN ('owners', 'corporation')),
    "phone" TEXT,
    "purchase_lines" TEXT NOT NULL DEFAULT 'both' CONSTRAINT "ck_books_settings_purchase_lines" CHECK ("purchase_lines" IN ('both', 'accounts', 'products')),
    "setup_completed" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_books_settings_setup_completed" CHECK ("setup_completed" IN (0, 1)),
    "setup_started" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_books_settings_setup_started" CHECK ("setup_started" IN (0, 1)),
    "tax_id" TEXT,
    "threshold_1099" INTEGER NOT NULL DEFAULT 200000 CONSTRAINT "ck_books_settings_threshold_1099" CHECK ("threshold_1099" BETWEEN -9007199254740991 AND 9007199254740991),
    "website" TEXT,
    "_version" INTEGER NOT NULL DEFAULT 1,
    "_seq" INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE UNIQUE INDEX "ix_books_settings:book" ON "books_settings" ("book");
CREATE INDEX "ix_books_settings:_seq" ON "books_settings" ("_seq");
-- down
-- This step loses the data of: books_admins, books_book_access, books_book_members, books_books, books_close_overrides, books_doc_sequences, books_settings
-- This step frees the files of: books/settings.logo
DROP TABLE "books_admins";
DROP TABLE "books_book_access";
DROP TABLE "books_book_members";
DROP TABLE "books_books";
DROP TABLE "books_close_overrides";
DROP TABLE "books_doc_sequences";
DROP TABLE "books_settings";
