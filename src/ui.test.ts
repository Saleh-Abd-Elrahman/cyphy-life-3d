import { afterEach, describe, expect, it, vi } from 'vitest';
import { RELEASE_DEFAULT, createIdle, formatPoint, modelUrl, parseParams } from './ui';

describe('parseParams', () => {
  const ids = ['a', 'b'];
  it('reads the deep link, edit, list and release flags', () => {
    expect(parseParams('?project=b&edit=1&list=1&release=stay', ids)).toEqual({ project: 'b', edit: true, list: true, release: 'stay' });
  });
  it('ignores unknown project ids and missing or bad flags', () => {
    expect(parseParams('?project=nope&release=spin', ids)).toEqual({ project: null, edit: false, list: false, release: RELEASE_DEFAULT });
  });
});

describe('modelUrl', () => {
  const available = { '../scans/cad/tiago.glb': '/assets/tiago-123.glb', '../scans/cad/arm.STL': '/assets/arm-9.STL' };
  it('finds a CAD file by its name', () => {
    expect(modelUrl('arm.STL', available)).toBe('/assets/arm-9.STL');
  });
  it('returns null when no model is named or the file is missing, so the shape is drawn', () => {
    expect(modelUrl(undefined, available)).toBeNull();
    expect(modelUrl('gone.glb', available)).toBeNull();
  });
});

describe('formatPoint', () => {
  it('rounds to 2 decimals as a pasteable array', () => {
    expect(formatPoint({ x: 1.23456, y: -0.001, z: -6 })).toBe('[1.23, 0, -6]');
  });
});

describe('createIdle', () => {
  afterEach(() => vi.useRealTimers());

  it('starts after the timeout, shows each project for its dwell, zooms out between, and stops on input', () => {
    vi.useFakeTimers();
    const log: string[] = [];
    const idle = createIdle({
      timeoutMs: 1000,
      dwellMs: (i) => (i + 1) * 100,
      gapMs: 10,
      count: 2,
      onStart: () => log.push('start'),
      onShow: (i) => log.push(`show${i}`),
      onGap: () => log.push('gap'),
      onStop: () => log.push('stop'),
    });
    vi.advanceTimersByTime(999);
    expect(log).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(idle.isIdle()).toBe(true);
    vi.advanceTimersByTime(100 + 10 + 200 + 10);
    expect(log).toEqual(['start', 'show0', 'gap', 'show1', 'gap', 'show0']);
    idle.poke();
    vi.advanceTimersByTime(500);
    expect(idle.isIdle()).toBe(false);
    expect(log.at(-1)).toBe('stop');
  });
});
