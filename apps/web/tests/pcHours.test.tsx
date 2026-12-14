import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { usePcHoursIst } from '../src/hooks/usePcHours';

describe('PC hours tick (final review)', () => {
  afterEach(() => vi.useRealTimers());

  it('turns true when 11:00 IST comes, without any other change', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-14T10:58:00+05:30'));
    const { result } = renderHook(() => usePcHoursIst(60_000));
    expect(result.current).toBe(false);
    act(() => {
      vi.setSystemTime(new Date('2026-12-14T11:00:30+05:30'));
      vi.advanceTimersByTime(60_000);
    });
    expect(result.current).toBe(true);
  });
});
