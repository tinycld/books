---
title: Books for more than one company
summary: Keep a separate set of books for each company, switch between them, and choose who can open each one.
tags: [books, companies, switch, members, archive]
order: 5
---

Each book is a separate set of accounts, customers, vendors, products and documents. Only the people are shared.

## Switch between books

If you can open more than one book, the book name shows at the top of the Books sidebar. To switch, choose it and then choose another book in Switch book. The web address shows the short name of the book (the slug). Archived books are in the Archived group (see Archived books).

Books keeps your page when it can:

- A list, a report, a settings page or a new form opens again in the other book.
- A record (a customer, an invoice, an entry) is only in its own book. Books opens the page that you opened the record from, or the list of that record type.
- A report opens with its default filters, because a filter can name a record of the first book.
- If you cannot change records in the other book (you are read-only there, or the book is archived), a new form opens as its list.
- If you cannot open a settings page in the other book (for example Access, when you are not an admin of that book), Settings opens.
- If Books cannot find a match, it opens the Dashboard.

Books does not keep text that you typed in a form and did not save.

## Create a book

Only a Books admin can create a book.

1. Open Settings, then Books.
2. Choose New book.
3. Enter a name. Books makes a short name for the web address (the slug) from it. You can type your own slug before you create the book.
4. Choose the default access for people with no role in this book: No access, Read only or Bookkeeper.
5. To start from another book, choose it in Copy from, then choose what to copy: the chart of accounts, products and services, tax rates. Customers and vendors are never copied.
6. Choose Create. The setup of the new book opens. A copied chart skips the starter chart. See [Set up Books](help://books:setup-wizard).

## Choose who can open a book

Open the book, then Settings, then Access. Each person shows a level and where the level comes from, for example Organization role, Books admin, Role in this book or Book default. To give a person a role in this book only, choose it in Role in this book. Book default gives them the default access of the book.

An admin of a book can change the roles in that book. A Books admin can change every book. See Archived books for what an archived book keeps.

## Rename, archive or delete a book

In Settings, then Books, choose the action on the row of the book: Rename, Archive or Unarchive, Delete, or Members. Only a Books admin sees these actions. A book admin who is not a Books admin sets member roles in the Access section of the book. To delete a book, type its name to confirm. You can delete only a book that has no records, and never the last book. A record is any row in the book except the chart of accounts and the book's settings. For example, transactions, documents, customers, vendors, products, tax rates, tax agencies, bins and attachments are records. A book that is set up and has no records deletes with its chart and settings.

A copied book has copied records. Products, tax rates and their tax agencies count. Delete them first, then delete the book.

## Archived books

An archived book stays in the book switcher, in the Archived group. You can open it and read it. Nobody can change its data, its admins included.

A Books admin still sees Settings, then Books, in an archived book. A book admin still sees Access and the member roles. To change the book again, a Books admin chooses Unarchive on its row in Settings, then Books.

## Delete the book you are in

You can delete the book that is on screen. When you delete it from its own Settings, Books opens another book. If you delete it from the app Settings, you stay where you are. When you go back to Books, it opens another book. If the book still has records, Books refuses and the dialog says why.

## Books in Settings

The Company, Accounting, Sales, Purchases, Numbering and 1099s settings belong to one book. The logo is also per book. In the Books group of the app Settings, a Book picker shows when you can read two or more books. It marks archived books. Choose the book there first. This does not change the book that Books shows. See [Settings](help://books:settings).

## Search across books

Search finds records in each book that you can open. A search result from another book opens in that book. A note, "Opened in" and the name of the book, tells you which book opened.

## From the command line

Each `tinycld books` command acts in one book. To choose it, add `--book <slug>`. To set a default for the current context, run `tinycld books use <slug>`. To see your books, run `tinycld books list`. See [Books from the command line](help://books:command-line).
