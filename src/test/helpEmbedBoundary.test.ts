import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as hostRoot from '@/lib/hostRoot';
import { contextTopicId } from '@/help/contextTopic';
import { showCommand } from '@/help/commands';
import { useAppStore } from '@/state/appStore';

const initial = useAppStore.getState();
let wrapper: HTMLDivElement, portal: HTMLDivElement, outside: HTMLDivElement;
beforeEach(() => {
  useAppStore.setState(initial, true);
  useAppStore.getState().addDocument({ id: 'help-boundary', items: [] });
  useAppStore.getState().setActiveContentTab('grid');
  wrapper = document.createElement('div'); portal = document.createElement('div'); outside = document.createElement('div');
  document.body.append(outside, wrapper, portal);
  vi.spyOn(hostRoot, 'isEmbedded').mockReturnValue(true);
  vi.spyOn(hostRoot, 'getHostRoot').mockReturnValue(wrapper);
  vi.spyOn(hostRoot, 'getPortalTarget').mockReturnValue(portal);
});
afterEach(() => {
  vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers();
  outside.remove(); wrapper.remove(); portal.remove();
  useAppStore.setState(initial, true);
});

describe('help respects the embedded application boundary', () => {
  it('ignores a modal and File menu belonging to the surrounding website', () => {
    outside.innerHTML = '<div role="dialog" data-help-topic="pdf"></div><div class="backstage-overlay"><div class="backstage-content"><div data-help-topic="import"></div></div></div>';
    expect(contextTopicId(wrapper)).toBe('structure');
  });
  it('still finds its own portal dialogs', () => {
    portal.innerHTML = '<div role="dialog" data-help-topic="measurement"></div>';
    expect(contextTopicId(wrapper)).toBe('measurement');
  });
  it('highlights its own button when the surrounding website has an identical help identifier', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 16));
    outside.innerHTML = '<button data-help-id="nav.projects">Host control</button>';
    wrapper.innerHTML = '<button data-help-id="nav.projects">Calc control</button>';
    showCommand('nav.projects');
    await vi.advanceTimersByTimeAsync(16);
    expect(wrapper.querySelector('button')!.hasAttribute('data-help-spotlight')).toBe(true);
    expect(outside.querySelector('button')!.hasAttribute('data-help-spotlight')).toBe(false);
    await vi.advanceTimersByTimeAsync(4000);
  });
});
