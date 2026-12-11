import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetPracticeIndexCache } from '../../src/practice/index-client';
import { loadCoursePapersSummary, resetCoursePapersCache } from '../../src/practice/papers';

describe('Wave 2 lazy PYQ papers loader', () => {
  afterEach(() => {
    resetPracticeIndexCache();
    resetCoursePapersCache();
    vi.restoreAllMocks();
  });

  it('skips fetching papers JSON when index reports 0 parsed sessions', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        schema: 'index/1',
        courses: {
          B21ML01LC: {
            title: 'Malayalam',
            outline_sha: 'a'.repeat(64),
            outline_nodes: 10,
            papers_sha: 'b'.repeat(64),
            papers_count: 1,
            papers_parsed: 0,
            papers_tier: 0
          }
        }
      })
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await loadCoursePapersSummary('B21ML01LC');
    expect(res).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith('/data/practice/index.json');
  });

  it('lazily fetches hash-busted papers summary when parsed sessions > 0', async () => {
    const sha = '0123456789abcdef'.repeat(4);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          schema: 'index/1',
          courses: {
            B21CA07DC: {
              title: 'Python',
              outline_sha: 'a'.repeat(64),
              outline_nodes: 12,
              papers_sha: sha,
              papers_count: 2,
              papers_parsed: 2,
              papers_tier: 2
            }
          }
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          schema: 'papers/1',
          course: 'B21CA07DC',
          mode: 'reference',
          unique_sessions: 2,
          tier: 2,
          unit_weights: [
            {
              node_id: 'n0002',
              sessions_hit: 2,
              sessions_total: 2,
              total_marks: 14,
              mark_share_pct: 40,
              sec_types: ['Sec A (2m)'],
              repeat_count: 1
            }
          ],
          families: []
        })
      });
    vi.stubGlobal('fetch', fetchMock);

    const res = await loadCoursePapersSummary('B21CA07DC');
    expect(res?.tier).toBe(2);
    expect(res?.unit_weights[0]?.repeat_count).toBe(1);
    expect(fetchMock).toHaveBeenNthCalledWith(2, `/data/practice/papers/B21CA07DC.json?h=${sha.slice(0, 12)}`);
  });
});
