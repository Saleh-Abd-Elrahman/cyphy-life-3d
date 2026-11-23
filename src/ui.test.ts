import { afterEach, describe, expect, it, vi } from 'vitest';
import { createIdle, formatPoint, parseParams } from './ui';

describe('parseParams', () => {
  const ids = ['a', 'b'];
  it('reads the deep link, edit and list flags', () => {
    expect(parseParams('?project=b&edit=1&list=1', ids)).toEqual({ project: 'b', edit: true, list: true });
  });
  it('ignores unknown project ids and missing flags', () => {
    expect(parseParams('?project=nope', ids)).toEqual({ project: null, edit: false, list: false });
  });
});

describe('formatPoint', () => {
  it('rounds to 2 decimals as a pasteable array', () => {
    expect(formatPoint({ x: 1.23456, y: -0.001, z: -6 })).toBe('[1.23, 0, -6]');
  });
});

describe('createIdle', () => {
  afterEach(() => vi.useRealTimers());

  it('starts after the timeout, cycles projects, and stops on input', () => {
    vi.useFakeTimers();
    const log: string[] = [];
    const idle = createIdle({
      timeoutMs: 1000,
      cycleMs: 100,
      count: 2,
      onStart: () => log.push('start'),
      onShow: (i) => log.push(`show${i}`),
      onStop: () => log.push('stop'),
    });
    vi.advanceTimersByTime(999);
    expect(log).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(idle.isIdle()).toBe(true);
    vi.advanceTimersByTime(200);
    expect(log).toEqual(['start', 'show0', 'show1', 'show0']);
    idle.poke();
    vi.advanceTimersByTime(500);
    expect(idle.isIdle()).toBe(false);
    expect(log.at(-1)).toBe('stop');
  });
});
