-- ferrobase migration, format 1
-- up
CREATE TABLE "books_bundle_items" (
    "id" TEXT PRIMARY KEY NOT NULL,
    "book" TEXT NOT NULL REFERENCES "books_books"("id") ON DELETE RESTRICT,
    "bundle" TEXT NOT NULL REFERENCES "books_products"("id") ON DELETE CASCADE,
    "position" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_books_bundle_items_position" CHECK ("position" BETWEEN -9007199254740991 AND 9007199254740991),
    "product" TEXT NOT NULL REFERENCES "books_products"("id") ON DELETE RESTRICT,
    "quantity" REAL NOT NULL,
    "_version" INTEGER NOT NULL DEFAULT 1,
    "_seq" INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE INDEX "ix_books_bundle_items:bundle,position" ON "books_bundle_items" ("bundle", "position");
CREATE INDEX "ix_books_bundle_items:product" ON "books_bundle_items" ("product");
CREATE INDEX "ix_books_bundle_items:_seq" ON "books_bundle_items" ("_seq");
CREATE TABLE "books_customers" (
    "id" TEXT NOT NULL UNIQUE,
    "billing_address" TEXT CONSTRAINT "ck_books_customers_billing_address" CHECK (json_valid("billing_address") AND octet_length("billing_address") <= 8192),
    "book" TEXT NOT NULL REFERENCES "books_books"("id") ON DELETE RESTRICT,
    "code" TEXT,
    "company" TEXT,
    "default_tax_rate" TEXT REFERENCES "books_tax_rates"("id") ON DELETE RESTRICT,
    "display_name" TEXT NOT NULL,
    "email" TEXT,
    "exemption_number" TEXT,
    "exemption_reason" TEXT CONSTRAINT "ck_books_customers_exemption_reason" CHECK ("exemption_reason" IN ('resale', 'federal_government', 'state_local_government', 'tribal_government', 'nonprofit', 'educational', 'agricultural', 'manufacturing', 'direct_pay', 'other')),
    "fields" TEXT CONSTRAINT "ck_books_customers_fields" CHECK (json_valid("fields") AND octet_length("fields") <= 65536),
    "first_name" TEXT,
    "form" TEXT REFERENCES "core_forms"("id") ON DELETE RESTRICT,
    "inactive" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_books_customers_inactive" CHECK ("inactive" IN (0, 1)),
    "last_name" TEXT,
    "mobile" TEXT,
    "name_key" TEXT,
    "notes" TEXT CONSTRAINT "ck_books_customers_notes" CHECK (octet_length("notes") <= 20000),
    "parent" TEXT REFERENCES "books_customers"("id") ON DELETE RESTRICT,
    "phone" TEXT,
    "shipping_address" TEXT CONSTRAINT "ck_books_customers_shipping_address" CHECK (json_valid("shipping_address") AND octet_length("shipping_address") <= 8192),
    "sort_key" TEXT,
    "tax_exempt" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_books_customers_tax_exempt" CHECK ("tax_exempt" IN (0, 1)),
    "terms" TEXT CONSTRAINT "ck_books_customers_terms" CHECK ("terms" IN ('due_on_receipt', 'net_10', 'net_15', 'net_30', 'net_60')),
    "website" TEXT,
    "_version" INTEGER NOT NULL DEFAULT 1,
    "_seq" INTEGER NOT NULL DEFAULT 0,
    "_doc" INTEGER PRIMARY KEY
) STRICT;
CREATE UNIQUE INDEX "ix_books_customers:book,name_key" ON "books_customers" ("book", "name_key");
CREATE UNIQUE INDEX "ix_books_customers:book,code" ON "books_customers" ("book", "code");
CREATE INDEX "ix_books_customers:book,sort_key,id" ON "books_customers" ("book", "sort_key", "id");
CREATE INDEX "ix_books_customers:form" ON "books_customers" ("form");
CREATE INDEX "ix_books_customers:parent" ON "books_customers" ("parent");
CREATE INDEX "ix_books_customers:default_tax_rate" ON "books_customers" ("default_tax_rate");
CREATE INDEX "ix_books_customers:_seq" ON "books_customers" ("_seq");
CREATE VIRTUAL TABLE "_books_customers:fts" USING fts5(
    "code", "display_name", "company", "email", "phone",
    content='books_customers', content_rowid='_doc',
    tokenize='unicode61 remove_diacritics 2', prefix='2 3'
);
CREATE TRIGGER "_books_customers:fts_ai" AFTER INSERT ON "books_customers" BEGIN
    INSERT INTO "_books_customers:fts"(rowid, "code", "display_name", "company", "email", "phone") VALUES (new."_doc", new."code", new."display_name", new."company", new."email", new."phone");
END;
CREATE TRIGGER "_books_customers:fts_ad" AFTER DELETE ON "books_customers" BEGIN
    INSERT INTO "_books_customers:fts"("_books_customers:fts", rowid, "code", "display_name", "company", "email", "phone") VALUES ('delete', old."_doc", old."code", old."display_name", old."company", old."email", old."phone");
END;
CREATE TRIGGER "_books_customers:fts_au" AFTER UPDATE OF "code", "display_name", "company", "email", "phone", "_doc" ON "books_customers"
WHEN old."code" IS NOT new."code" OR old."display_name" IS NOT new."display_name" OR old."company" IS NOT new."company" OR old."email" IS NOT new."email" OR old."phone" IS NOT new."phone" OR old."_doc" IS NOT new."_doc" BEGIN
    INSERT INTO "_books_customers:fts"("_books_customers:fts", rowid, "code", "display_name", "company", "email", "phone") VALUES ('delete', old."_doc", old."code", old."display_name", old."company", old."email", old."phone");
    INSERT INTO "_books_customers:fts"(rowid, "code", "display_name", "company", "email", "phone") VALUES (new."_doc", new."code", new."display_name", new."company", new."email", new."phone");
END;
CREATE TABLE "books_party_contacts" (
    "id" TEXT PRIMARY KEY NOT NULL,
    "book" TEXT NOT NULL REFERENCES "books_books"("id") ON DELETE RESTRICT,
    "customer" TEXT REFERENCES "books_customers"("id") ON DELETE CASCADE,
    "email" TEXT,
    "is_primary" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_books_party_contacts_is_primary" CHECK ("is_primary" IN (0, 1)),
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "primary_key" TEXT,
    "role" TEXT,
    "vendor" TEXT REFERENCES "books_vendors"("id") ON DELETE CASCADE,
    "_version" INTEGER NOT NULL DEFAULT 1,
    "_seq" INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE INDEX "ix_books_party_contacts:customer" ON "books_party_contacts" ("customer");
CREATE INDEX "ix_books_party_contacts:vendor" ON "books_party_contacts" ("vendor");
CREATE UNIQUE INDEX "ix_books_party_contacts:primary_key" ON "books_party_contacts" ("primary_key");
CREATE INDEX "ix_books_party_contacts:_seq" ON "books_party_contacts" ("_seq");
CREATE TABLE "books_products" (
    "id" TEXT NOT NULL UNIQUE,
    "asset_account" TEXT REFERENCES "books_accounts"("id") ON DELETE RESTRICT,
    "book" TEXT NOT NULL REFERENCES "books_books"("id") ON DELETE RESTRICT,
    "code" TEXT,
    "cost" INTEGER CONSTRAINT "ck_books_products_cost" CHECK ("cost" BETWEEN -9007199254740991 AND 9007199254740991),
    "currency" TEXT,
    "expense_account" TEXT REFERENCES "books_accounts"("id") ON DELETE RESTRICT,
    "fields" TEXT CONSTRAINT "ck_books_products_fields" CHECK (json_valid("fields") AND octet_length("fields") <= 65536),
    "form" TEXT REFERENCES "core_forms"("id") ON DELETE RESTRICT,
    "inactive" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_books_products_inactive" CHECK ("inactive" IN (0, 1)),
    "income_account" TEXT REFERENCES "books_accounts"("id") ON DELETE RESTRICT,
    "items_note" TEXT CONSTRAINT "ck_books_products_items_note" CHECK (json_valid("items_note") AND octet_length("items_note") <= 32768),
    "low_stock" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_books_products_low_stock" CHECK ("low_stock" IN (0, 1)),
    "name" TEXT NOT NULL,
    "name_key" TEXT,
    "opening_date" TEXT,
    "opening_quantity" REAL,
    "opening_value" INTEGER CONSTRAINT "ck_books_products_opening_value" CHECK ("opening_value" BETWEEN -9007199254740991 AND 9007199254740991),
    "preferred_vendor" TEXT REFERENCES "books_vendors"("id") ON DELETE RESTRICT,
    "price" INTEGER CONSTRAINT "ck_books_products_price" CHECK ("price" BETWEEN -9007199254740991 AND 9007199254740991),
    "purchase_description" TEXT,
    "purchases" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_books_products_purchases" CHECK ("purchases" IN (0, 1)),
    "quantity_on_hand" REAL,
    "quantity_on_po" REAL,
    "reorder_point" REAL,
    "sales_description" TEXT,
    "sort_key" TEXT,
    "stock_value" INTEGER CONSTRAINT "ck_books_products_stock_value" CHECK ("stock_value" BETWEEN -9007199254740991 AND 9007199254740991),
    "taxable" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_books_products_taxable" CHECK ("taxable" IN (0, 1)),
    "type" TEXT NOT NULL CONSTRAINT "ck_books_products_type" CHECK ("type" IN ('service', 'non_inventory', 'inventory', 'bundle')),
    "vendor_part_no" TEXT,
    "_version" INTEGER NOT NULL DEFAULT 1,
    "_seq" INTEGER NOT NULL DEFAULT 0,
    "_doc" INTEGER PRIMARY KEY
) STRICT;
CREATE UNIQUE INDEX "ix_books_products:book,name_key" ON "books_products" ("book", "name_key");
CREATE UNIQUE INDEX "ix_books_products:book,code" ON "books_products" ("book", "code");
CREATE INDEX "ix_books_products:book,sort_key,id" ON "books_products" ("book", "sort_key", "id");
CREATE INDEX "ix_books_products:income_account" ON "books_products" ("income_account");
CREATE INDEX "ix_books_products:expense_account" ON "books_products" ("expense_account");
CREATE INDEX "ix_books_products:asset_account" ON "books_products" ("asset_account");
CREATE INDEX "ix_books_products:preferred_vendor" ON "books_products" ("preferred_vendor");
CREATE INDEX "ix_books_products:form" ON "books_products" ("form");
CREATE INDEX "ix_books_products:_seq" ON "books_products" ("_seq");
CREATE VIRTUAL TABLE "_books_products:fts" USING fts5(
    "code", "name", "vendor_part_no", "sales_description",
    content='books_products', content_rowid='_doc',
    tokenize='unicode61 remove_diacritics 2', prefix='2 3'
);
CREATE TRIGGER "_books_products:fts_ai" AFTER INSERT ON "books_products" BEGIN
    INSERT INTO "_books_products:fts"(rowid, "code", "name", "vendor_part_no", "sales_description") VALUES (new."_doc", new."code", new."name", new."vendor_part_no", new."sales_description");
END;
CREATE TRIGGER "_books_products:fts_ad" AFTER DELETE ON "books_products" BEGIN
    INSERT INTO "_books_products:fts"("_books_products:fts", rowid, "code", "name", "vendor_part_no", "sales_description") VALUES ('delete', old."_doc", old."code", old."name", old."vendor_part_no", old."sales_description");
END;
CREATE TRIGGER "_books_products:fts_au" AFTER UPDATE OF "code", "name", "vendor_part_no", "sales_description", "_doc" ON "books_products"
WHEN old."code" IS NOT new."code" OR old."name" IS NOT new."name" OR old."vendor_part_no" IS NOT new."vendor_part_no" OR old."sales_description" IS NOT new."sales_description" OR old."_doc" IS NOT new."_doc" BEGIN
    INSERT INTO "_books_products:fts"("_books_products:fts", rowid, "code", "name", "vendor_part_no", "sales_description") VALUES ('delete', old."_doc", old."code", old."name", old."vendor_part_no", old."sales_description");
    INSERT INTO "_books_products:fts"(rowid, "code", "name", "vendor_part_no", "sales_description") VALUES (new."_doc", new."code", new."name", new."vendor_part_no", new."sales_description");
END;
CREATE TABLE "books_tax_agencies" (
    "id" TEXT PRIMARY KEY NOT NULL,
    "account" TEXT NOT NULL REFERENCES "books_accounts"("id") ON DELETE RESTRICT,
    "book" TEXT NOT NULL REFERENCES "books_books"("id") ON DELETE RESTRICT,
    "inactive" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_books_tax_agencies_inactive" CHECK ("inactive" IN (0, 1)),
    "name" TEXT NOT NULL,
    "name_key" TEXT,
    "_version" INTEGER NOT NULL DEFAULT 1,
    "_seq" INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE UNIQUE INDEX "ix_books_tax_agencies:book,name_key" ON "books_tax_agencies" ("book", "name_key");
CREATE INDEX "ix_books_tax_agencies:account" ON "books_tax_agencies" ("account");
CREATE INDEX "ix_books_tax_agencies:_seq" ON "books_tax_agencies" ("_seq");
CREATE TABLE "books_tax_rate_components" (
    "id" TEXT PRIMARY KEY NOT NULL,
    "book" TEXT NOT NULL REFERENCES "books_books"("id") ON DELETE RESTRICT,
    "parent" TEXT NOT NULL REFERENCES "books_tax_rates"("id") ON DELETE CASCADE,
    "position" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_books_tax_rate_components_position" CHECK ("position" BETWEEN -9007199254740991 AND 9007199254740991),
    "rate" TEXT NOT NULL REFERENCES "books_tax_rates"("id") ON DELETE RESTRICT,
    "_version" INTEGER NOT NULL DEFAULT 1,
    "_seq" INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE UNIQUE INDEX "ix_books_tax_rate_components:parent,rate" ON "books_tax_rate_components" ("parent", "rate");
CREATE INDEX "ix_books_tax_rate_components:rate" ON "books_tax_rate_components" ("rate");
CREATE INDEX "ix_books_tax_rate_components:book" ON "books_tax_rate_components" ("book");
CREATE INDEX "ix_books_tax_rate_components:_seq" ON "books_tax_rate_components" ("_seq");
CREATE TABLE "books_tax_rates" (
    "id" TEXT PRIMARY KEY NOT NULL,
    "agency" TEXT REFERENCES "books_tax_agencies"("id") ON DELETE RESTRICT,
    "book" TEXT NOT NULL REFERENCES "books_books"("id") ON DELETE RESTRICT,
    "default_key" TEXT,
    "inactive" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_books_tax_rates_inactive" CHECK ("inactive" IN (0, 1)),
    "is_default" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_books_tax_rates_is_default" CHECK ("is_default" IN (0, 1)),
    "items_note" TEXT CONSTRAINT "ck_books_tax_rates_items_note" CHECK (json_valid("items_note") AND octet_length("items_note") <= 32768),
    "name" TEXT NOT NULL,
    "name_key" TEXT,
    "rate_ppm" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_books_tax_rates_rate_ppm" CHECK ("rate_ppm" BETWEEN -9007199254740991 AND 9007199254740991),
    "type" TEXT NOT NULL CONSTRAINT "ck_books_tax_rates_type" CHECK ("type" IN ('rate', 'group')),
    "_version" INTEGER NOT NULL DEFAULT 1,
    "_seq" INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE UNIQUE INDEX "ix_books_tax_rates:book,name_key" ON "books_tax_rates" ("book", "name_key");
CREATE UNIQUE INDEX "ix_books_tax_rates:default_key" ON "books_tax_rates" ("default_key");
CREATE INDEX "ix_books_tax_rates:agency" ON "books_tax_rates" ("agency");
CREATE INDEX "ix_books_tax_rates:_seq" ON "books_tax_rates" ("_seq");
CREATE TABLE "books_vendors" (
    "id" TEXT NOT NULL UNIQUE,
    "account_number" TEXT,
    "address" TEXT CONSTRAINT "ck_books_vendors_address" CHECK (json_valid("address") AND octet_length("address") <= 8192),
    "book" TEXT NOT NULL REFERENCES "books_books"("id") ON DELETE RESTRICT,
    "code" TEXT,
    "company" TEXT,
    "display_name" TEXT NOT NULL,
    "email" TEXT,
    "expense_account" TEXT REFERENCES "books_accounts"("id") ON DELETE RESTRICT,
    "fields" TEXT CONSTRAINT "ck_books_vendors_fields" CHECK (json_valid("fields") AND octet_length("fields") <= 65536),
    "first_name" TEXT,
    "form" TEXT REFERENCES "core_forms"("id") ON DELETE RESTRICT,
    "inactive" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_books_vendors_inactive" CHECK ("inactive" IN (0, 1)),
    "last_name" TEXT,
    "legal_name" TEXT,
    "mobile" TEXT,
    "name_key" TEXT,
    "notes" TEXT CONSTRAINT "ck_books_vendors_notes" CHECK (octet_length("notes") <= 20000),
    "phone" TEXT,
    "sort_key" TEXT,
    "tax_id" TEXT,
    "tax_id_type" TEXT CONSTRAINT "ck_books_vendors_tax_id_type" CHECK ("tax_id_type" IN ('ein', 'ssn')),
    "terms" TEXT CONSTRAINT "ck_books_vendors_terms" CHECK ("terms" IN ('due_on_receipt', 'net_10', 'net_15', 'net_30', 'net_60')),
    "track_1099" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_books_vendors_track_1099" CHECK ("track_1099" IN (0, 1)),
    "website" TEXT,
    "_version" INTEGER NOT NULL DEFAULT 1,
    "_seq" INTEGER NOT NULL DEFAULT 0,
    "_doc" INTEGER PRIMARY KEY
) STRICT;
CREATE UNIQUE INDEX "ix_books_vendors:book,name_key" ON "books_vendors" ("book", "name_key");
CREATE UNIQUE INDEX "ix_books_vendors:book,code" ON "books_vendors" ("book", "code");
CREATE INDEX "ix_books_vendors:book,sort_key,id" ON "books_vendors" ("book", "sort_key", "id");
CREATE INDEX "ix_books_vendors:form" ON "books_vendors" ("form");
CREATE INDEX "ix_books_vendors:expense_account" ON "books_vendors" ("expense_account");
CREATE INDEX "ix_books_vendors:book,track_1099" ON "books_vendors" ("book", "track_1099");
CREATE INDEX "ix_books_vendors:_seq" ON "books_vendors" ("_seq");
CREATE VIRTUAL TABLE "_books_vendors:fts" USING fts5(
    "code", "display_name", "company", "email", "phone", "legal_name",
    content='books_vendors', content_rowid='_doc',
    tokenize='unicode61 remove_diacritics 2', prefix='2 3'
);
CREATE TRIGGER "_books_vendors:fts_ai" AFTER INSERT ON "books_vendors" BEGIN
    INSERT INTO "_books_vendors:fts"(rowid, "code", "display_name", "company", "email", "phone", "legal_name") VALUES (new."_doc", new."code", new."display_name", new."company", new."email", new."phone", new."legal_name");
END;
CREATE TRIGGER "_books_vendors:fts_ad" AFTER DELETE ON "books_vendors" BEGIN
    INSERT INTO "_books_vendors:fts"("_books_vendors:fts", rowid, "code", "display_name", "company", "email", "phone", "legal_name") VALUES ('delete', old."_doc", old."code", old."display_name", old."company", old."email", old."phone", old."legal_name");
END;
CREATE TRIGGER "_books_vendors:fts_au" AFTER UPDATE OF "code", "display_name", "company", "email", "phone", "legal_name", "_doc" ON "books_vendors"
WHEN old."code" IS NOT new."code" OR old."display_name" IS NOT new."display_name" OR old."company" IS NOT new."company" OR old."email" IS NOT new."email" OR old."phone" IS NOT new."phone" OR old."legal_name" IS NOT new."legal_name" OR old."_doc" IS NOT new."_doc" BEGIN
    INSERT INTO "_books_vendors:fts"("_books_vendors:fts", rowid, "code", "display_name", "company", "email", "phone", "legal_name") VALUES ('delete', old."_doc", old."code", old."display_name", old."company", old."email", old."phone", old."legal_name");
    INSERT INTO "_books_vendors:fts"(rowid, "code", "display_name", "company", "email", "phone", "legal_name") VALUES (new."_doc", new."code", new."display_name", new."company", new."email", new."phone", new."legal_name");
END;
-- down
-- This step loses the data of: books_bundle_items, books_customers, books_party_contacts, books_products, books_tax_agencies, books_tax_rate_components, books_tax_rates, books_vendors
DROP TABLE "books_bundle_items";
DROP TRIGGER "_books_customers:fts_ad";
DROP TRIGGER "_books_customers:fts_ai";
DROP TRIGGER "_books_customers:fts_au";
DROP TABLE "_books_customers:fts";
DROP TABLE "books_customers";
DROP TABLE "books_party_contacts";
DROP TRIGGER "_books_products:fts_ad";
DROP TRIGGER "_books_products:fts_ai";
DROP TRIGGER "_books_products:fts_au";
DROP TABLE "_books_products:fts";
DROP TABLE "books_products";
DROP TABLE "books_tax_agencies";
DROP TABLE "books_tax_rate_components";
DROP TABLE "books_tax_rates";
DROP TRIGGER "_books_vendors:fts_ad";
DROP TRIGGER "_books_vendors:fts_ai";
DROP TRIGGER "_books_vendors:fts_au";
DROP TABLE "_books_vendors:fts";
DROP TABLE "books_vendors";
