import type { ImageMetadata } from 'astro';

// Images are picked up by file name, no configuration needed:
//   src/assets/products/<product-slug>.photo.jpg          real photo
//   src/assets/products/<product-slug>.illustration.png   drawing
//   src/assets/site/<name>.photo.jpg                      page graphics (hero, lab): decorative drawings, not draft
// Add ".draft" before the extension (tappo-haurio.photo.draft.jpg) for placeholders and
// AI concept images: they show a "draft" badge and are left out of the public build.
const files = import.meta.glob<ImageMetadata>('../assets/{products,site}/*.{jpg,jpeg,png,webp,avif}', {
  eager: true,
  import: 'default',
});

export const isPublic = import.meta.env.PUBLIC_INDEXABLE === 'true';

export interface Pic { src: ImageMetadata; draft: boolean }
export type PicKind = 'photo' | 'illustration';

export function images(dir: 'products' | 'site', name: string): Partial<Record<PicKind, Pic>> {
  const out: Partial<Record<PicKind, Pic>> = {};
  for (const [file, src] of Object.entries(files)) {
    const m = file.match(/assets\/(products|site)\/(.+?)\.(photo|illustration)(\.draft)?\.[a-z]+$/);
    if (!m || m[1] !== dir || m[2] !== name) continue;
    const draft = Boolean(m[4]);
    if (draft && isPublic) continue;
    const kind = m[3] as PicKind;
    const current = out[kind];
    if (current && current.draft === draft) console.warn(`[images] two ${draft ? 'draft ' : ''}${kind} files for "${name}": ${file.split('/').pop()} is ignored, keep one.`);
    if (!current || (current.draft && !draft)) out[kind] = { src, draft };
  }
  return out;
}
