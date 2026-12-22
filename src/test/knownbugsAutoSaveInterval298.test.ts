import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '@/state/appStore';
import { autoSaveDelay, startAutoSaveTimer } from '@/services/file/autoSave';
import { defaultSettings } from '@/utils/settings';

const initial = useAppStore.getState();
beforeEach(() => { vi.useFakeTimers(); useAppStore.setState(initial, true); });
afterEach(() => { vi.useRealTimers(); });

describe('knownbug 298: het autosave-interval volgt de instellingen', () => {
  it('rekent het interval uit de instelling, met een ondergrens van 30 seconden', () => {
    expect(autoSaveDelay({ ...defaultSettings, autoSaveInterval: 300_000 })).toBe(300_000);
    expect(autoSaveDelay({ ...defaultSettings, autoSaveInterval: 1_000 })).toBe(30_000);
    expect(autoSaveDelay({ ...defaultSettings, autoSaveInterval: 0 })).toBe(120_000);
  });

  it('gebruikt het interval dat pas na het starten geladen wordt', () => {
    const tick = vi.fn();
    const stop = startAutoSaveTimer(useAppStore, tick);
    // De opgeslagen instellingen komen later binnen dan de start van de timer.
    useAppStore.getState().setSettings({ ...defaultSettings, autoSaveInterval: 60_000 });
    vi.advanceTimersByTime(59_999);
    expect(tick).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(tick).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(60_000);
    expect(tick).toHaveBeenCalledTimes(2);
    stop();
  });

  it('volgt een later gewijzigd interval en stopt netjes', () => {
    const tick = vi.fn();
    const stop = startAutoSaveTimer(useAppStore, tick);
    useAppStore.setState({ settings: { ...useAppStore.getState().settings, autoSaveInterval: 40_000 } });
    vi.advanceTimersByTime(40_000);
    expect(tick).toHaveBeenCalledTimes(1);
    // Een andere instelling wijzigen start de timer niet opnieuw.
    useAppStore.setState({ settings: { ...useAppStore.getState().settings, autoSave: true } });
    vi.advanceTimersByTime(39_999);
    expect(tick).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(tick).toHaveBeenCalledTimes(2);
    stop();
    useAppStore.setState({ settings: { ...useAppStore.getState().settings, autoSaveInterval: 30_000 } });
    vi.advanceTimersByTime(600_000);
    expect(tick).toHaveBeenCalledTimes(2);
  });
});
