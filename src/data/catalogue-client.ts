/** Catalogue loader with stale-while-revalidate speed via SW cache. */
import { buildCatalogueIndex } from '../core/catalogue';
import type { CatalogueIndex, CatalogueManifest, RawProgramme } from '../core/types';

export async function loadCatalogue(): Promise<{ index: CatalogueIndex; manifest: CatalogueManifest | null }> {
  const [dataResp, manResp] = await Promise.all([
    fetch('/data/data.json'),
    fetch('/data/manifest.json').catch(() => null)
  ]);
  if (!dataResp.ok) {
    throw new Error(`Failed to load catalogue (${dataResp.status})`);
  }
  const raw = (await dataResp.json()) as RawProgramme[];
  const manifest = manResp && manResp.ok ? ((await manResp.json()) as CatalogueManifest) : null;
  return { index: buildCatalogueIndex(raw, manifest?.generatedAt), manifest };
}
