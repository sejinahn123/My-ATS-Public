import { afterEach, describe, expect, it, vi } from 'vitest';
import { customFetch, ResponseParseError } from '../../../../lib/api-client-react/src/custom-fetch';

afterEach(() => vi.unstubAllGlobals());

describe('API response parsing', () => {
  it('rejects the Vite HTML fallback instead of exposing it as dashboard data', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(
      '<!doctype html><html><div id="root"></div></html>',
      { headers: { 'content-type': 'text/html' } },
    )));
    await expect(customFetch('/api/dashboard')).rejects.toBeInstanceOf(ResponseParseError);
  });

  it('returns JSON data and accepts an empty deletion response', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(Response.json({ recentAnalyses: [], recentInterviews: [] }))
      .mockResolvedValueOnce(new Response(null, { status: 204 })));
    await expect(customFetch('/api/dashboard')).resolves.toEqual({ recentAnalyses: [], recentInterviews: [] });
    await expect(customFetch('/api/resumes/1', { method: 'DELETE' })).resolves.toBeNull();
  });
});
