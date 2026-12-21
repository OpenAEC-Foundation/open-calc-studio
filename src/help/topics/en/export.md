---
title: Exporting files
section: files
order: 30
keywords: save as, send, exchange, convert, cuf, bc3, ifc, excel, xlsx, tender schedule, onorm, ibis, raw, wpcalc, xpwe, gaeb, x84, x83, bid, angebot
---

Use **File › Export** when someone else needs your estimate in their own program: a client, a contractor or a colleague who works with other software. To keep working on the estimate yourself, save it with **File › Save**; to hand over a document to read, make a PDF in [Reports](help:reports).

## What each option writes

| Option | What it is for |
| --- | --- |
| **As IFC** | The estimate as an IFC cost schedule (IfcCostSchedule), for BIM software |
| **Export tender schedule (.xlsx)** | An Excel workbook with the priced schedule, to send or to edit in Excel |
| **CUF-XML** | The Dutch calculation exchange format, read by Ibis, Kraan, ArchiCalc and WpCalc. The recommended choice for exchange in the Netherlands |
| **FIEBDC-3 (.bc3)** | The Spanish exchange format, with chapters, partidas and decompositions |
| **GAEB bid (.x84)** | A priced bid for a German tender: your unit prices on the GAEB X83 bill of quantities you were sent |
| **ÖNORM A 2063 (.onlv)** | The Austrian exchange format, with Leistungsgruppen, sub-groups and positions |
| **IBIS-TRAD XML** | Experimental: only the basic structure |
| **RAW RSX** | Dutch civil engineering (CROW GWW); limited |
| **WPCalc (.calc)** | A WPCalc database for exchange with WpCalc. Only in the desktop app |

## A GAEB bid (.x84)

A German tender comes as a GAEB X83 file. Import it with **File › Import › GAEB DA XML**, price the items, then choose **GAEB bid (.x84)**. Open Calc Studio keeps the X83 in your estimate file, so the bid gets exactly its item numbers, order and structure.

- Before the export, a window shows the bidder: your company from **Project details** or **Preferences**. Check it and click **Export bid**, or **Change** to adjust it. A GAEB bid must name the company, address, postal code and city; when one of them is missing, the window asks for it. What you fill in is kept with your company details. Below that, the window lists what to check, such as items without a price, before you click **Export bid**.
- Your markups (overheads, profit, rounding) are spread over the unit prices. A GAEB bid has unit prices only.
- Alternatives, contingency items without total and omitted items get a price, but do not count in the bid total.
- Items without a price are in the bid without a price; the message after the export lists them.
- Markup items (Zuschlagspositionen) get their base amount, but no markup rate.
- An estimate imported before this option existed has no X83 inside. The export then asks you to choose the X83 file.

When the estimate was imported from an XPWE or XC4 file, an extra option **Back to XPWE** or **Back to XC4** appears. It writes the supported changes back into the source file.

## Export a file

1. Click **File**, then **Export**.
2. Click the format you need.
3. Choose where to save the file, if asked.

When a format cannot hold everything in your estimate, a message after the export lists what was left out or changed. Check it before you send the file.

> No exchange format holds every detail of an estimate. Keep your own estimate file as the original and export again after changes.

The **Reports** tab also has **Excel Export** and **IFC Export** buttons, which write the same tender schedule and IFC file.
