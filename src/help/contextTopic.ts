/**
 * Which help topic fits the place the user is working in, for F1. `target` is
 * the focused element (or the element under the cursor). Returns undefined
 * when no topic fits; the help page then opens on its first topic.
 *
 * Placeholder: only the explicit `data-help-topic` marker, until the context help lands.
 */
export function contextTopicId(target: Element | null): string | undefined {
  return target?.closest<HTMLElement>('[data-help-topic]')?.dataset.helpTopic || undefined;
}
