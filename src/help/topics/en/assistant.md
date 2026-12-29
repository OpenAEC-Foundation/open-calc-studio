---
title: The estimating assistant
section: review
order: 20
keywords: switch on, extension, assistant, chat, ai, ask a question, prompt, proposal, apply, undo, artificial intelligence, claude, openai, chatgpt, ollama, local model, api key
---

Use this page when you want to ask the assistant about the open estimate, or have it propose new estimate lines that you check before they go in.

## Switching the assistant on

The assistant is off by default, and then shows nowhere in the program.

1. Open **File › Extensions**.
2. Switch on **Prompt & Estimate**. The program remembers this on this computer.

Switch it off again and it disappears from the screen. The AI model you connected is kept. It is not available on a phone, or in an estimate that is open inside another website.

## Where you find it

- **Prompt & Estimate** in the navigation on the left puts the assistant on the left and the estimate on the right, so you can watch the effect of every change.
- The chat button at the bottom right opens the **OpenAEC estimating assistant** as a panel over your work. You switch that button on under **Preferences › Appearance**.

The assistant always works in the estimate that is open. **Clear conversation** (the bin at the top) starts a new conversation.

## What it can do without an AI model

Open Calc Studio comes without an AI model. The assistant then answers a few questions from the estimate itself:

- the total, with a breakdown per chapter ("What is the total?");
- the list of chapters with their amounts ("Which chapters are there?");
- the five most expensive chapters ("What is the most expensive chapter?");
- the total number of labour hours ("How many hours are there in total?");
- the cost per square metre ("How much per m²?"). This uses the key figure **BVO** (gross floor area) under **Project key figures** in **Project details** on the **Budget** tab.

It can also add one line when you type it in this form: "Add under 21.01 a line: 12 m³ Concrete C30 at 145". Use the number of an existing estimate item, then quantity, unit, description and price. Hours cannot be added this way.

The assistant understands these questions in English and Dutch. In other languages it understands its own suggestion buttons and questions that contain "m²"; adding a line works only with the English or Dutch form above. The suggestion buttons only show what works for you.

Other questions and changes, such as raising a quantity by 10%, need an AI model.

## Connect an AI model of your own

This works in the desktop program. A browser has no safe place for the key.

1. Open **Preferences › AI model**, or click **AI model settings** in the assistant.
2. Choose the **Connection**: Claude (Anthropic), OpenAI, a **Local model (Ollama)** or **Other address (OpenAI format)**.
3. Enter the **Model name** and the **Key (API key)**. You make the key in your account with the provider, who charges you for the use. A local model needs no key.
4. Click **Test connection**. The answer, or what is wrong, appears in the window.
5. Click **Save**.

Above the input box you read who gets your question. With a provider on the internet, every question goes there together with the estimate and its prices. A local model works on your own computer, so nothing leaves it.

The key stays in the password store of your computer. It is not in your estimates, and the program does not show it again. **Remove key** takes it out when you save.

## Checking a proposal

The assistant never changes the estimate by itself. When it wants to change something, it shows a proposal first:

1. Read the list of proposed changes and the **Financial preview**, which shows the totals before and after.
2. Open **Assumptions and pricing basis** to see what the proposal is based on.
3. Click **Apply to estimate** to make the changes, or **Discard** to drop them.

The model is told not to make up prices: a line without a known price stays empty. If the proposal still has prices that are not in your question or in the estimate, the assistant lists them. Check those before you apply.

If you changed the estimate in the meantime, the proposal can no longer be applied; send the request again. After applying, **Undo entire proposal** takes all its changes back at once, as long as you have not made later edits.
