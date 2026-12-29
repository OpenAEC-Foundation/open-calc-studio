---
title: Importing files
section: files
order: 20
keywords: open file, read, convert, excel, csv, cuf, stabu, ibis, raw, crow, bc3, gaeb, onorm, xpwe, ifc, price list, column mapping, warnings, large file
---

Use **File › Import** to read an estimate, bill of quantities or price list made in another program. Your own estimates you open with **File › Open**.

## The groups in the Import panel

The panel is split into groups, and the group decides what happens with the file.

**New estimate** opens the file as a new estimate. The estimate you have open stays as it is.

| Option | Use it for |
| --- | --- |
| **From IFC file** | An estimate in an IFC file with IfcCostSchedule (.ifc, .ifcx), or a planning from Open Planner Studio (.ifc); see [From planning to an estimate](help:planner-transfer) |
| **CUF-XML** | The Dutch calculation exchange format (.cuf, .xml) |
| **Excel / CSV** | Any table: you link the columns yourself (.xlsx, .csv) |
| **STABU specification** and **STABU SUFX** | A Dutch STABU specification as a skeleton estimate (.s01, .sufx) |
| **IBIS-TRAD XML** | The IBIS Trad exchange format (.xml) |
| **RAW RSX (CROW GWW)** and **RAW RSU (legacy)** | Dutch civil engineering specifications (.rsx, .rsu) |
| **FIEBDC-3 (.bc3)** | Spanish estimates |
| **ÖNORM A 2063 (.onlv, .onlb)** | Austrian specifications and catalogues of standard texts |
| **GAEB DA XML (.x83)** | German bills of quantities |
| **XPWE / XC4** | Italian and Czech estimates; the source file is kept so you can export back to it |

**Into the open estimate** adds to the estimate you have open. **GAEB offer (.x84)** puts bid prices into the open X83 bill of quantities, so open that one first. An imported X83 stays inside your estimate file; you need it for your own bid, see [Exporting files](help:export).

**Update quantities (Excel / CSV)** takes over new quantities for the items you already have; see **New quantities for an estimate** below.

**Price library** keeps a price list on this computer for every estimate, without making an estimate: **Price list (Excel / CSV / JSON / BC3)**, **Price list (ZSX)** and **Price catalog (BMEcat/DICO)**. See [Price libraries](help:price-libraries).

Under **Other**, **Norms (NSX)** reads a norms file and reports how many norms it contains; the norms are not kept yet.

## Link the columns of a table

With **Excel / CSV** the **Link columns** window shows the first rows of the file. Above each column, choose the estimate field it belongs to, such as **Code**, **Description**, **Unit**, **Quantity** or **Unit price**. Columns on **— ignore —** are skipped. A **Description** column is required. When an Excel file has several sheets with a table, choose the **Sheet** above the columns; one sheet is imported at a time. Rows that only hold a total are left out.

The window also says how many numbers are results of Excel formulas (taken as last saved in Excel, not recalculated) and how many cells have no usable value (they arrive empty).

Calc knows units in Dutch, French, Spanish, German and English. A unit it does not know, such as kWc, stays as written in the file and is listed in **Import notices**. The unit **u** is an hour in a Dutch table and a piece in a French or Spanish one; when the table does not show which, a notice says how it was read.

If the table looks like a price list, with codes and prices but no quantities, the window offers **Import as price library instead**.

## Markups and tax after an import

Many files hold costs only, without markups or tax. Calc then adds those rows, and says so in **Import notices**:

- **Markups** at 0%, so the total without tax stays that of the file. Fill in your percentages in [Hours and markups](help:hours-and-markups).
- **Tax** of the country the file is from, for example Germany for GAEB and Austria for ÖNORM; otherwise of your country. If the prices already include tax, set the percentage to 0. For a country without a known standard rate, such as the United States, tax is at 0%.
- **Rounding**, which does nothing until you choose a step.

Markups or tax that are in the file stay as they are. The currency of the file stays too. An estimate of your own from which you removed the markups opens without them.

## Import notices

When something could not be read exactly, the **Import notices** window lists what happened, for example cent differences after rounding in a BC3 file, or parts of the file that could not be taken over. Read it before you continue: the estimate is imported, but these points need a check. **Copy** puts the list on the clipboard.

## New quantities for an estimate

When a drawing program or a colleague gives you a list with new quantities, choose **Update quantities (Excel / CSV)**. Link the **Code** and the **Quantity** column. Items are matched by code only; the order of the rows does not matter.

A window then lists every change with the old and the new quantity, and the total before and after. Nothing changes until you click **Apply**, and one undo takes everything back.

- Only the quantity changes. Prices, descriptions and markups stay. Lines below an item that had the same quantity as the item go along.
- A code that occurs more than once, another unit, or a row without a quantity is shown and left alone. A 0 in the file is a quantity and is taken over.
- Items that are not in the file stay as they are, and rows that are not in the estimate are not added.
- An item whose quantity comes from measurement lines or a link is left alone.

## Very large files

An Excel or CSV file can be at most 64 MB, 100,000 rows, 1,024 columns and two million cells, and reading may take at most 30 seconds. A file above these limits gives a message and nothing is imported. Split the file, or remove sheets and columns you do not need.
