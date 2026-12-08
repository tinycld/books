---
title: Settings
summary: Company details, the close date and overrides, sales deposits and the default message, purchase lines, document numbering, 1099s, and who can open Books.
tags: [settings, close date, override, sales, default message, purchases, purchase lines, numbering, 1099s, access]
order: 20
---

Each book has its own settings. See [Books for more than one company](help://books:books-and-companies). In the app Settings, a Book picker shows above a Books panel when you can read two or more books; choose the book there.

Books settings open from two places, and both show the same sections: Settings in the Books sidebar, and, for an organization owner or admin, the Books group of the app's Settings. A Books admin who is not an organization owner or admin uses Settings in the Books sidebar.

To close the books through a date, open Settings, choose Accounting, turn on Close the books and enter the date. People can no longer post entries dated on or before that date. If you move the date earlier or turn the switch off, Books asks you to confirm that closed periods will reopen.

To let someone post into a closed period, open Settings, choose Accounting and press Grant an override under Close the books. Pick the person, give a reason of at least 3 characters and choose how long it lasts. Only a person with Bookkeeper or Admin access can receive an override. The override ends by itself when its time is over. To end it early, press Revoke on its row. Past overrides stay under Show past overrides, without actions. A person who holds an override sees it in Settings with the reason.

A Books admin also needs an override to post into a closed period. When Books refuses the post of an invoice, a bill or another sales or purchase document because of the close date, an admin sees **Override the close date** below the message. Press it, give a reason and choose how long the override lasts, then post again. The override is in the same list in Settings.

Books also refuses the edit of a posted invoice or bill that would change cash-basis amounts in a closed month. This occurs when a payment dated in the closed period pays a document dated after it, and the edit changes the accounts or the amounts that the payment counts. The message names the document and the first month that would change. With an override, the edit posts.

## Company details

To change company details, open Settings and choose Company. Enter the legal business name, tax ID, address, phone, email and website, then press Save. Books uses one currency, US dollars. The brand color is set in the organization settings. The logo is set for each book: press Upload logo to add one, or Remove to go back to the organization logo. PDFs and customer pages use the logo of the book, or the organization logo when the book has none. To see how documents print with these details, press Preview PDF. See [Printed documents](help://books:documents). If you only have read access, you see the details but cannot change them. To set up Books for the first time, see [Set up Books](help://books:setup-wizard).

## Fiscal year

To change the month the fiscal year starts, open Settings, choose Accounting, pick the month and press Save.

## Inventory costing method

To choose how Books costs the inventory you sell, open Settings, choose Accounting, pick FIFO (first in, first out) or Average cost under Inventory and press Save. Everyone with Books access sees the method; only a Books admin can change it.

You can change the method only until the first inventory transaction posts. After that, the card shows the method as text with "The costing method cannot change after the first inventory transaction posts." Saving an item with opening stock also locks it. To read what each method does, see [Inventory](help://books:inventory).

## Sales

To set how sales receipts deposit and the message new documents start with, open Settings and choose Sales. Everyone with Books access sees the section; only a Books admin can change it. The section has two cards, each with its own Save button:

- Sales receipts: **Sales deposited to**. With Ask (the default), each sales receipt shows Deposit to and you pick the account there. Choose a bank account or an Undeposited funds account to hide Deposit to and deposit every sale to that account. While an account is chosen, Books does not let you make it inactive, delete it, or change it to a type that cannot take deposits.
- Invoices, estimates and sales receipts: **Default message to customer**, at most 4000 characters. New invoices, estimates and sales receipts start with this message, and you can change it on each one. A change does not touch documents that you already made.

For more, see [Sales receipts](help://books:sales-receipts).

## Purchases

To choose which line tables new bills, expenses and vendor credits show, open Settings and choose Purchases. Everyone with Books access sees the section; only a Books admin can change it. The Bills, expenses and vendor credits card has one setting, **Purchase lines**, with its own Save button:

- Accounts and products (the default): a new bill, expense or vendor credit shows Account details and Product and service details.
- Accounts only: a new bill, expense or vendor credit shows Account details only.
- Products only: a new bill, expense or vendor credit shows Product and service details only.

The same setting decides the tables of a new purchase order.

A table that the setting hides still shows on a bill, expense, vendor credit or purchase order that already has lines in it, so editing an older one never loses lines. For more, see [Bills](help://books:bills), [Expenses](help://books:expenses), [Vendor credits](help://books:vendor-credits) and [Purchase orders](help://books:purchase-orders).

## Numbering

To change how entries are numbered, open Settings and choose Numbering. Each document type has a card with a prefix and a next number, such as Invoices and Estimates. A new prefix applies to entries posted from now on (on the Estimates and Purchase orders cards, to estimates and purchase orders saved from now on, because each takes its number when you first save it), and numbers already issued do not change. The next number can move forward only, so it never repeats a number. If a number is already used, Books shows a message under Next number.

The **Statements** card numbers customer statements. A statement takes its number when it is saved, so a preview uses none, and its next number cannot be set at or below the number of a stored statement. See [Customer statements](help://books:statements).

## 1099s

To set up 1099 reporting, open Settings and choose 1099s. The section has three cards:

- Reporting threshold: the amount that the 1099 report will use, when it is available. Only a Books admin can change it.
- Accounts reported on 1099s: the 1099 box of each expense account. A bookkeeper or an admin can change the boxes.
- 1099 vendors: the vendors that you track for 1099, with the last four digits of each tax ID, or Missing tax ID. Choose a vendor to open it.

For the full steps, see [1099 tracking](help://books:1099-tracking).

## Access levels

To change who can use Books, open Settings and choose Access. Only an admin of the book sees this section. Each person has one of four levels:

- None: Cannot open Books.
- Read-only: Can see everything and change nothing.
- Bookkeeper: Can enter and post entries and manage accounts. Cannot change settings, except the 1099 boxes of accounts.
- Admin: Everything a bookkeeper can do, plus settings, access, and close-date overrides.

Organization owners and admins always have Admin access, and their rows are locked. You cannot change your own access. A Books admin who is not an organization owner or admin can only switch a bookkeeper to admin and back. To search, type a name or an email address.

Each person's row shows where the level comes from: Organization role, Core access, Books admin, Role in this book or Book default. To set a role in this book only, choose it in Role in this book. Choose Book default to use the default access of the book. In an archived book, a book admin keeps Access and the member roles, and the organization-wide level is off there.

## Books

To make, rename, archive or delete a book, open Settings and choose Books. Press New book to create one. Each row has Rename, Archive or Unarchive, Delete and Members. To delete a book, it must have no records and must not be the last book, and you type its name to confirm. An archived book is read-only. Books admins see this section also inside an archived book. See [Books for more than one company](help://books:books-and-companies).

To work with accounts, see [Chart of Accounts](help://books:chart-of-accounts).
