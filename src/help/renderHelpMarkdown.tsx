import React from 'react';
import { renderInline } from '@/components/welcome/renderMarkdown';

/**
 * Markdown → React for help topics. Builds elements (no innerHTML). Supports
 * what the authoring rules allow: `##`/`###` headings, paragraphs, bullet and
 * numbered lists (one level), tables, `>` notes, and inline bold, italic,
 * `code` and links. A link to `help:<topic id>` opens that topic in the help
 * page instead of the browser.
 */
export function renderHelpMarkdown(md: string, onOpenTopic: (topicId: string) => void): React.ReactNode {
  const inline = (text: string) =>
    renderInline(text, (target, label, key) => {
      if (!target.startsWith('help:')) return undefined;
      const topicId = target.slice(5);
      return (
        <button key={key} type="button" className="help-topic-link" onClick={() => onOpenTopic(topicId)}>
          {label}
        </button>
      );
    });

  const lines = md.replace(/\r/g, '').split('\n');
  const blocks: React.ReactNode[] = [];
  let para: string[] = [];
  let key = 0;
  const flushPara = () => {
    if (para.length) blocks.push(<p key={key++}>{inline(para.join(' '))}</p>);
    para = [];
  };
  /** Collect the run of consecutive lines matching `pattern`, with the marker stripped. */
  const take = (start: number, pattern: RegExp): { items: string[]; next: number } => {
    const items: string[] = [];
    let i = start;
    while (i < lines.length && pattern.test(lines[i])) items.push(lines[i++].replace(pattern, ''));
    return { items, next: i };
  };
  const cells = (row: string) => row.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());

  const BULLET = /^\s*[-*+]\s+/, NUMBERED = /^\s*\d+[.)]\s+/, NOTE = /^>\s?/, ROW = /^\s*\|/;
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { flushPara(); i++; continue; }

    const heading = /^(#{2,6})\s+(.*)$/.exec(line);
    if (heading) {
      flushPara();
      blocks.push(heading[1].length === 2
        ? <h3 key={key++}>{inline(heading[2])}</h3>
        : <h4 key={key++}>{inline(heading[2])}</h4>);
      i++;
      continue;
    }

    if (BULLET.test(line)) {
      flushPara();
      const { items, next } = take(i, BULLET);
      blocks.push(<ul key={key++}>{items.map((item, j) => <li key={j}>{inline(item)}</li>)}</ul>);
      i = next;
      continue;
    }

    if (NUMBERED.test(line)) {
      flushPara();
      const { items, next } = take(i, NUMBERED);
      blocks.push(<ol key={key++}>{items.map((item, j) => <li key={j}>{inline(item)}</li>)}</ol>);
      i = next;
      continue;
    }

    if (NOTE.test(line)) {
      flushPara();
      const { items, next } = take(i, NOTE);
      blocks.push(<div key={key++} className="help-note" role="note">{inline(items.join(' '))}</div>);
      i = next;
      continue;
    }

    // A table: header row, a |---|---| separator, then body rows.
    if (ROW.test(line) && /^\s*\|?[\s:|-]+\|?\s*$/.test(lines[i + 1] ?? '') && (lines[i + 1] ?? '').includes('-')) {
      flushPara();
      const head = cells(line);
      const { items: rows, next } = take(i + 2, ROW);
      blocks.push(
        <div key={key++} className="help-table-wrap">
          <table>
            <thead><tr>{head.map((cell, j) => <th key={j} scope="col">{inline(cell)}</th>)}</tr></thead>
            <tbody>
              {rows.map((row, r) => (
                <tr key={r}>{cells(`|${row}`).map((cell, j) => <td key={j}>{inline(cell)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      i = next;
      continue;
    }

    para.push(line.trim());
    i++;
  }
  flushPara();
  return <>{blocks}</>;
}
