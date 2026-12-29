---
title: Price sources and updates
section: files
order: 40
keywords: price update, catalogue, new prices, price date, supplier, compare, revision, new drawing, changed model, price origin, source
---

Prices and quantities change: a supplier sends a new price list, the architect sends a new model or drawing. This page explains how to see where a price came from, how to take over newer catalogue prices, and how to compare two revisions of a drawing or model.

## Where a price came from

A line you added from a price library remembers its source. Select the line and look at the **Price source** card in the **Properties** panel: the catalogue, the source, the **Price date** and the **Applied source price**. If you changed the price yourself, the card says your own price is kept.

## Review price updates

1. Open the window with **Review price updates** at the top of the price library window, or from the **Review center**.
2. Click **Compare loaded catalogue** or **Catalogue JSON** (see below).
3. Read the result. At the top you see the estimate total including VAT before and after all suitable changes, and the chapters that change.
4. In the table, tick the rows you want to update, or click **Select all changes**.
5. Click **Apply selected prices**.

**Compare loaded catalogue** compares the estimate with the price libraries that are switched on now, for example after you loaded a new version of your own price list or entered an own price in the library. **Catalogue JSON** reads a newer catalogue file with the same catalogue and article codes.

Only rows with the status **Changed** can be ticked. The other statuses tell you why a row is left alone:

| Status | Meaning |
| --- | --- |
| **Unchanged** | The catalogue has the same price |
| **Override** | You changed this price yourself; it is kept |
| **Inactive** | The row belongs to another variant |
| **Unmatched** or **Ambiguous** | The article was not found, or found more than once |
| **Unit** or **Currency** | The unit or currency differs; no conversion is assumed |
| **Missing price** | The catalogue has no price for this article |
| **Tariff** | The line uses an hourly rate group; its price is kept |

You can undo the update in one step.

## Compare two revisions of a drawing or model

When a new version of an IFC model or a PDF drawing arrives, you can see what changed.

1. Add both versions to the estimate first, in **3D & quantities** or **PDF & measurements**.
2. In the **Review center**, click **Compare source revisions**.
3. Choose the **Source type**, the **Previous revision** and the **New revision**, and click **Compare**.

For IFC you see which elements changed, were added or removed, and which linked estimate rows get a different quantity. Tick the rows and click **Apply selected quantity links**. For PDF you see the measurements side by side; check the scale and shapes in the drawing yourself.

See also [Review center](help:review-center).
