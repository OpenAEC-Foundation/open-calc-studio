---
title: Quantities from a building model (IFC)
section: models
order: 10
keywords: ifc, bim, 3d, model, takeoff, quantity takeoff, elements, walls, revit, archicad
---

Use this page when you have a building model as an IFC file and want to take quantities from it, such as the area of all walls or the number of doors.

## The 3D view

Open **3D & quantities** under **Drawings & data** in the navigation on the left. The model appears on the left and your estimate on the right, so you can pick a row and fill it straight from the model. Drag the **Split** slider to give the model or the estimate more room.

1. Click **Open IFC** and choose the file, or drag the file onto the model area. A file can be at most 100 MB.
2. Wait while the model loads. **Fit all** brings the whole model back into view.
3. Click an element to select it. Hold `Ctrl` and click to add or remove more elements.

You can also select from the list in the model area: type a name or IFC type in the search box (for example "IfcWall"), then click **Select all results** or tick elements one by one. **Clear selection** starts over. **Isolate selection** hides everything else.

## Taking a quantity into the estimate

1. Select the elements you want to count or measure.
2. In the estimate on the right, click the estimate item or calculation line that should get the quantity.
3. In the list at the bottom of the model, choose a quantity, for example an area or volume. **Element count** simply counts the selected elements. Only quantities that all selected elements have are offered.
4. Check the total next to the list and click **Apply to selected item**.

The row now takes its quantity from the model. The quantities come from the quantity sets in the IFC file, so check whether the model gives gross or net values.

> The link to the model is saved with the estimate, but the 3D shapes are not. After reopening the estimate, open the same IFC file again to see the elements highlighted.

To see later where the quantity came from, read [Where a quantity comes from](help:quantity-origin).

## The IFC data view

**IFC data** shows something different: your own estimate written out as an IFC cost schedule. Under **Structure** you see the objects of the estimate; under **IFC code** you see the same estimate as IFC 4x3 text and as IfcX. Use **Download .ifc**, **Download** or **Copy** to hand that data to someone who works with IFC. You do not need this view to estimate.
