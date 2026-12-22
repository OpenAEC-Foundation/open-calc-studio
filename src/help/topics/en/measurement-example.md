---
title: Example: measure and price a wall
section: estimate
order: 51
keywords: measurement, takeoff, take-off, example, wall, painting
---

Use this example to follow a measured quantity through to its direct cost. Start with an empty estimate; the values are examples, not market prices.

1. Create a *Painting* chapter and a *Paint walls* estimate item with unit `m²`. Use UI-1, UI-2 or Simple for measurement lines.
2. Select the item and choose **Measurement line** from the ribbon or its right-click menu. If the item already had a quantity, replace the initial measurement row so that the old quantity is not counted twice.
3. Enter *North wall*: count `1`, length `4`, height `3`, width empty: `12`.
4. Add *East wall*: count `1`, length `6`, height `3`: `18`.
5. Add *Door opening*: count `-1`, length `1`, height `2`: `-2`. The estimate item's quantity becomes `12 + 18 − 2 = 28 m²`. Empty dimensions are skipped; an explicit zero participates in the multiplication.
6. Add a calculation line under the item with count `28` and resource price `5`, leaving production norm and labour price empty. Its direct cost is `140`. The parent quantity does not multiply the child amount again: the item sums its children and divides that amount by its quantity to show a unit price. These numbers illustrate the calculation, not market prices.
7. Expand the grid's total row to inspect markups, rounding and VAT. Choose **Reports › Measurements** to report measurement lines. Save the estimate as an `.ifcx` file to retain editable measurements and links.

Child resources with the same count as the item scale along when the
measurement lines change; they show an **↑** in the quantity cell. An `=` in a
cell is only a calculator and does not create a reference. Check other factors yourself. Replacing a linked PDF, IFC or
Excel quantity with measurement lines asks for confirmation. Save a copy first
if you need the earlier source.

For a takeoff, link a spreadsheet quantity through the item's quantity picker,
or import an Excel/CSV file through **File → Import** and check its column
mapping, units and totals. Spreadsheet links, measurement lines and other
quantity links are alternative sources for one item quantity, not extra amounts
to add on top of each other.

See [Measurement lines](help:measurement) for shapes, formulas and rounding, and [Hours and markups](help:hours-and-markups) for the closing calculation.
