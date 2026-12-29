---
title: Terms: how far the work is
section: execution
order: 10
keywords: progress, term, measurement lines, measuring, take-off, period, month, instalment, interim valuation, percent complete, work done, state of the work, payment, settle, site, construction, completed
---

Use this page once the work has started and you want to record, per period, how far each item is. You fill in a percentage, a quantity or an amount per item, and the app shows what the work done is worth. The estimate itself does not change.

## Every term in short

1. Click **New term** and check the period.
2. Fill in how far the work is, per item.
3. Check **Payable incl. VAT** in the panel on the right.
4. Click **Lock**.
5. Click **Open payment certificate**, make the PDF and send it to the client.

## Open the view and start a term

A term is a period, usually a month, over which you record the state of the work.

1. Click **Execution** in the navigation on the left.
2. Click **New term**. A small panel opens under its tab.
3. Type a name in **Term name** if you want one.
4. Check **Period from** and **Period to**.
5. Click **Close**.

The app proposes the period: up to today, starting the day after the previous term ended. In the first term **Period from** is empty. If the previous term ran up to today or later, **Period to** is empty.

Each term is a tab above the table. Click the tab of the term you are in to change its name or period again. **Delete term** in the same panel removes the term and its quantities, after a confirmation; `Ctrl+Z` brings it back.

To the right of the table is the **Payment certificate** panel: what the client pays for the term; see [Reports for the client in Execution](help:execution-certificate). At the bottom of the table you add [extra and omitted work](help:execution-variations) and [milestones](help:execution-milestones).

The first term also keeps the estimate as the contract. What you change in the estimate later does not change what was agreed.

## Fill in the work done

Every item has four fields. Fill in the one you know; the others follow.

| Field | What you type |
| --- | --- |
| **%** under **Total complete** | How far the item is in total, up to and including this term |
| **Qty** under **Total complete** | The quantity done in total, up to and including this term |
| **Qty** under **This term** | The quantity this term alone adds, for example 20 of the 869 m² |
| **Amount** under **This term** | What this term alone adds, in money |

Does the table not fit on your screen? Scroll it to the right, or fold the panel **Payment certificate**.

- `Enter` or the down arrow stores the value and moves to the item below; the up arrow stores it and moves up. Clicking elsewhere stores it too. `Esc` puts back what was there, as long as you are still in the field.
- Make a field empty to record nothing for this term; the item stays where the earlier terms left it. A `0` in **%** or **Qty** is different: this term then takes off what earlier terms recorded.
- Text the app cannot read stays in the field, marked, and nothing is stored.
- The **%** field is switched off for an item with nothing estimated, and **Amount** for an item without a price. On work that is dropped entirely you fill in nothing more; see [Extra and omitted work](help:execution-variations).
- `Ctrl+Z` undoes the last change.

### A whole chapter at once

Type a percentage in the **%** field of a chapter to set all items below it to that percentage. An item that was already further in an earlier term stays as it is. So does an item with measurement lines in this term: it follows its lines.

### Measuring with measurement lines

If you measured the work of this term, you can record the measurement itself instead of only its outcome.

1. Click the arrow in front of the description of the item. Room for the measurement lines opens below the item.
2. Click **Add row**.
3. Type a description and fill in **Count**, **Length**, **Width** and **Height**. Leave empty what does not take part; a negative number subtracts, for an opening for example.
4. Repeat this for every measurement.

The outcome of every line is in the column **Qty** under **This term**, right below the quantity of the item. At the bottom is **Sum, the quantity of this term**: that is what the term adds to the item.

With measurement lines you no longer type in the item itself: it shows calculated figures. After its name it says how many lines there are, for example **Measurement lines: 2**, also when they are folded in. Click the quantity of the item under **This term** to fold out the lines and go to the first one.

- If you had already typed a quantity for this term, the first line takes it over in **Count**.
- **×** behind a line removes it. When all lines are gone, the item starts at nothing again in this term and you type in the item itself again.
- Measurement lines belong to one term: the next term starts without any. They are separate from the measurement lines in the estimate.
- On the report **Progress** the measurement lines of the term stand small under their item.

## Show only some items

The list in the top left corner of the table chooses which items you see: **All items**, **Not started**, **In progress**, **Complete**, **Over the estimate** or **With work this term**. The number behind each choice counts its items. The arrow next to **Description** folds all chapters in or out.

## Change an earlier term

Click the tab of an earlier term to correct it. A line above the table reminds you that a change there shifts the totals of later terms. **Go to latest term** takes you back. A locked term cannot be changed: see [Lock a term](help:execution-lock).

What the columns and totals mean is explained in [Reading the figures in Execution](help:execution-figures).
