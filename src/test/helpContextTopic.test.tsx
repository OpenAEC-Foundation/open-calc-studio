import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import i18next from '@/i18n/config';
import { useAppStore } from '@/state/appStore';
import type { ContentTab } from '@/state/slices/uiSlice';
import { contextTopicId, VIEW_TOPICS } from '@/help/contextTopic';
import { onHelpRequest } from '@/help/helpNavigation';
import { HelpLink } from '@/components/common/HelpLink';
import Modal from '@/components/common/Modal';

/**
 * F1 opens help on the topic for the place the user is in (#148). These
 * checks build that place from small fixtures and the store.
 */

const topicIds = new Set(readdirSync(join(process.cwd(), 'src', 'help', 'topics', 'en'))
  .filter(file => file.endsWith('.md')).map(file => file.replace(/\.md$/, '')));

const initial = useAppStore.getState();
let root: Root | undefined;
let node: HTMLDivElement | undefined;

function html(markup: string): void {
  document.body.innerHTML = markup;
}
const $ = (selector: string) => document.querySelector(selector)!;

function withDocument(tab: ContentTab = 'grid') {
  const s = useAppStore.getState();
  s.addDocument({ id: 'help-context', items: [] });
  useAppStore.setState({ activeContentTab: tab, isEditing: false });
}

async function mount(element: React.ReactNode) {
  node = document.createElement('div');
  document.body.appendChild(node);
  root = createRoot(node);
  await act(async () => root!.render(element));
  // Modal opens over two animation frames.
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 40)); });
}

function captureHelp() {
  const requests: Array<string | undefined> = [];
  const stop = onHelpRequest(request => requests.push(request.topicId));
  return { requests, stop };
}

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18next.changeLanguage('en');
  useAppStore.setState(initial, true);
  useAppStore.setState({ documents: [], activeContentTab: 'grid', isEditing: false });
  document.body.innerHTML = '';
});

afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = undefined;
  node?.remove();
  node = undefined;
  document.body.innerHTML = '';
});

