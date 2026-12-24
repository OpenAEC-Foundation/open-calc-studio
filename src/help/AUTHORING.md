# Writing help topics

The in-app help (File → Help, F1) shows the files in `topics/<language>/<id>.md`.
English is the source: every topic exists in `topics/en/`. A language without
its own file for a topic shows the English text with a short notice.
`src/test/helpContent.test.ts` checks the rules marked **(tested)**.

## File

- One topic per file, named `<id>.md`; the id is lower case with hyphens and is
  the same in every language (`first-estimate.md`). **(tested)**
- The file starts with front matter **(tested)**:

  ```
  ---
  title: Your first estimate
  section: start
  order: 20
  keywords: new, begin, sample, example
  ---
  ```

  - `title`: what the contents list shows; sentence case, no full stop.
  - `section`: one of `start`, `estimate`, `execution`, `files`, `reports`,
    `models`, `review`, `workspace`, `reference` (see `sections.ts`).
  - `order`: position inside the section, low first; the same in every language.
  - `keywords`: words a user may type that are not in the title, comma separated,
    in the language of the file. Include the words of someone who does not know
    the app's own terms yet ("add row" next to "calculation line").

## Text

- Write for an estimator who has never seen the app. Say what a thing is for
  before how to click it. No developer terms, file paths or issue numbers.
- Start with one or two sentences that say when you need this page. Do not
  repeat the title as a `#` heading; the page shows the title itself. **(tested)**
- Use `##` for parts of the page and `###` below that. Keep a topic to roughly
  150–450 words; split it when it grows beyond that.
- Steps the user carries out are a numbered list, one action per step.
- Name things exactly as the app shows them, in **bold**: take the label from
  `src/i18n/locales/<language>/*.json`, never translate it yourself. Give the
  path with `›`: **File › Export**.
- Keys are written as `Ctrl+S` in code style. Add "on macOS use Command instead
  of Ctrl" only in the shortcuts topic.
- Describe only what a normal build shows. Leave out features behind an
  experimental flag or a build switch, or say when they appear ("only when
  signed in").
- Check every claim against the code or the running app. A step that does not
  work is worse than a missing topic.

## Markdown that the help page understands

Headings (`##`, `###`), paragraphs, bullet lists, numbered lists (one level, no
nesting), tables, `>` for a note, `**bold**`, `*italic*`, `` `code` `` and links.

- Link to another topic with `[its title](help:<id>)`; the id must exist. **(tested)**
- Web links must start with `https://`.
- No images, HTML, nested lists or code blocks.

## Dutch

`topics/nl/<id>.md` is the same page in Dutch: same id, section and order,
Dutch title, keywords and text. Write it as a Dutch estimator would say it, not
as a word-for-word translation, and use the labels from the `nl` locale files.
