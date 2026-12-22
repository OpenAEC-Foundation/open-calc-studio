---
title: Keep track of variations in Execution
section: estimate
order: 85
keywords: variation, variations, extra work, omitted work, change order, variation order, agreed, agreed by client, contract sum after variations, contract estimate, deviation, payment certificate
---

During construction, work is added or dropped. In **Execution** you record that as variations. Only what the client agreed to counts on the payment certificate.

## Add a variation

1. Open **Execution** and click a term. If there is none yet, click **New term**.
2. In the **Payment certificate** panel on the right, click the heading **Variations** if that part is folded.
3. Click **Extra work** when work is added, or **Omitted work** when work is dropped. A line is added, with its details below it.
4. Type a description.
5. Under **Work in estimate**, choose the work it is about, or leave **none, amount at once** and type the amount.
6. Tick the line once the client has agreed. Only then does it count.

The arrow in front of a line folds its details out or in. There you also change the number and the kind, and **Counts** says whether and from when it counts. **Remove variation** is there too; if the client agreed already, the app asks first.

When you tick a line, the app fills in today as the date. If the client agreed earlier, change the date under **Agreed by client**.

When you choose work from the estimate, the app proposes the amount. The agreement fixes it. If another price was agreed, type it in the amount. If you clear the tick again, the proposed amount is released; a price you typed yourself stays.

### Extra work: put it in a chapter of its own

Is the extra work in the estimate too? Put it in a chapter of its own there and choose that chapter, otherwise it counts twice. You fill in its progress in the terms like any other work. If the chapter has no prices, the agreed amount counts at once.

As long as no term is locked, the app does not know yet what is contract work. It then asks for every chapter you choose whether it is extra work. If there is only extra work in it, confirm with OK. Once the first term is locked, the list shows the chapters that are **New since the contract** at the top, and the app only asks for **Contract work**: as extra work that counts on top of the contract sum.

### Omitted work: point at the work that is dropped

For omitted work, choose the item or chapter that is dropped. Once agreed, that work comes off exactly once, whatever you do with the item afterwards: leave it, make it smaller or delete it. An amount of omitted work is always a deduction, with or without a minus sign.

Was part of the work already done? Fill that in on the term **before** you tick the agreement. Then only what was not done yet comes off.

If work is left after the deduction, it says **partly dropped**. The rest is paid by its progress, and you can keep filling that in. If all of it is **dropped**, you can no longer fill anything in on it.

## What you see in the term

- After the name of a chapter or item it says which variation it belongs to, for example **VO-01 · agreed**. Extra work without agreement is grey: **not agreed yet, does not count**.
- Omitted work says **dropped once agreed**, and after that **dropped** or **partly dropped**.
- In the panel, every agreed line says from which term it counts. What is not agreed yet is added up below the list.
- Under **Calculation** in the panel there are two more lines: **Variations, agreed** and **Contract sum after variations**.

## What the payment certificate does

| Once agreed | What counts in the term |
| --- | --- |
| Extra work with a chapter | The fixed amount, in step with the progress of the chapter |
| Omitted work that points at dropped work | Only what is left, by its progress; at once when the item was deleted |
| Amount at once | The whole amount |

It counts from the term the date of agreement falls in; the last day of the period still belongs to it. A term without a period takes everything that is agreed. If the date falls after the term you have open, it says **Agreed after this term, counts later**.

The advance is settled in step with the contract work, without the work that is dropped; extra work does not change it. See [Payment certificate for a term](help:execution-certificate).

If the client pays by milestones, agreed variations come on top or go off: extra work with a chapter by its progress, everything else at once. If the deduction for dropped work is larger than what the term brings in, the rest comes off the next term.

## Deviations from the contract

When you lock the first term, the app keeps the estimate of that moment: every item with its quantity and price. If the estimate differs from it later without a variation, a message appears above the table. The **Variations** button behind it takes you to that part of the panel.

Click the line with the number of items there to see them: a new item, another quantity, another price, or an item that is no longer in the estimate. It also says on which day the contract estimate was kept.

A contract sum you filled in does not change because of it: it is spread over the items that are there now. If you agreed extra or omitted work with the client, add it as a variation.

If no contract sum is filled in, the app counts with the estimate total without the chapters of extra work.

## Locked terms

A locked term counts with the variations as they stood that day, and only shows the ones that count in it. What you add or change later counts from the first open term on. See [Lock a term in Execution](help:execution-lock).