describe('contextTopicId: where the user is', () => {
  it('nothing focused and no estimate open: the first-estimate page', () => {
    html('<div class="start-empty-main"><button>Open</button></div>');
    expect(contextTopicId(document.body)).toBe('first-estimate');
    expect(contextTopicId(null)).toBe('first-estimate');
  });

  it.each(Object.entries(VIEW_TOPICS))('nothing focused in the %s view: %s', (tab, topic) => {
    withDocument(tab as ContentTab);
    html('<main class="main-view"><div class="workspace-body"></div></main>');
    expect(contextTopicId(document.body)).toBe(topic);
  });

  it('a ribbon or navigation button keeps the topic of the view, not of the button', () => {
    withDocument('review');
    html('<nav class="workspace-nav"><button id="nav">Review center</button></nav>');
    expect(contextTopicId($('#nav'))).toBe('review-center');
  });

  it('a selected cell of the grid follows the view; typing in a cell is editing', () => {
    withDocument('grid');
    html('<div class="cost-grid-wrapper" tabindex="0"><div class="cell"><input id="editor"></div></div>');
    expect(contextTopicId($('.cost-grid-wrapper'))).toBe('structure');
    expect(contextTopicId($('#editor'))).toBe('structure'); // an input, but not editing a cell
    useAppStore.setState({ isEditing: true });
    expect(contextTopicId($('#editor'))).toBe('editing');
  });

  it('the grid inside 3D & quantities belongs to the IFC page', () => {
    withDocument('viewer3d');
    html('<div class="cost-grid-wrapper" tabindex="0"></div>');
    expect(contextTopicId($('.cost-grid-wrapper'))).toBe('ifc');
  });

  it('measurement lines in the grid win over the grid', () => {
    withDocument('grid');
    useAppStore.setState({ isEditing: true });
    html('<div class="cost-grid-wrapper"><div class="measurement-block" data-help-topic="measurement"><input id="len"></div></div>');
    expect(contextTopicId($('#len'))).toBe('measurement');
  });

  it('side panels: structure tree, variants, price and quantity origin', () => {
    withDocument('grid');
    html(`
      <aside class="left-panel"><div class="schedule-tree-wrap" data-help-topic="structure"><button id="tree">Foundations</button></div></aside>
      <aside class="right-panel">
        <section class="quantity-origin-card" data-help-topic="price-sources"><button id="price">Catalogue</button></section>
        <section class="quantity-origin-card" data-help-topic="quantity-origin"><button id="qty">Go to source</button></section>
        <div data-help-topic="variants"><input id="variant"></div>
        <textarea id="notes"></textarea>
      </aside>`);
    expect(contextTopicId($('#tree'))).toBe('structure');
    expect(contextTopicId($('#price'))).toBe('price-sources');
    expect(contextTopicId($('#qty'))).toBe('quantity-origin');
    expect(contextTopicId($('#variant'))).toBe('variants');
    // Properties without a card of its own: the view decides.
    expect(contextTopicId($('#notes'))).toBe('structure');
  });

  it('the assistant, floating or as its button', () => {
    withDocument('grid');
    html('<div class="chat-floating"><div class="chat-panel" data-help-topic="assistant"><textarea id="ask"></textarea></div></div><button class="chat-fab" data-help-topic="assistant" id="fab">💬</button>');
    expect(contextTopicId($('#ask'))).toBe('assistant');
    expect(contextTopicId($('#fab'))).toBe('assistant');
  });

  it('focus inside a dialog: the dialog topic', () => {
    withDocument('grid');
    html(`
      <div class="modal-dialog settings-dialog" role="dialog" aria-modal="true" data-help-topic="settings"><select id="lang"></select></div>`);
    expect(contextTopicId($('#lang'))).toBe('settings');
    html('<div class="resource-picker" data-help-topic="price-libraries" role="dialog" aria-modal="true"><input id="search"></div>');
    expect(contextTopicId($('#search'))).toBe('price-libraries');
  });

  it('a dialog without a topic gives no topic, not the one of the view behind it', () => {
    withDocument('review');
    html('<div class="modal-dialog wizard-modal" role="dialog" aria-modal="true"><button id="next">Next</button></div>');
    expect(contextTopicId($('#next'))).toBeUndefined();
    expect(contextTopicId(document.body)).toBeUndefined();
  });

  it('a dialog open while focus sits elsewhere: the top dialog wins', () => {
    withDocument('grid');
    html(`
      <button id="ribbon">Paste</button>
      <div class="modal-dialog settings-dialog" role="dialog" aria-modal="true"></div>
      <div class="modal-dialog pdf-link-dialog" role="dialog" aria-modal="true" data-help-topic="pdf"></div>`);
    expect(contextTopicId(document.body)).toBe('pdf');
    expect(contextTopicId($('#ribbon'))).toBe('pdf');
  });

  it('a closing dialog and a non-modal panel do not count as open dialogs', () => {
    withDocument('rapport');
    html(`
      <div class="modal-dialog settings-dialog" role="dialog" aria-modal="true" aria-hidden="true" inert></div>
      <div class="import-warnings-panel" role="dialog" aria-modal="false" data-help-topic="import"><button id="copy">Copy</button></div>`);
    expect(contextTopicId(document.body)).toBe('reports');
    // Inside the warnings panel itself it does count.
    expect(contextTopicId($('#copy'))).toBe('import');
  });

  it('Projects & files: the first-estimate page', () => {
    withDocument('grid');
    html('<div class="workspace-project-drawer" data-help-topic="first-estimate" role="dialog" aria-modal="true"><aside class="start-sidebar" data-help-topic="first-estimate"><button id="new">New budget</button></aside></div>');
    expect(contextTopicId($('#new'))).toBe('first-estimate');
    expect(contextTopicId(document.body)).toBe('first-estimate');
  });

  function backstage(activeLabel: string, panel = '') {
    return `<div class="backstage-overlay backstage-open has-panel">
      <div class="backstage-sidebar"><div class="backstage-items">
        <button class="backstage-item active" id="item"><span class="backstage-item-label">${activeLabel}</span></button>
      </div></div>
      <div class="backstage-content">${panel}</div>
    </div>`;
  }

  it('the File menu with its Import panel', () => {
    withDocument('grid');
    html(backstage(i18next.t('backstage:import'), '<div class="bs-panel" data-help-topic="import"><section class="bs-panel-group" data-import-group="estimate"><button id="opt">CSV</button></section></div>'));
    expect(contextTopicId($('#opt'))).toBe('import');
    expect(contextTopicId(document.body)).toBe('import');
  });

  it('the File menu with its Export or Open panel, also with focus on the menu item', async () => {
    withDocument('grid');
    html(backstage(i18next.t('backstage:export'), '<div class="bs-panel" data-help-topic="export"><button id="opt">BC3</button></div>'));
    expect(contextTopicId($('#opt'))).toBe('export');
    await i18next.changeLanguage('nl');
    html(backstage(i18next.t('backstage:open'), '<div class="bs-panel" data-help-topic="save-and-recover"><button id="opt">Open</button></div>'));
    expect(contextTopicId($('#item'))).toBe('save-and-recover');
  });

  it('the bare File menu or its help page gives no topic', () => {
    withDocument('pdf');
    html(backstage(i18next.t('help:menu')));
    expect(contextTopicId($('#item'))).toBeUndefined();
    expect(contextTopicId(document.body)).toBeUndefined();
  });

  it('a dialog over the File menu wins over the menu', () => {
    withDocument('grid');
    html(backstage(i18next.t('backstage:export')) + '<div class="modal-dialog column-mapping-dialog" role="dialog" aria-modal="true" data-help-topic="import"><select id="col"></select></div>');
    expect(contextTopicId($('#col'))).toBe('import');
    expect(contextTopicId(document.body)).toBe('import');
  });
});

