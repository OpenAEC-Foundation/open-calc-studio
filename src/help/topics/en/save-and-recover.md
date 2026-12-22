---
title: Save, open and recover
section: files
order: 10
keywords: save, save as, open, file, file type, ifcx, ifcCalc, ocs, old file, recent, backup, bak, crash, recovery, restore, lost work, unsaved, close
---

This page explains how your estimate is stored, how to open it again and what the program does to protect your work.

## Saving

- **Save** (`Ctrl+S`) writes the estimate to its file. You find it under **File**, in the title bar and above the grid.
- **Save As** (`Ctrl+Shift+S`) always asks for a folder and name, for example to keep a copy as a new version.

The first time you save a new estimate, **Save** also asks for a name.

The header above the grid shows whether the estimate is saved: **Unsaved changes**, **Saved** or **Local document** (not saved to a file yet). In the title bar, a dot before the name means unsaved changes.

## The file type

Estimates are saved as `.ifcx` files. The file holds the whole project: chapters, lines, markups, VAT, measurements, variants, quotation, spreadsheets, drawings and snapshots. Other OpenAEC programs can read the same file.

If another program put something in that file, **Save** keeps it: the program only changes what you changed. If an `.ifcx` file from another program holds no estimate yet, a message says so and your estimate is saved next to the rest in the same file. In **Recent files**, an `.ifcx` file shows the version of its IFCX schema; the version the program itself uses is under **File › About**. If a file was made with a newer version, the program first asks whether you still want to open it.

An estimate that came from another file, such as Excel or an exchange format, is never written back into that file. **Save** then asks for a new name and saves an `.ifcx` file.

## Older estimates (.ifcCalc and .ocs)

Earlier versions saved estimates as `.ifcCalc` or `.ocs`. You still open those files with **Open**. The program no longer writes them:

1. Open the old file and work in it as usual.
2. The first time you choose **Save**, the program asks for a name. It proposes the same name and folder, ending in `.ifcx`. In the browser you get a new `.ifcx` file as a download straight away.
3. In the desktop app, **Save** then writes straight to the new `.ifcx` file.

The old file stays as it was. Continue in the new file, because changes no longer go into the old one.

Before saving, the program checks that everything fits in the `.ifcx` file. If something would be lost, it stops with a message that names the data. Nothing is written in that case.

## Opening and recent files

- **File › Open** (`Ctrl+O`) shows a file dialog and a list of **Recent Files**.
- The start panel (**Projects & files**) shows the recent files as well.

If a recent file was moved or deleted, it cannot be opened; the program says so and removes it from the list.

You can have several estimates open at once; each one gets a tab above the grid.

## Safe saving

When you save over an existing file, the program first writes the complete new file and only then replaces the old one. If something goes wrong halfway, the old file stays intact. The previous version is kept next to it as a copy ending in `.bak`. To go back to it, copy that file and remove `.bak` from its name.

If a file is read-only, saving stops with a message; use **Save As** to save it somewhere else.

## Closing with unsaved changes

When you close an estimate tab or the program while there are unsaved changes, you get the question whether to save them:

- **Save** saves first, then closes.
- **Don't Save** closes and loses the changes.
- **Cancel** keeps the estimate open.

## Recovery after a crash

While you work, the program keeps a recovery copy of your open estimates, a few seconds after each change. It is not a replacement for saving, but it catches a crash or power cut.

After such a crash, a bar at the top says **Recoverable estimates:** with the names and time.

1. Click **Restore as new estimates** to get your work back. The estimates open as new, unsaved estimates.
2. Save them with **Save As**.

Do not need them? Click **Discard recovery**. If the bar says **Recovery could not be saved. Save your estimate to a file.**, save straight away.
