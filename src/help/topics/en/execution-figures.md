---
title: Reading the figures in Execution
section: estimate
order: 81
keywords: previous terms, total complete, still to do, remaining, contract sum, direct costs, all terms, overview, over the estimate, overrun, value of the work, markups
---

This page explains what the columns and totals in **Execution** mean, and how the amounts relate to the contract sum. Filling in a term is explained in [Execution: record the work per term](help:execution).

## The columns

| Group | What it shows |
| --- | --- |
| **Estimated** | Quantity, unit, unit price and amount from the estimate |
| **Previous terms** | How far the item was before this term, as a percentage |
| **This term** | The amount this term alone adds |
| **Total complete** | The state up to and including this term: percentage, quantity and amount |
| **Still to do** | The estimated amount minus what is complete |

The first term has no terms before it, so **Previous terms** is left out there. A chapter shows no quantities, because quantities of different items do not add up.

When more is done than was estimated, **Still to do** drops below zero and is shown in a warning colour. The choice **Over the estimate** in the list above the table shows only those items.

## What the amounts are

The amount of an item is the value of the work done at the prices of the estimate, without markups. It is not what was spent: the app does not know your invoices or hours.

## The two total rows

- **Total · Direct costs** adds up the items: the value of the work at estimate prices.
- **Contract sum excl. VAT** shows the same progress at the level the client pays at, so with the markups. With agreed variations this row is called **Contract sum after variations**, also in the report **Progress**. The app converts the direct costs in proportion to the contract sum.

As long as you have not entered a contract sum, the view uses the total of the estimate excluding VAT, with markups and rounding: the amount **Estimate · excl. VAT** at the top of the screen. To enter the agreed sum, go to **Budget › Project details**, open the **Contract** card and fill in **Contract sum excl. VAT (€)**; the sign is that of your currency. Make the field empty to follow the estimate again.

## All terms next to each other

Click **All terms**, the first tab, to see every term in one table: the estimated amount, the amount of each term, **Total complete**, the percentage and **Still to do**. This table is for reading only. Click a term in the heading to open it.

## Items that left the estimate

When an item with recorded quantities is deleted from the estimate, or is not part of the chosen variant, a line above the table says how many such items there are. They no longer count in the amounts.
