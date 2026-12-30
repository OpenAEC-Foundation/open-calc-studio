---
title: Measuring on a PDF drawing
section: models
order: 20
keywords: pdf, dxf, dwg, cad, layer, drawing, plan, measure, takeoff, scale, calibrate, length, area, square metres, count, number, pieces, link
---

Use this page when you want to measure lengths and areas on a PDF drawing and use them as quantities in the estimate.

## Adding a drawing

Open **PDF & measurements** under **Drawings & data** in the navigation on the left.

1. Click **Add PDF** and choose the drawing. A drawing can be at most 30 MB.
2. If you add more drawings, switch between them with the list at the top.
3. Use the page buttons to move through a drawing with several pages, and the zoom buttons or **Fit to width** to get a good view.

The drawing is stored inside the estimate, together with its measurements, so it is there again the next time you open the estimate.

## Setting the scale

Before you can measure, each page needs a scale. The app cannot know it from the PDF itself.

1. Click **Calibrate**.
2. Click two points on the drawing whose real distance you know, for example the ends of a dimension line.
3. Press `Enter` and type the real distance in metres.

The bar now shows the scale, for example "Scale ≈ 1:100". Calibrate again if the page was wrong; your own measurements on that page are recalculated.

## Measuring

1. Choose **Length** or **Area**.
2. Click the points on the drawing. For an area, click the corners in order around the shape.
3. Click **Finish measurement** or press `Enter`. `Esc` cancels the points.

The measurement appears in the list **PDF measurements** on the right, with its page and value. Lengths are in metres (m), areas in square metres (m²). Choose **Pan** to look around without placing points. Drag with the mouse to move the drawing, also while measuring.

## Counting items

Use **Count** for doors, sockets or piles. Click them one by one; each click places a numbered mark. Press `Enter` or double-click the last one to finish; `Ctrl+Z` takes the last mark away again. You need no scale for it, and calibrating again does not change the count. To move or remove a mark later, use **Edit points** in the list.

## Measuring on a DXF drawing

Open **DXF drawings** under **Drawings & data**. Everything works as on a PDF: **Count**, **Length** and **Area**, the list of measurements, editing points and linking. The drawing is stored inside the estimate too. Save a DWG as DXF in your CAD program first; a DXF can be at most 20 MB.

- A DXF knows its own sizes, so you usually do not calibrate: only check that the size of the whole drawing in the bar is right. If it is not, choose another unit at **Drawn in**, usually millimetres. If the drawing was not made at its real size, choose **Calibrate…** at the end of that list.
- With **Select** you click shapes in the drawing, or a whole layer or all blocks of one kind in the list on the right. `Ctrl`+click adds. Under the drawing you save the selection as a measurement: the count, the length or the area. Then you choose the row it belongs to; **Cancel** keeps only the measurement.
- The check box in front of a layer switches that layer off.
- The drawing lies free on the screen: zoom with the scroll wheel and drag it where you want. **Show whole drawing** puts it back in the middle.

## Linking a measurement to the estimate

1. In the list, click the link button next to a measurement (**Link to estimate row…**).
2. Search for the row by code or description and select it.
3. Click **Link**.

The quantity and unit of that row become the measured value and follow the measurement from then on. The row shows a link symbol in its quantity; click it to see where the quantity comes from (see [Where a quantity comes from](help:quantity-origin)). If you remove a measurement, a linked row keeps its last known quantity. A row with the total of all measurements goes to 0 when you remove the last one.

> **Import Open PDF measurements** reads measurements made in the separate program Open PDF Studio, if you use it.

For measuring by hand with dimensions in the estimate itself, see [Measurement lines](help:measurement).
