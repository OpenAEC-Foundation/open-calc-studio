---
title: Preferences and project settings
section: workspace
order: 20
keywords: settings, options, company, company details, address, postal code, language, dutch, english, theme, dark mode, colours, number format, comma, decimal point, country, currency, vat, tax, decimals, ai model, api key
---

Use this page when you want to change the language, the colours or the way numbers look, or set the country, currency and VAT of an estimate.

Some choices apply to the whole program and are kept on this computer: those are in **Preferences**. Others belong to one estimate and are saved in the estimate file: those are in **Project details**.

## Preferences

Open **Preferences** at the bottom of the navigation on the left, through **File › Preferences**, or with `Ctrl+,`. Changes take effect when you click **Save**; **Cancel** leaves everything as it was.

**General**

- **Language**: the language of the program. **Auto-detect** follows the language of your computer.
- **Report language**: the language of printouts and PDF reports. Leave it on **Same as interface**, or choose another language when your client reads a different one.
- **Number format**: 1.234,56 or 1,234.56. **Follows the app language** picks the usual format for the chosen language.

**Appearance**

- **Theme**: **System** follows the light or dark setting of your computer. You can also choose **Light**, **Dark**, **Blueprint**, **High contrast dark** or **High contrast light**.
- **Show the chat button at the bottom right**: a button that opens the assistant over your work. You see this choice only when **Prompt & Estimate** is switched on under **File › Extensions** (see [The estimating assistant](help:assistant)).

**Company**

- Your own company: name, address, postal code, city, phone and email. Every new estimate starts with these details. Reports and exchange files, such as a GAEB bid, use them.
- **Remember changes made in Project details for new estimates** (on by default): when you change your company in an estimate, that becomes the company here too. Switch it off when you sometimes make an estimate for another company.

**AI model** (only when **Prompt & Estimate** is switched on)

- Connect Claude, OpenAI or a local model to the assistant, in the desktop program (see [The estimating assistant](help:assistant)).

**About** shows the version number, which is useful when you report a problem.

To make everything larger or smaller, use the zoom in the status bar; see [Finding your way](help:workspaces).

## Country, currency and VAT of an estimate

1. Go to the **Budget** tab at the top.
2. Click **Project details**.
3. Choose the **Country** under **Project**.

The country sets the price library, the currency, the VAT and the markups of this estimate. You can still change each of them afterwards. If you changed anything about the markups yourself, they stay as they are when you choose another country. `Ctrl+Z` undoes the choice in one go. If no national VAT rate is known for the country, as in the United States, the VAT rows are at 0% and you enter the percentage yourself.

**Currency** only changes how amounts are shown: amounts are not converted.

In the same window you fill in the project name and number, the client and the report date, and the **Project key figures** such as the gross floor area. The number of decimal places for measurement lines is set under **Measurement sheet** in that window too (see [Measurement lines](help:measurement)).

## Your company in one estimate

In **Project details**, below **Contract**, is the **Your company** card. It starts closed. It shows the company of this estimate. A new estimate gets the company from **Preferences**. What you change here is also remembered for new estimates, unless you switched that off in **Preferences › Company**.

When this estimate has no company, for example in a file from an older version, the card offers **Use the company from Preferences**.
