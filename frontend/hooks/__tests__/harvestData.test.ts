/**
 * @vitest-environment jsdom
 */

import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAutoCompoundSettings } from '../useAutoCompoundSettings';
import { useHarvestHistory } from '../useHarvestHistory';

const ADDRESS = '0x1111111111111111111111111111111111111111';
const SETTING = {
  protocol: 'morpho',
  chain: 'base',
  asset: 'USDC',
  enabled: false,
  min_threshold_usd: null,
};

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('failed harvest loads', () => {
  it('reports a 502 history response as an error, not as an empty history', async () => {
    fetchMock.mockResolvedValue(new Response('{"error":"down"}', { status: 502 }));
    const { result } = renderHook(() => useHarvestHistory(ADDRESS));
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.error).toMatch(/could not load/i);
  });

  it('reports a 502 settings response as an error', async () => {
    fetchMock.mockResolvedValue(new Response('{"error":"down"}', { status: 502 }));
    const { result } = renderHook(() => useAutoCompoundSettings(ADDRESS));
    await waitFor(() => expect(result.current.error).toMatch(/could not load/i));
  });

  it('keeps the stored setting and rejects when a change is not saved', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ settings: [SETTING] }));
    const { result } = renderHook(() => useAutoCompoundSettings(ADDRESS));
    await waitFor(() => expect(result.current.settings).toHaveLength(1));

    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 502 }));
    await act(async () => {
      await expect(result.current.setEnabled(SETTING, true)).rejects.toThrow();
    });
    expect(result.current.settings[0].enabled).toBe(false);

    fetchMock.mockResolvedValueOnce(Response.json({ ok: true }));
    await act(() => result.current.setEnabled(SETTING, true));
    expect(result.current.settings[0].enabled).toBe(true);
  });
});
