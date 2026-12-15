---
title: Payment certificate for a term
section: estimate
order: 83
keywords: payment certificate, interim payment, invoice, term, retention, advance payment, VAT, amount to pay, value of the work, valuation, settle
---

Use the payment certificate when you invoice a term: one page that shows what the client owes for it. The figures come from **Execution** and from the contract data of the project.

## Make the certificate

1. Fill in the term in **Execution**. See [Execution: record the work per term](help:execution).
2. On the **Reports** tab, click **Certificate**.
3. Choose the term in the bar above the report.
4. Click **PDF Export** or **Print**.

## What the lines mean

| Line | What it is |
| --- | --- |
| **Contract sum excl. VAT** | The agreed sum, or the total of the estimate when none is entered |
| **Value of the work up to and including this term** | The share of the work that is done, taken of the contract sum |
| **Less: previous terms** | The value of the work up to the term before this one, before retention and advance |
| **This term** | The difference: what this term adds |
| **Less: retention** | The amount withheld from this term, at the percentage in the contract |
| **Less: advance payment settled** | The part of the advance that is settled in this term |
| **Payable excl. VAT** | This term less retention and advance |
| **VAT** and **Payable incl. VAT** | VAT in the proportion the estimate has it, and the amount to pay |

Retention and advance come from **Budget › Project details**, card **Contract**: **Retention per certificate (%)** and **Advance payment excl. VAT (€)**. Lines that do not apply are left out. The advance is settled in step with the contract work: at 40% of the contract sum, 40% of the advance is settled. Variations do not count for it. Retention is not paid back yet: a final statement that releases it is still made outside Open Calc Studio.

When you agreed fixed payments per milestone and chose **these milestones** under **Milestones**, the certificate counts with the milestones reached; see [Milestone schedule: settle per milestone](help:execution-milestones).

## Contract number and signing

A **Contract number** from the **Contract** card is printed above the certificate, in front of the term. Under **Signing the payment certificate** in the same card you enter who signs and where: **On behalf of the contractor**, **On behalf of the client** and **Place**. Tick **Print boxes to sign** for place, date and two lines to sign under the certificate. A locked term gets the date it was locked, an open term today's date.

## Provisional or final

The note under the table says whether the term is locked. While it is open the certificate is provisional and follows every change in the estimate. Lock the term when you send the certificate; see [Lock a term in Execution](help:execution-lock). The next term then takes this one off as it stood, also when prices or the contract sum change later.
