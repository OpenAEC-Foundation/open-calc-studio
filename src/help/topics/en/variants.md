---
title: Variants
section: estimate
order: 60
keywords: options, alternatives, branch, option set, scenario, choice, extension, budget variants
---

Variants let one estimate hold alternatives side by side, for example a version with and without an extension, or option A and option B for a facade. You choose which variant you are looking at, and the totals and reports follow that choice.

## How variants work

Every row belongs to a variant. Rows that belong to no particular variant belong to **main**, the base of the estimate. Variants form a tree: a variant can have sub-variants of its own. When you choose a variant, you see the rows of **main**, of the chosen variant, and of the variants above it in the tree. Rows of the other variants are left out.

## Turn variants on

1. On the **Budget** tab, in the **Project** group, click **Variants**.
2. A **Branch** column appears in the estimate, showing the variant of each row.
3. The variant tree is shown under **Estimate variants** in the **Properties** panel on the right.

Click **Variants** again to turn them off.

## Make variants

- In the **Properties** panel, click **+** next to a variant to add a sub-variant, type its name and press `Enter`.
- Double-click a name to rename it. Click **✕** to delete a variant together with its sub-variants.
- **Option set** on the **Budget** tab makes a group with two options in one click, ready to rename.
- **Adopt** next to an option makes that option final: its rows go to **main**, and the other options of the same set are removed with their rows. An option set itself has no Adopt button; adopt one of its options. Undo with `Ctrl+Z`.

## Choose a variant

At the bottom of the window, in the status bar, choose a variant next to **Variant:**. A sub-variant shows where it belongs in front of its name, for example **Option set 1 › Option A**. Choose **(all)** to see every row again.

## What follows the chosen variant

- The estimate shows only the rows of the chosen variant, and the totals are calculated over those rows, including the total in the status bar.
- Reports, prints and PDFs follow the chosen variant.
- When you review price updates, rows of another variant are shown as **Inactive** and are not changed.

> With **(all)** chosen, every row counts, also the rows of variants that exclude each other. Choose a variant before you print or send a report.

## Assign rows to a variant

Enable variants with **Budget → Variants** and create options in the variant
tree. Select rows, right-click, and choose a variant under **Assign to variant
(including child rows)**. Collapsed descendants move too, in one undoable edit.
Choose the active variant in the status bar and inspect its items and totals.

`main` is shared; a variant also includes its ancestors. A destination that
would hide an unchanged parent is disabled: select the parent too. Assigning
moves existing rows; it does not duplicate them into other alternatives.
