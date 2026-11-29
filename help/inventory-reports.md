---
title: Inventory reports
summary: See what your stock is worth, how the value of each item moved, what to buy again, and print a sheet to count the stock.
tags: [inventory, valuation, stock status, low stock, reorder point, report, count sheet, bin location, inventory valuation summary, inventory valuation detail]
order: 36
---

To see what your stock is worth, open the Inventory Valuation Summary. To see how the stock and the value of an item moved, open the Inventory Valuation Detail. To see what to buy again, or to print a sheet to count the stock, open the Stock Status. Books also shows the items that are low on the Dashboard, in the Low stock widget. Each report reads the stock movements and the items, not the journal lines, so it changes as soon as you post, void or adjust something, with no Refresh. For the chips and the other parts that every report has, see [Reports](help://books:reports).

## Where the reports are

To open one, choose Reports in the Books sidebar: the three reports are together in the list, after the expense reports. You can also open them from where you work with the stock:

- The **Reports menu** at the top of the Products and services list opens the Inventory Valuation Summary and the Stock Status.
- The Stock tab of an Inventory item has **Valuation detail**, which opens the Inventory Valuation Detail for that item.
- The Bin locations tab has **Count sheet**, which opens the Stock Status as a count sheet. See [Bin locations](help://books:bin-locations).

A link to a report shows only when you can open the report.

## See what your stock is worth

To see the quantity and the value of each Inventory item on a day, open the Inventory Valuation Summary and pick the day with the **As of** chip. The default is today. Each row is one item, with:

- **Quantity**: how many you had at the end of that day. A quantity below zero (you sold more than you had) shows with its minus sign.
- **Avg cost**: the Asset value divided by the Quantity. It is blank when the Quantity is 0 or below.
- **Asset value**: what that stock cost you, as your costing method gave it to each movement. With As of today, the Quantity and the Asset value are the On hand and the Stock value of the item's page.
- **% of total**: the item's part of the total Asset value.

The Total row shows the total Asset value and 100.00%. Quantities of different items do not add up, so the Total has no Quantity. An inactive item has "(inactive)" after its name.

To see the movements behind an item, press its row: it opens, and shows each movement on or before the day, for example "2026-11-03 · Bill 1001". Press a movement to open its transaction. To see the item's movements with the value after each, press its Asset value: the Inventory Valuation Detail opens for that item, from its first movement through the As of day.

To show only some items, press **Add filter**, then **Item**, pick one or more items and press Apply; a line under the date names your picks. **Rows** shows the items With stock (the default) or All items, which adds the active items with no stock. **Order** sorts by Item name, Item code or Largest value. When no item has stock on the day, the report says "No stock on this day".

## See how the value of an item moved

To see each stock movement of each item in a period, open the Inventory Valuation Detail and pick the **Period**. The default is this month to date. Each item has a section:

- **Beginning balance**: what you had and what it was worth at the end of the day before the period.
- One row for each movement of the period, by date, with its **Transaction** (for example "Invoice 1042" or "Opening stock"), its **Quantity**, its **Unit cost**, its **Value** (the change of the stock value), and the **On hand** and **Asset value** after it.
- The total row of the item: the Quantity and the Value of the period, and the On hand and the Asset value at the end.

The Total row at the end adds the Value of the period and the Asset value at the end of every item. Press a movement to open its transaction. To show only some items, press **Add filter**, then **Item**, as on the Summary; **Order** sorts by Item name or Item code. When nothing moved in the period, the report says "No stock movements in this period".

When Books works out a cost again, for example when a bill comes in after you sold more than you had, the earlier rows change: the report shows each movement with the value that it has now, not the value that it had when you first looked. See [Inventory](help://books:inventory).

## See what to buy

To see which items to buy again, open the Stock Status and press the **Show** chip, then choose Low stock only. An item is low when its reorder point is above 0 and its quantity on hand is at or below the reorder point; the quantity on purchase order does not count. Each row of a low item says "Low stock" in its Status, and its Status and On hand are in the warning color.

The Stock Status has one row for each item in each [bin location](help://books:bin-locations) that holds some of it. Stock that is in no bin location shows in "No bin", and an item with no stock shows one row at 0 in its default bin. Each row shows:

- **Bin** and **In bin**: the bin location and how many it holds of the item.
- **On hand**: how many you have of the item in all bin locations. The In bin of an item's rows add up to it.
- **On PO**: how many are on open purchase orders and not received yet. See [Purchase orders](help://books:purchase-orders).
- **Reorder point**, **Status** and **Preferred vendor**.

To see only the items that you buy from some vendors, press **Add filter**, then **Vendor**, pick them and press Apply: the filter reads the item's preferred vendor. Press a row to open the item.

## Count the stock

To count the stock, open the Stock Status and press the **View** chip, then choose Count sheet. The fastest way is **Count sheet** on the Bin locations tab, which opens this view in bin order. The Count sheet shows only the item, the Bin, In bin and a blank **Counted** column to write each count in. Set **Order** to Bin to walk through the stockroom bin by bin: with Order = Bin the bin locations are in number order, so A-2 comes before A-10, and No bin comes last. To count one part of the stockroom, press **Add filter**, then **Bin**, pick its bin locations and press Apply, or choose Count sheet in the row menu of a bin location on the Bin locations tab.

Then export the PDF and print it: the PDF draws a line in each Counted cell to write on. After the count, enter each difference between Counted and In bin as an [inventory adjustment](help://books:inventory-adjustments).

A sort that you pick from the Bin heading also sorts the bin locations in number order, so A-2 comes before A-10, and No bin comes last in both directions. The **Bin** filter lists the bin locations in the same number order.

## The Low stock widget

The Low stock widget of the [Dashboard](help://books:dashboard) counts your low, active Inventory items, in the warning color. It lists the five items furthest below their reorder point, with how many you have and the reorder point of each, and the quantity on PO when some is on order. Press an item to open it. With more than five low items, a last row (for example "2 more items") opens the Products and services list with the Low stock chip on, as **View low stock items** does. **Stock Status report** opens the Stock Status with Low stock only. When no item is low, the widget says "No items are low on stock."

![The Low stock widget on the Dashboard: the count of low items, the five items furthest below their reorder point, the "2 more items" row and the two links.](images/inventory-reports-1.png)

While the book has no active Inventory item, the Dashboard does not show the widget, and Customize lists it with the note "Shows when you have Inventory items." The widget shows no money, so Hide amounts does not change it.

![Customize on the Dashboard of a book with no Inventory item: the Low stock row with the note "Shows when you have Inventory items." under its name.](images/inventory-reports-4.png)

## Download or print a report

To keep or send a copy, press **Export** (on a phone, the entries are under **⋯**) and choose a PDF, an Excel or a CSV file, or **Email report…**. The file holds the columns of the report as you see it: a Count sheet file has the Counted column and no On hand, On PO, Reorder point, Status or Preferred vendor. In the CSV and Excel files, Counted is an empty cell. For more, see [Download or email a report](help://core:reports).
