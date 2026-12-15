---
title: Keep track of variations in Execution
section: estimate
order: 85
keywords: variation, variations, extra work, omitted work, change order, variation order, agreed, agreed by client, contract sum after variations, contract estimate, deviation, payment certificate
---

During construction, work is added or dropped. In **Execution** you record that as variations. Only what the client agreed to counts on the payment certificate.

## Adding a variation

1. Put extra work in the estimate first, in a chapter of its own. Then you fill in its progress in the terms like any other work.
2. Open **Execution** and click the tab **Variations**, to the right of **New term**.
3. Click **Add variation**. The number, such as VO-01, follows by itself; you can change it.
4. Type a description.
5. Under **Chapter in estimate**, choose the chapter from step 1. The amount then follows from that chapter.
6. If it belongs to no chapter, leave **no chapter (amount)** and type the amount. Omitted work is a negative amount.
7. Once the client agrees, fill in the date under **Agreed by client**.
8. With a chapter, the amount is fixed from then on. If another price was agreed, type it in the amount. If you clear the date, the amount follows the chapter again.

A variation that was agreed is only removed after you confirm.

After the first locked term, the list shows the chapters that are new since the contract first, and **Contract work** below them. If you pick a chapter with contract work, the program asks whether you are sure: as extra work it counts on top of the contract sum.

## What you see in the term

- After the name of a chapter it says which variation it belongs to, for example **VO-01 · agreed**.
- Without agreement it says **not agreed yet, does not count**, and the amounts of that chapter are grey.
- Above the table it says how much work without agreement stays off the payment certificate. The button next to it takes you to the tab **Variations**.
- Below the table there are then three lines: **Contract sum excl. VAT**, **Variations, agreed** and **Contract sum after variations**.

## What the payment certificate does

| Variation | Contract sum after variations | Value of the work |
| --- | --- | --- |
| With chapter, agreed | Counts | The fixed amount, in step with the progress of the chapter |
| With chapter, not agreed yet | Does not count | The work in that chapter stays out |
| No chapter, agreed | Counts | The whole amount, at once |
| No chapter, not agreed yet | Does not count | Does not count |

A variation counts from the term the date of agreement falls in: up to and including the last day of the period of that term. A term without a period takes everything that is agreed.

The payment certificate then has two more lines below the contract sum: **Variations, agreed** and **Contract sum after variations**. The advance payment is settled against the original contract sum, in step with the contract work; variations do not change it. See [Payment certificate: what the client pays for a term](help:execution-certificate).

With a milestone schedule, the milestones are taken of the original contract sum. The work of agreed variations with a chapter comes on top.

## The contract estimate and deviations

When you lock the first term, the program keeps the estimate of that moment: every item with its quantity and price. Below the table on the tab **Variations** it says on which day that happened. The contract sum itself keeps coming from the card **Contract**. Without a contract sum there, the program counts with the estimate total without the chapters of variations.

If an item differs from it afterwards and belongs to no variation, you see that above the term and below the table. Click the line below the table to see the items: a new item, another quantity or another price.

Such work counts as contract work: the contract sum is then spread over more work, and a higher price does not bring in more. If it is extra work, put it in a chapter of its own and add it as a variation.

## Locked terms

A locked term keeps the variations as they stood that day. What you add or change later counts from the first open term on. See [Lock a term in Execution](help:execution-lock).
