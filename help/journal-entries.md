---
title: Journal entries
summary: Create, post, edit, reverse and void journal entries.
tags: [journal entries, post, reverse, void, ledger]
order: 26
---

A journal entry moves money between accounts. Each entry has a date, a memo and two or more lines. Every line has an account and an amount on the debit or credit side. Debits must equal credits before you can post. To move money between bank, card, asset, liability or equity accounts, use a [transfer](help://books:transfers).

To see all entries, choose Journal Entries in the sidebar. Use the filters above the list to narrow it by status, search or date range. The search looks for words in the number and in the memo. The last word that you type also finds the start of a word: "off" finds "office", but "fice" does not. Type each word before it in full. Type a number as the list shows it. The newest date is at the top. Entries of the same day are in the order in which they were made, not in the order in which they were posted. A read-only user can open entries but cannot change them.

## Create an entry

To create an entry, choose New journal entry in the list, or choose New entry in an account register or in the menu of an account. In a web browser on a wide screen, the Date field has focus when the form opens. Set the date and the memo. Pick an account for each line and type an amount in the Debit or Credit column. An entry can have up to 1,000 lines. To add a line, choose Add line under the last line, or press Enter in the memo of the last line.

The strip under the lines shows Debits, Credits and the balance. If the two sides differ, it shows "Out of balance by" and the difference. Fix the amounts until it shows "In balance". An entry needs an amount on at least two lines.

## Save a draft

To keep your work and come back later, choose Save draft. A draft has no number and does not change any balance. To continue, open the draft from the list. To remove it, open the menu on its row and choose Delete, or open the draft, choose More and then Delete draft. Deleting a draft cannot be undone. The journal form cannot edit a draft transfer or a draft opening balance: you can open or delete it.

## Without a connection

Save draft, Post, Void and Reverse need a connection. Without one, Books does not save anything and says so. What you typed stays on this device until you close or reload the app, or sign out. When the connection is back, choose Save draft or Post again. Books makes one entry, also when it saved your first try and could not tell you.

If the entry is posted and it does not have your last changes, Books says so and keeps what you typed. This can happen when an answer did not reach you, or when another person posted the draft. To change the posted entry, open it and choose Edit. If another person deletes the draft while you have text that is not saved, Books says so and keeps the text until you leave.

## Post an entry

To post an entry, choose Post. The entry gets its number (for example JE-1046) and starts to count in the balances and in the registers of its accounts. Books refuses to post into a closed period, which is any day on or before the close date, unless an admin gave you a close-date override that has not expired. Without one, Books shows the close date and the date of the entry. Ask an admin for an override, or change the entry date to a day after the close date.

While a post is on its way, you cannot change the fields or the lines.

To post and start the next entry at once, choose Post & new. On a phone, it is in the More menu.

## Leave without saving

Cancel leaves the form. If you changed something, Books asks first. Any other way out of a form with unsaved changes asks the same question first: the Back link and the browser's Back or Forward button. Choose Keep editing to stay with your changes, or Discard to go on. If you reload or close the browser tab, the browser asks.

## When someone else changed the draft

If another person saves a change to a draft while you have it open, Books refuses your next Save draft or Post and shows "This entry changed after you opened it." Nothing is posted, and what you typed stays on the screen. A refused Save draft saves nothing, and a refused Post of a saved draft saves nothing. But when you post a new entry, Books saves it as a draft before it posts it. If Books then refuses the post, that draft stays saved.

To see their changes, choose Load the current entry. This replaces what you typed, so copy anything you want to keep first. Review the entry, then save or post again. If Books cannot load the entry, it tells you and keeps what you typed. Choose Load the current entry again.

## Set an auto-reverse date

To have Books reverse an entry on a later day, type a date in Auto-reverse on. The date must be after the entry date. If the books are closed through a date, the auto-reverse date must also be after that close date. When that day comes, Books posts the reversing entry.

A posted entry shows the state of its reversal in Auto-reverse on:

- **Will reverse on** a date: Books has not reversed the entry yet. Books posts reversals each hour. A reversal posts when its day starts (midnight UTC). If you post the entry after that, the reversal posts at the next full hour.
- **Reversed on** a date, with the number of the reversing entry.
- **The automatic reversal did not post**: its day came and Books did not post the reversal. The journal list marks the entry with "Reversal overdue". To correct it, reverse the entry yourself or void it.
- **Not reversed**, with the number of the reversing entry that someone voided. Books does not reverse the entry again.

Nobody posts an automatic reversal, so the entry shows no poster. The audit log records it as created by the system, with the entry it reverses.

## Edit a posted entry

To edit a posted entry, open it and choose Edit, or choose Edit in the menu of its row. The form opens with the posted figures and a notice. The form is a copy: the original stays posted and your books do not change until you post. Save draft keeps your changes for later. When you post, the new entry replaces the original under the same number, and the original is voided.

## Reverse an entry

To reverse a posted entry, open it and choose Reverse, or choose Reverse in the menu of its row. A dialog asks for the reversal date and a memo. The date cannot be before the entry date. It starts as the first day of the next month, or today if that is later. Choose Reverse entry. Books posts a new entry that swaps every debit and credit, and opens it. An entry that is already reversed cannot be reversed again.

A transfer cannot be reversed, and the journal cannot edit it. To remove its effect, void it.

## Void an entry

To void a posted entry, open it and choose Void, or choose Void in the menu of its row. Books posts a reversing entry in the original period and marks the entry as Void. The number is kept. Both entries stay in the registers, and both count in the balances.

A line of a journal entry can settle a line of another entry, for example a payment line that pays an invoice line. No Books screen sets this link: a program that writes to Books through the API sets it, for example an import. While a line of a posted entry settles a line of this entry, Books refuses the void, for example "Journal entry JE-1046 has a line that entry JE-1050 settles. Void entry JE-1050 first." Void the entry that the message names, then void this entry. Books refuses the post of an edit of such an entry with the same message, because the edit voids the original. Reverse is not refused: after a reversal, the open items show the settling line as an open amount.

## Keyboard shortcuts

On the journal entry form (a new entry, a draft, or an edit of a posted entry):

- ⌘↵: Post
- ⌘⇧↵: Post & new
- ⌘S: Save draft
- Esc: Cancel
- ⌘⌫: Delete draft (a saved draft only)
- ⌥↵: Add line

On a posted entry:

- E: Edit
- V: Void
- R: Reverse (when the entry can be reversed)

The form keys also work while the cursor is in a text box, for example a date, an amount or the memo. E, V and R do not work while the cursor is in a text box. If a menu or dialog is open, Esc first closes it. While a dialog is open, the other keys do nothing.

To see all shortcuts, press ? when the cursor is not in a text box.

## Who can do what

With bookkeeper access you can create, post, edit, reverse, void and delete drafts. With read-only access you can open and read entries. The menu on a row shows only the actions that fit the entry:

- A draft can be opened or deleted.
- A posted entry can be opened, edited, reversed and voided. Reverse is hidden once a reversal exists.
- A posted transfer can be opened and voided, but not reversed.
- A posted opening balance can be opened, reversed and voided, but not edited.
- A posted reversal or auto reversal can be opened, reversed and voided, but not edited.
- A void entry can only be opened.
- A void reversal entry (the reversing entry that a void creates) can only be opened. You cannot edit, reverse or void it.
- An entry that a document posted, for example an invoice, can only be opened.

To read the account side of entries, see [Account register](help://books:account-register). To move around Books, see [Moving around Books](help://books:navigating-books).
