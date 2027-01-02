---
title: Hours and markups
section: estimate
order: 30
keywords: labour rate, hourly rate, wage, rate group, hours, overheads, profit, risk, surcharge, markup, VAT, tax, rounding, final amount, contract sum
---

Use the **Hours & markups** view to set the hourly rates, check the total hours and set the markups and VAT that come on top of the direct costs. Open it with **Hours & markups** in the left column.

## Hours overview

The upper table lists the hours of all calculation lines, per rate group (A, B and C). You choose the rate group of a line in the **Hourly wage** column of the grid (display **UI-2**).

- **Hours** are the labour hours of the lines in that group. Which lines have hours is explained in [Columns in UI-2 and hours](help:columns-ui2).
- **Rate** is the hourly rate of the group. Type a new rate and the labour cost of every line with a norm in that group is recalculated.
- **Total** is hours times rate; a line with its own hourly wage counts with that wage.
- Lines with hours but no rate group are in the **no group** row.

You can also type a new number of hours for a group or for the total, or on a chapter's **+** row in UI-2. The program then scales the norms of the lines in proportion. This is handy when you want to land on a known number of hours. Hours without a norm (unit h, own hourly wage) are not scaled: they count as a fixed part, and a total lower than that fixed part is ignored. When a group has such hours, you cannot type the hours of that group or the total here; type them on the **+** row in UI-2.

## Markups

The lower table, **Markups**, builds the price from the direct costs. A new estimate starts with these rows; adjust the percentages to your company.

1. **Total columns:** the direct costs of all chapters.
2. Overheads on subcontracting, general overheads, guarantees and work preparation are added. Overheads on subcontracting count only over the subcontracted part; the others each over labour, material and equipment, and not over each other. An estimate that already existed keeps its own base.
3. **Total cost price:** direct costs plus those markups.
4. Risk, profit and insurance are calculated over the cost price.
5. Rounding, then **Total excl. VAT incl. markups:**.
6. Low and high VAT, then **Total price incl. VAT:**.

Type a percentage in the **%** column and press `Enter`; all totals follow at once. Every change can be undone with `Ctrl+Z`.

### Markups per country

A new estimate gets the markups of the country you chose. The steps above are those of the Netherlands. Germany, Austria, France, the United Kingdom, Ireland, Italy, Spain and Mexico have rows of their own, with the names that are usual there. Other countries get site costs, general overheads, risk and profit. If they are at 0%, enter your own percentages.

### Your own markups: name, order and base

- **Name:** click the name of a markup and type a new one. Press `Enter` to keep it or `Esc` to cancel.
- **Order:** drag a markup by the handle (⋮⋮) in front of its name, or select the handle and use the arrow keys. Markups are calculated from top to bottom, so the order can change the amounts. A markup stays in its own block: above or below **Cost price**. Rounding and VAT stay at the bottom.
- **Base:** the grey amount in the **Basis** column is what the markup is calculated on. Click it to choose: the costs alone, or the costs plus the markups above. The list shows the amount for each. In Spain, for example, overheads and profit are both on the direct costs. The overheads on subcontracting are on the subcontracted part alone, unless you choose **With markups above**: then the amounts of the markups above are added to it.
- **Add:** click **+ Markup on direct costs** (it becomes part of the cost price) or **+ Markup on cost price**, and type its name and percentage. If an estimate has no markups at all, click **+ Add markup**: rows for VAT and rounding come with it. If there are only markups of your own and no **Cost price**, click **+ Cost price**: the standard markups are added above them at 0%. Enter your percentages there and remove the same markups below, or they count twice. Check the total: the standard markups leave out provisional sums and subcontracting, so the same percentage can give a lower total. For a markup on all direct costs, use **+ Markup on direct costs**.
- **Remove:** point at a markup and click the **×** behind its name.

### Rounding and a fixed final amount

On the rounding row, choose a step (for example to 100) to round the total excluding VAT automatically, or type a fixed rounding amount. You can also type the final amount you want on the **Total excl. VAT incl. markups:** row; the rounding then becomes the difference. Clear the field to go back to automatic rounding.

### Two VAT rates

Normally everything falls under the high rate. To put work under the low rate, right-click those rows in the grid and choose **Low VAT rate**; the base of the low rate is then calculated for you. You can also type the base yourself next to the low VAT row. If the country of the project has no reduced rate for construction, there is no low row. Only when rows are still marked low does it stay, greyed out, and say why.

## Where the total shows

The amount at the top of the screen, **Estimate · excl. VAT**, is the total excluding VAT including markups and rounding. The [Guided estimate](help:calculation-wizard) and the reports use the same rows.

## Expand the grid total

Click the chevron on the total row below the estimate. It shows direct costs, markups (including legacy imported markups), rounding, total excluding VAT, total VAT and total including VAT. Without VAT it ends at the excluding-VAT total. Click **Markups** to open **Hours & markups**. The app remembers whether the breakdown is open; it works in UI-1, UI-2 and Simple and follows the chosen variant.

The breakdown reads the calculated amounts; it does not change VAT or prices. Independently rounded display amounts can differ by one smallest currency unit when added.
