---
title: From planning to an estimate
section: files
order: 25
keywords: Open Planner Studio, Planner, planning, schedule, tasks, phases, milestones, hours, duration, working days, resources, crew, rate, IFC, CSV
---

If you made a planning in Open Planner Studio, you can open it here as an estimate. Its phases and tasks become the structure of the estimate, and the people and resources assigned to a task become lines with hours and a rate.

## Opening a planning

1. Save the planning in Open Planner Studio. That gives an .ifc file.
2. Here, choose **File › Open** and pick that file. **File › Import › From IFC file** works too.
3. Read the **Import notices** window: it says what was read and what was not.

The planning opens as a new estimate, with the markup rows at 0% and the VAT of your country. An estimate you had open stays as it was.

## What comes over from the planning

| In the planning | In the estimate |
| --- | --- |
| Phase | Chapter, with the same numbering |
| Task | Estimate item with a quantity of 1 lump sum |
| Milestone | Text row "Milestone: …" with the date |
| People, crew, subcontractor, equipment | Line with hours × rate |
| Material | Line with quantity per day × working days |
| Fixed amount | Line with that amount |

Calc works out hours the way the planner does: units per day × working days × hours per working day from the planning's calendar. Two people on a task of 5 working days of 8 hours give 80 hours, not 5 × 24. How a line was worked out, and the duration and dates of the task, are under **Notes** in the **Properties** panel.

The rate is on the line itself. If a resource has no rate in the planning, the amount of that line is 0 until you enter a price. A task without assigned people or resources stays an empty item.

## What you still do yourself

A planning says how long work takes, not how much you build. So add yourself:

- the quantities of the work, such as m² or m³;
- material prices;
- the markup percentages, in [Hours and markups](help:hours-and-markups). They are at 0%, so the total excluding VAT is the same as in the planning. Check the VAT there too.

Relations between tasks, calendars, constraints, baselines and progress do not come over. If the planning already has progress, the hours are the planned hours of the whole task.

## Only a CSV

You can read a CSV export from Open Planner Studio with **File › Import › Excel / CSV**. Calc recognises the file and skips the column mapping. A CSV holds only the tasks, without people, hours or rates, so open the .ifc file when you can.
