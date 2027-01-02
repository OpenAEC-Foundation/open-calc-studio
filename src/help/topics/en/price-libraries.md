---
title: Price libraries
section: estimate
order: 40
keywords: resources, materials, prices, catalogue, supplier, price list, article, add resource, own library, own price, change price, own resource, increase prices, indexation, percentage, resource prices, change price everywhere
---

A price library is a list of resources (labour, materials, equipment, subcontracting) with a unit and a price. Use it when you want to put a known resource into the estimate instead of typing it yourself, or when you want to use a supplier's price list.

## Find a resource and put it in the estimate

1. Click the estimate item the resource belongs to.
2. On the **Budget** tab, click **Price library**.
3. Type part of a code, name or category in the search box, or pick a category on the left.
4. Select the resource and click **Add**, or double-click its description. `Enter` adds the selected resource; `Esc` closes the window.

The resource becomes a calculation line under the item. At the bottom of the window **Adds to:** shows which item that will be. With no item selected, a new estimate item is made.

Long descriptions: drag the edge next to **Description** to make the column wider, or double-click it to fit the longest text in view.

A resource without a price shows **Enter price**. Click it to enter your own price. Without that it is added without a price and with a note to fill in a checked price.

## Which libraries you see

On the left, under **Price libraries**, you switch libraries on or off for this estimate:

- **Country library**: a starter library for the country you choose. Check its prices and reference dates before you use them. For a country without its own library you get an English library with common resources and no prices.
- Your own libraries: price lists you imported. They are kept on this computer, so every estimate can use them.

Next to an own library you can rename it, load a **New version…** of the same list, or **Remove** it. Rows already in an estimate keep their prices.

## Enter your own price

You can change the prices in the list, also in the English library and in your own price lists.

1. In the price library window, click the price, or **Enter price** if there is none.
2. Type your price and press `Enter`; you go on to the price below. `Esc` cancels.

Your own price has a dotted line below it. Point at it to see the price of the library. To go back to the library price, click your price, empty the field and press `Enter`.

Change the type or the unit the same way: click it in the list. The price stays the same, so check that it is right for the new unit. Rows already in an estimate keep their unit, and **Review price updates** then leaves their price alone.

- Your own prices, types and units are kept on this computer, for all your estimates. They are not in the estimate file.
- An own price applies to one currency. A price in euros does not show in an estimate in dollars.
- A new version of the library or price list does not change your own price.
- Rows already in an estimate do not change by themselves. Click **Review price updates** to take over the new price there. See [Price sources and updates](help:price-sources).

## Add your own resource

Is a resource not in any library? Then add it yourself.

1. At the end of the list, click **Own resource**.
2. Fill in the description, type and unit. You can leave the code and the price empty.
3. Click **Save**.

It goes into the library **Own resources**, which is switched on for this estimate. It is kept on this computer, so you can use it in other estimates too: switch **Own resources** on there. To remove one, select it and click **Remove own resource** at the bottom. Rows in estimates keep their price.

## Import your own price list

1. In the price library window, click **Import library…** (after the first import this is the **+** button).
2. Choose the file: Excel, CSV, JSON, BC3, a ZSX price list, a BMEcat catalogue or a Ketenstandaard article message (XML).
3. For a table, link the columns. A **Code** and a **Description** column are needed.
4. If the file has no type, the articles come in as material. If it has no currency, the prices are in the currency of your estimate.

Is a price for more than one, for example per 100? Link that column to **Price is per (number)**. Calc turns it into the price of one unit.

When a price is not a number, such as "on request", the article comes in without a price. The message after the import names those articles, and the units Calc does not know.

Many Dutch builders' merchants give their price list as a **Ketenstandaard article message** (XML, SALES005 or INSBOU003). You do not link columns for it. Calc takes the net price, or the gross price when there is no net price. The message after the import says for how many articles. Discounts and surcharges for quantity or delivery are not in the price. Calc also says when the file holds discontinued articles, or changed articles only. A file with changes only replaces a full list after you confirm it.

You can also do this through **File › Import**, under **Price library**.

## Raise or lower all prices by a percentage

1. On the **Budget** tab, click **Resource prices**.
2. Type the percentage at **All prices**. The new prices are in the list right away. A negative number lowers the prices, such as -5.
3. Change single prices if you need to. They turn bold and no longer follow the percentage; empty the field to undo that. Turn on **Hourly wages too** when the wages must change too.
4. Click **Apply**.

This changes the prices of all resources and the prices on items. Markup percentages stay the same, and you can undo the change.

## Change the price of one resource everywhere

Is the same resource in many items, click **Resource prices** on the **Budget** tab. Every resource is in the list once, those with the most lines first, with the number of lines, the total quantity and the price. Type a **New price**, look at the new total below the list and click **Apply**: all lines with that resource and that price change, and you can undo it in one step. Lines with the same code, description and unit but another price are a resource of their own. A price from a library becomes your own price, as when you type it in the grid. Of a line with a price and a wage only the price changes; the wage stays. Lines with only a wage are not in the list: change the rates of the groups in **Hours & markups**, and an own hourly wage on the line itself. A price on the estimate item itself is not in it either. With variants only the lines of the chosen variant change; a line that other variants share changes there too.

## Work out an element with a cost recipe

A cost recipe works out the cost of one building element from its dimensions, for example a timber joist floor or a pile.

1. Put the cursor in the chapter where the item should go.
2. On the **Budget** tab, click **Cost recipe**.
3. Choose a recipe and fill in the dimensions. The cost breakdown follows as you type.
4. Click **Place in estimate**. You get one estimate item with the lines of the recipe below it, as one undo step. After that they are ordinary lines.

To compare designs, click **Add these dimensions as a variant** for each set of dimensions. The list shows them in order of cost. **Place variants as estimate variants** gives each one its own variant in the estimate.

A line marked with * uses an indicative value: a price or labour norm from the recipe, or a reference price from the library. Enter your own price in the price library. The included recipes calculate in euros; if the estimate uses another currency, the dialog says so. The recipe works out cost only; it does not check whether a design is strong enough.

To check whether a newer catalogue has other prices, see [Price sources and updates](help:price-sources).

### Make your own recipe from an item

If you use an item more often, for example from a master estimate, save it as a recipe.

1. Right-click the item and choose **Save as recipe…**. This is only there for an item with lines.
2. Choose for each line whether it follows. **Per m** (the unit of the item) follows the quantity; **Fixed** stays the same, such as a one-off delivery.
3. Click **Save**. The recipe is now under **Own recipes** in the **Cost recipe** dialog. A recipe with the same name is replaced.

Own recipes are kept on this computer only, not in the estimate file. To use one on another computer, export it and import it there.

The prices are fixed on the day you save the recipe; the dialog shows that date. If a price changes later, save the item again under the same name. Only labour with a rate group uses the hourly rate of the estimate you place the recipe in. A percentage line goes along as an amount. Codes, notes, text lines and a reduced VAT rate do not go along; check the VAT rate after placing the recipe.

When you place the recipe in an estimate, the lines follow the quantity of the item. They have an arrow ↑. Change 25 m to 50 m and they double; lines set to **Fixed** stay the same. If you type another quantity in a line yourself, that line stops following. The lines of the included recipes do not follow; place such a recipe again when the dimensions change.

Under **Own recipes** you can import a recipe as a JSON file and export one. The same file works in the library, the calculation service and the MCP server.