describe('every topic the app points at exists', () => {
  it('the view mapping', () => {
    for (const topic of Object.values(VIEW_TOPICS)) if (topic) expect(topicIds, topic).toContain(topic);
  });

  // Reads every source file, which is slow on a loaded machine: hence the longer timeout.
  it('every data-help-topic, helpTopic and HelpLink topicId in the source', () => {
    const src = join(process.cwd(), 'src');
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) { if (name !== 'test') walk(path); }
        else if (/\.tsx?$/.test(name)) files.push(path);
      }
    };
    walk(src);
    const used: Array<{ file: string; topic: string }> = [];
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      for (const match of text.matchAll(/(?:data-help-topic|helpTopic|topicId)=["']([^"']+)["']/g)) {
        used.push({ file: file.slice(src.length + 1), topic: match[1] });
      }
    }
    expect(used.length).toBeGreaterThan(10);
    for (const { file, topic } of used) expect(topicIds, `${file}: ${topic}`).toContain(topic);
  }, 60_000);
});

describe('HelpLink', () => {
  it('asks for its topic on click, with the help text as name and tooltip', async () => {
    const help = captureHelp();
    await mount(<HelpLink topicId="price-libraries" />);
    const button = $('.help-link') as HTMLButtonElement;
    expect(button.getAttribute('type')).toBe('button');
    expect(button.getAttribute('aria-label')).toBe(i18next.t('help:helpOnThis'));
    expect(button.title).toBe(i18next.t('help:helpOnThis'));
    await act(async () => button.click());
    help.stop();
    expect(help.requests).toEqual(['price-libraries']);
  });

  it('the shared Modal shows it in the header and marks the dialog for F1', async () => {
    const help = captureHelp();
    await mount(<Modal open onClose={() => {}} title="Quantity origin" helpTopic="quantity-origin"><input id="field" /></Modal>);
    const dialog = $('[role="dialog"]');
    expect(dialog.getAttribute('data-help-topic')).toBe('quantity-origin');
    const link = dialog.querySelector('.modal-header .help-link') as HTMLButtonElement;
    expect(link.nextElementSibling?.classList.contains('modal-close-btn')).toBe(true);
    expect(contextTopicId($('#field'))).toBe('quantity-origin');
    await act(async () => link.click());
    help.stop();
    expect(help.requests).toEqual(['quantity-origin']);
  });

  it('a Modal without a topic gets no link and no marker', async () => {
    await mount(<Modal open onClose={() => {}} title="Wizard" className="wizard-modal"><p /></Modal>);
    expect(document.querySelector('.wizard-modal .help-link')).toBeNull();
    expect(document.querySelector('.wizard-modal')!.hasAttribute('data-help-topic')).toBe(false);
  });
});
