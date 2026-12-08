---
title: Set up Books
summary: Name your business, choose how it is owned, choose an inventory costing method, and create the starter chart of accounts.
tags: [setup, wizard, chart of accounts, fiscal year]
order: 10
---

To set up Books, open the setup step. In the organization setup it is the Accounting step. If Books was added later, choose Finish setting up Books at the top of the Dashboard or the Lists page. Only a Books admin can run setup. On the Books setup page, other people see "A Books admin must finish setting up Books."

Setup has four parts. The label at the top shows which part you are on, for example "Part 2 of 4".

## Business

Enter the legal business name. It is required and can have up to 200 characters. Then choose the month your fiscal year starts in. The default is January. Books uses US dollars, and you cannot change the currency here.

## Ownership

Choose how the business is owned. This only decides your equity accounts.

- **One owner or partners** creates Owner's equity, Owner's contributions, Owner's draws and Retained earnings.
- **Corporation** creates Common stock, Paid-in capital and Retained earnings.

To change an earlier answer, choose Back, beside Next at the bottom of the card. Your answers stay as you typed them.

## Inventory costing

Choose how Books costs the inventory you sell: FIFO takes the cost of the oldest stock first, and Average cost takes the average cost of the stock on hand. The default is FIFO. If you sell no inventory, keep FIFO.

You can change the method later in Settings, until the first inventory transaction posts. If one has posted already, this part shows the method as text and you cannot change it. Saving an item with opening stock also locks it. See [Inventory](help://books:inventory).

## Starter chart

This part lists the accounts that Books will create, grouped as Assets, Liabilities, Equity, Income and Expenses. To create them, choose the Create button. Its label shows the number of accounts. While it works, Books shows how many accounts it has made. You can change, make inactive or delete accounts later in the [Chart of Accounts](help://books:chart-of-accounts). The Retained earnings account is different: you can rename it and change its number, but you cannot delete it, make it inactive or change its type.

If you want to build your own chart, choose Start with an empty chart. Books saves your business name and fiscal year. When setup finishes, Books creates one Retained earnings account, because every chart needs one. Books creates no other accounts. You can then add accounts one by one or import a file.

## If the book already has accounts

When the book already has accounts and setup was not left half done, this part says that the book already has accounts and that Books will not add the starter chart. Choose Finish setup to save your business name and fiscal year. If the chart has no Retained earnings account, Books creates one when setup finishes.

## One setup for each book

Each book has its own setup. In the app Settings, choose the book in the Book picker, then run the setup of that book. When you make a book with Copy from and copy the chart of accounts, the new book already has accounts, so setup skips the starter chart. See [Books for more than one company](help://books:books-and-companies).

## If an account is refused

If Books cannot create an account, it stops and names the account and the reason. If it could not save your business settings, it says so instead. Choose Try again. Books skips the accounts that already exist and continues. If you leave the page and come back after Books saved your business name, setup opens on the Starter chart part and picks up where it stopped. Start with an empty chart is not offered after a stop. Back is not offered once Books has created an account, so it keeps your earlier answers.

## When setup is done

Books shows how many accounts your book has. Choose Open Chart of Accounts to see them. When opening balances are available, you can also choose Enter opening balances.
