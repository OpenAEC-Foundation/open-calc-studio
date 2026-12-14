---
title: Keep track of variations in Execution
section: estimate
order: 85
keywords: variation, variations, extra work, omitted work, change order, variation order, agreed, contract sum after variations, lay down the contract, deviation, payment certificate
---

During construction, work is added or dropped. In **Execution** you record that as variation orders. Only an order the client agreed to counts on the payment certificate.

## Laying down the contract

To recognise variations, the contract has to be fixed: the contract sum and every item with its quantity and price.

- That happens by itself when you lock the first term.
- To do it earlier, open the tab **Variations** and click **Lay down the contract now** below the table.
- As long as no term is locked, **Lay down again** takes the contract as it is now.

The contract sum itself keeps coming from the card **Contract**. The contract that was laid down serves to see what changed since.

## Adding an order

1. Open **Execution** and click the tab **Variations**, to the right of **New term**.
2. Click **Add order**. The number, such as VO-01, follows by itself; you can change it.
3. Type a description.
4. Under **Belongs to**, choose the chapter of the estimate that holds the work. The amount then follows from that chapter.
5. If the order belongs to no chapter, leave **amount only** and type the amount. Omitted work is a negative amount.
6. Once the client agrees, fill in the date under **Agreed on**.

Tip: put extra work in a chapter of its own in the estimate. Then you fill in its progress in the terms like any other work.

## What the payment certificate does

| Order | Contract sum after variations | Value of the work |
| --- | --- | --- |
| With chapter, agreed | Counts | The work in that chapter counts |
| With chapter, not agreed yet | Does not count | The work in that chapter stays out |
| Amount only, agreed | Counts | Does not change |
| Amount only, not agreed yet | Does not count | Does not change |

The payment certificate then has two more lines below the contract sum: **Variations, agreed** and **Contract sum after variations**. The line below the table in **Execution** and the advance payment also count with the contract sum after variations. See [Payment certificate: what the client pays for a term](help:execution-certificate).

With a milestone schedule, the milestones are taken of the original contract sum. The work of agreed orders with a chapter comes on top.

## Deviations without an order

If an item differs from the contract that was laid down and belongs to no order, that shows below the table. Click the line to see the items: a new item, another quantity or another price.

Such work counts as contract work: the contract sum is then spread over more work, and a higher price does not bring in more. If it is extra work, put it in a chapter of its own and make an order for it.

## Locked terms

A locked term keeps the variations as they stood that day. An order you add or change later counts from the first open term on. See [Lock a term in Execution](help:execution-lock).
