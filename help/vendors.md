---
title: Vendors
summary: Create, edit, find, make inactive and delete the vendors you buy from.
tags: [vendors, payment terms, expense account, inactive, delete, custom fields]
order: 31
---

A vendor is a person or a company that you buy from. To see your vendors, choose Lists in the sidebar and pick the Vendors card. Books opens on the Dashboard the first time. On a phone, Books opens where you left it. To get back to Lists on a phone, choose All lists at the top of the Vendors list. You can also swipe in from the left edge of the screen to open the Books menu, then choose Lists. A read-only user can open vendors but cannot change them. To see what you owe each vendor, press Reports at the top of the Vendors list and choose A/P Aging. To read it, see the [A/P Aging report](help://books:reports). To see what you owe each vendor in one figure, press Reports and choose Vendor Balance. To read it, see the [Vendor Balance report](help://books:reports). To see what you spent with each vendor in a period, press Reports and choose Expenses by Vendor. To read it, see the [Expenses by Vendor report](help://books:reports). To see what you paid each 1099 vendor in a calendar year, press Reports and choose 1099 Summary and Detail. To read it, see the [1099 Summary and Detail report](help://books:reports).

## Find a vendor

To find a vendor in the list, type in the search field above the list. The list shows the vendors whose code, display name, company, email or phone contains the text. In the list search, `%`, `_` and `\` split the text into parts that must all appear, and the list search ignores case for the letters A to Z only, while the app search ignores all case and accents. The list loads more vendors as you scroll down.

To find a vendor from anywhere in the app, use the app search. Search finds vendors by code, display name, company, email or legal name. Search never finds a vendor by its tax ID. It matches words that start with what you type, so “harb” finds “Harbor Freight Logistics” but “bor” does not, and it ignores case and accents. Choose a result to open that vendor.

## Create a vendor

To create a vendor, choose New vendor above the list, or choose New and pick Vendor. New is at the top of the sidebar; on a phone, New is the round + button. Type a display name, which is the only field you must fill in.

Display names must be unique among vendors, and case is ignored, so “Acme” and “ACME” are the same name. A vendor and a customer can have the same name.

Choose Save to save the vendor and open the vendor's page. To save it and start the next vendor at once, choose Save and new.

## Edit a vendor

To edit a vendor, choose its row in the list to open the vendor's page, or open the menu on its row and choose Edit to open the page on the Details tab. You edit the Details and Notes tabs in place. When you change a field, Save and Cancel show in a bar at the bottom of the page, on every tab. Choose Save, or press ⌘S, to write your changes and stay on the page. Only the fields you changed are written. To select the Transactions tab press ⌥1, to select the Contacts tab press ⌥2, to select the Details tab press ⌥3, and to select the Notes tab press ⌥4. For the whole page, its balance and its New transaction menu, see [Vendor pages](help://books:vendor-pages).

To throw your changes away, choose Cancel or press Esc, then choose Discard. If you try to leave a vendor that has changes that are not saved, Books asks "Discard changes?" first. Choose Keep editing to go back to the page, or Discard to leave without saving. When nothing is changed, Esc goes back to the list.

On a very wide window, an open vendor's page shows beside the list of names, and the list stays in use. A new vendor opens in a panel beside the list. On a smaller window or a phone, the vendor opens as its own page over the list. If you make the window wider or narrower, the open vendor moves between the two and keeps what you typed.

## Codes

Each vendor has a code: a short name that you type to find the vendor quickly. A code has 2 to 15 capital letters, digits or dashes, and starts with a letter or digit. For example, the code of Aspen Ridge Dental is `ARD`.

- When you type the name of a new vendor, Books fills in the Code field. The code is the first letter of each word in the name, or the whole word when the name has one word. When another vendor has that code, Books adds `-2`, `-3` and so on.
- To use a different code, type it in the Code field. Books then keeps your code when you change the name. Letters change to capital letters as you type.
- When you leave the Code field empty, Books makes the code from the name when you save.
- No two vendors can have the same code. A customer or a product can have the same code as a vendor.
- To find a vendor, type its code in any field where you choose a vendor, in the list search, or in the app search.
- The address of the vendor's page ends with its code. When you change the code, links that you saved with the old code no longer open the vendor.

## Payment terms and account number

Payment terms tell when you usually pay this vendor. Choose None, Due on receipt, Net 10, Net 15, Net 30 or Net 60.

Account number is your account number with this vendor, for example the number on their invoices.

## Default expense account

The Default expense account is the account that a purchase from this vendor usually goes to. The list offers your active accounts. It does not offer inactive accounts, Accounts receivable or Accounts payable.

If the account you chose becomes inactive later, the vendor keeps it until you change it.

## Track payments for 1099

If you send a vendor a 1099 form, turn on Track payments for 1099 on the vendor. Then fill in the Legal name, Tax ID type and Tax ID from the vendor's W-9. For the full steps, see [1099 tracking](help://books:tracking-1099).

## Make a vendor inactive

To hide a vendor that you no longer buy from, open the menu on its row and choose Make inactive. Inactive vendors do not show in the list. To see them in the list, turn on Show inactive. To use a vendor again, open the menu on its row and choose Make active.

## Delete a vendor

To delete a vendor, open the menu on its row and choose Delete, then choose Delete in the dialog. A deleted vendor cannot be restored, so the delete cannot be undone. If you delete the vendor that is open with changes that are not saved, the dialog tells you that those changes will be lost.

A vendor that is on a bill, draft, posted or void, cannot be deleted: make it inactive instead. A vendor that is on an expense, in any status, cannot be deleted either: make it inactive instead. The same is true for a vendor that a journal line names, and for a vendor that is on a vendor credit or a vendor refund. See [Vendor credits](help://books:vendor-credits) and [Vendor refunds](help://books:vendor-refunds).

Books refuses to delete a vendor that is the preferred vendor of more than 2,000 products. Make it inactive instead.

If you only want to stop using a vendor, make it inactive instead.

## Custom fields

An admin can add custom fields to a vendor form in Settings → Forms. Custom fields show on the Details tab of each vendor that uses the form they were added to, and before Notes on a new vendor. New vendors use the default form.
