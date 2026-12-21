---
title: Checking the estimate in the Review center
section: review
order: 10
keywords: review, check, control, errors, warnings, missing price, missing source, quality, before sending
---

Use this page before you send an estimate out, or whenever you want a list of rows that may be wrong: rows without a price, and quantities whose source is missing or has changed.

## Opening the Review center

Click **Review center** in the navigation on the left. The number next to it is the number of issues found right now; it updates while you work.

The Review center checks the variant you are working in, including rows that are collapsed. It only reads: it never changes a quantity or a price. Market prices and external Excel files are not verified.

## What it checks

| Issue | Severity | What to do |
| --- | --- | --- |
| **Price not entered** | Check | The row has a quantity but no price. Enter a price, or a price of 0 if it really costs nothing. |
| **Quantity source unavailable** | Error | The drawing, model or cell behind the quantity is gone. Check the file, measurement or cell reference. |
| **Source quantity differs** | Check | The source now gives a different number than the row. Look at both before changing anything. |
| **Source and row units differ** | Check | For example m² in the source and m in the row. Nothing is converted for you. |
| **PDF source identity unverified** | Check | Imported measurements could not be matched to the drawing for certain. Compare drawing and revision. |
| **External Excel reference not checked** | Info | Just a reminder that the Excel file outside the estimate was not looked at. |

Issues are grouped by kind under one heading, with the count behind it. Errors come first, then checks, then information. Each row shows the quantity in the estimate, the value from the source and the difference between them; the difference is only shown when both use the same unit.

## Working through the issues

1. Narrow the list by clicking **All**, **Prices**, **Sources** or **Units** at the top. The number below is the count of issues; **Rows affected** tells how many estimate rows have at least one issue.
2. Click a row in the table. On the right you see what is wrong, which row it is about and, for source issues, which source the quantity comes from (see [quantity origin](help:quantity-origin)).
3. Click **Show row** to jump to that row in the estimate and fix it there.
4. Click **Back to review center** in the bar above the estimate to return to the list.

When you have fixed a row, its issue disappears from the list by itself.

## Other checks from here

At the top right of the Review center you also find **Review price updates**, to read a newer version of a price catalogue and choose which price changes to take over; prices you changed yourself are kept (see [Price libraries](help:price-libraries)), and **Compare source revisions**, to compare an old and a new version of a drawing or model and see which linked rows change.
