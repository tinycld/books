---
title: Inventory
summary: Count the goods you buy and sell, see what they cost, and choose FIFO or average cost.
tags: [inventory, stock, quantity on hand, cost of goods sold, FIFO, average cost, reorder point, low stock, item page]
order: 33
---

To track the goods you buy and sell, create each one as an Inventory item. Books then counts how many you have and what they cost: a purchase adds to the quantity on hand, and a sale takes from it and posts the cost of the goods sold.

## Create an Inventory item

To create an Inventory item, choose New product or service above the list of products and services, or choose New and pick Product or service, then choose the type Inventory. Type a name and fill in the fields. For the fields that every product has, see [Products and services](help://books:products-services).

An Inventory item has these fields:

- **Inventory asset account**: the account that holds the value of the stock. It must be an Other current asset account. If you choose none, Books uses the Inventory asset account of your chart, and creates that account when the chart has none. You cannot change the account after the item has stock transactions.
- **Cost of goods sold account**: the account that the cost goes to when you sell the item. The list shows your active Cost of goods sold accounts only. A new item starts with the first active Cost of goods sold account of your chart, and you can pick another. If you choose none, Books uses the first Supplies and materials Cost of goods sold account when you save the item, and creates a Cost of goods sold account when the chart has none of that kind.
- **Preferred vendor**: the vendor you usually buy the item from.
- **Reorder point**: the quantity on hand at which you buy more. See Low stock below.
- **Default bin**: the [bin location](help://books:bin-locations) that a purchase or a sale of the item moves its stock in. The field shows while the book has a bin location.
- **Cost**: what you usually pay. A bill or an expense line starts with this rate.

An Inventory item is always purchased, so the form has no I purchase this from a vendor switch. A new Inventory item starts taxable. An item keeps its type: an Inventory item cannot become another type, and another item cannot become an Inventory item.

## Opening stock

If you already have the item when you start, enter Opening quantity, Opening value and Opening stock as of. Opening value is the total cost of the opening quantity, not the cost of one. Opening stock as of is the date the stock is counted on; it is required when you enter an opening quantity. Books posts the opening stock to the inventory asset account against Opening Balance Equity.

The opening stock shows in Journal Entries as an entry of the type Inventory adjustment. That entry has no Edit and no Void: to change it, change the opening fields of the item and save the item. Books then posts the entry again.

Saving an item with an opening quantity is an inventory transaction: it locks the costing method. Choose the method first: see The costing method below.

## Quantity on hand

To see how many you have, open the item. Its page shows On hand, On PO, Stock value and Average cost (or Next cost under FIFO) over the tabs Stock, Bins and Details; the Stock tab lists the item's movements, newest first, and the Bins tab shows how many each bin location holds and the recent moves between them. While the book has a bin location, Move stock (M) on the item page moves a quantity from one bin location to another; it changes no cost and no journal entry. See [Bin locations](help://books:bin-locations). The quantity on hand is not on the form, and you cannot type it: Books sets it from the transactions you post. To change it after a count or a loss, press Adjust stock (A) on the item page: see [Inventory adjustments](help://books:inventory-adjustments). A quantity can have up to 2 decimals.

To move between the tabs, press ⌥1 (Stock), ⌥2 (Bins) or ⌥3 (Details).

These transactions change the quantity on hand when you post them:

- A [bill](help://books:bills) or an [expense](help://books:expenses) with the item on a product line adds to it, at the rate of the line. The line debits the inventory asset account, not an expense account.
- An [invoice](help://books:invoices) or a [sales receipt](help://books:sales-receipts) takes from it. Its journal entry also moves the cost of the goods from the inventory asset account to the cost of goods sold account.
- A [credit memo](help://books:credit-memos) or a [refund receipt](help://books:refund-receipts) puts the returned goods back. A return that comes from a sale comes back at the cost of that sale: when you return all the units of the sale, your inventory gets back the full cost that the sale took out. Another return comes back at the last known cost of the item.
- A [vendor credit](help://books:vendor-credits) takes out the goods you return to the vendor.
- An [inventory adjustment](help://books:inventory-adjustments) adds to it or takes from it, for example after a stock count.

A draft changes nothing. When you void a transaction, Books takes its stock change back.

## On purchase order

A [purchase order](help://books:purchase-orders) does not change the quantity on hand: the stock comes in only when you post the bill made from the order. Until then, Books counts the quantity on PO of each product: the quantity on the open purchase orders that is not received yet. When a posted bill receives a line of an order, or an order is closed, the quantity on PO goes down. To see it, open the item: its page shows it as On PO ("—" when nothing is on order). To see the quantity on PO of every item, open the Stock Status report: its On PO column shows it (see [Inventory reports](help://books:inventory-reports)). You can also build a report over Products with its field On purchase order (see [Reports](help://books:reports)), or run `tinycld books products show` (see [Command line](help://books:command-line)).

## Low stock

An item is low when its reorder point is above 0 and its quantity on hand is at or below the reorder point. The quantity on PO does not count. A low item shows the badge Low stock on its page, and "Low · 3 on hand" (with its own quantity) in the list of products and services. The chip Low stock of that list shows only the low items (see [Products and services](help://books:products-services)). To set the reorder point, open the item, choose the Details tab, type the Reorder point and save. Books works out again if the item is low each time its quantity on hand or its reorder point changes.

To see every low item in one place, open the Low stock widget of the [Dashboard](help://books:dashboard): it counts the low, active items and lists the five furthest below their reorder point. To see where the low stock is and who you buy it from, open the Stock Status report and choose Low stock only in its Show chip (see [Inventory reports](help://books:inventory-reports)).

## Bundles with Inventory items

A bundle can hold Inventory items. When you pick the bundle on an invoice or a sales receipt, Books adds one line for each item in the bundle, so the sale takes each Inventory item from its own quantity on hand.

## Selling more than you have

You can sell more of an item than its quantity on hand. The line then shows a note under the product, for example "Quantity on hand is 3. You can post this sale; the quantity on hand goes below zero." The note does not stop you: choose Post as usual. Two lines of the same item are counted together.

Books posts the cost of such a sale at the last cost it knows for the item. When you post the next receipt of the item (a bill, an expense or a return from a customer), or when you change its opening stock, Books works out the cost again and posts the difference by itself.

## The costing method

The costing method decides which cost a sale takes:

- **FIFO (first in, first out)** takes the cost of the oldest stock first.
- **Average cost** takes the average cost of the stock on hand.

You choose the method in setup, and a Books admin can change it in Settings: open Settings, choose Accounting, pick the method under Inventory and press Save. See [Settings](help://books:settings).

You can change the method only until the first inventory transaction posts. After that the method is locked, and Settings shows it as text with "The costing method cannot change after the first inventory transaction posts." Saving an item with opening stock also locks it, so choose the method before you save the first item that has an opening quantity. A change of method later would change the cost of every sale already in your books.

## What the stock is worth

To see the quantity and the value of each item on a day, open the Inventory Valuation Summary. To see each movement of an item with the quantity and the value after it, open the Inventory Valuation Detail, or press Valuation detail on the Stock tab of the item. See [Inventory reports](help://books:inventory-reports).

## When an earlier date changes

If you post, change or void a transaction with a date before other transactions of the same item, the cost of the later sales can change. Books works those costs out again and posts the difference by itself, so the inventory asset account and the cost of goods sold stay right. A change of the item's cost does the same.

Books posts the difference on the date of the sale. If the sale is in a closed period (its date is on or before the close date), Books posts the difference on the date of the transaction that changed the cost. A change of the item's cost posts it on today's date. So a sale in a closed period never stops you from receiving more of the item.

In that case the stock movements of the item show two rows with a quantity of 0 that name the inventory adjustment of the re-cost. The first row, on the date of the earlier transaction, takes the change of the cost out. The second row, on the later date, puts it in. Thus the Inventory Valuation of a closed month does not change, and it agrees with your books on each date.

If that date is in the closed period too, Books does not post the transaction. The message names the transaction and the item whose cost would change, for example "The books are closed through 2026-06-30, so Books cannot re-cost Invoice 1001 for Widget on 2026-06-15." Post the transaction on a later date, or ask a Books admin for a close-date override.
