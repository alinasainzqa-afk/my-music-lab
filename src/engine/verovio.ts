/** Thin wrapper around the Verovio WASM toolkit. Lazily loaded (several MB). */
import type { VerovioToolkit } from 'verovio/esm';

let toolkitPromise: Promise<VerovioToolkit> | null = null;

export function getToolkit(): Promise<VerovioToolkit> {
  if (!toolkitPromise) {
    toolkitPromise = (async () => {
      const [{ default: createVerovioModule }, { VerovioToolkit }] = await Promise.all([import('verovio/wasm'), import('verovio/esm')]);
      const module = await createVerovioModule();
      return new VerovioToolkit(module);
    })();
  }
  return toolkitPromise;
}

export interface RenderOptions {
  /** Available width in CSS px */
  widthPx: number;
  /** Verovio scale in percent (40 ≈ comfortable screen size) */
  scale: number;
}

/** Render the whole score as one continuous tall page (screen editing view). */
export async function renderContinuous(musicxml: string, o: RenderOptions): Promise<string> {
  const tk = await getToolkit();
  // Verovio page units are 1/10 mm at scale 100; at scale s, 1 unit ≈ s/100 px * (some ratio). Width in units = px * 100 / scale.
  tk.setOptions({
    pageWidth: Math.max(800, Math.round((o.widthPx * 100) / o.scale)),
    pageHeight: 60000,
    adjustPageHeight: true,
    breaks: 'auto',
    scale: o.scale,
    pageMarginLeft: 60,
    pageMarginRight: 60,
    pageMarginTop: 60,
    pageMarginBottom: 60,
    header: 'auto',
    footer: 'none',
    svgViewBox: false,
  });
  if (!tk.loadData(musicxml)) throw new Error('Verovio no pudo leer la partitura');
  return tk.renderToSVG(1);
}

/** Render paginated A4 pages for print/PDF. */
export async function renderPages(musicxml: string): Promise<string[]> {
  const tk = await getToolkit();
  tk.setOptions({
    pageWidth: 2100,
    pageHeight: 2970,
    adjustPageHeight: false,
    breaks: 'auto',
    scale: 40,
    header: 'auto',
    footer: 'auto',
    svgViewBox: true,
    pageMarginLeft: 100,
    pageMarginRight: 100,
    pageMarginTop: 100,
    pageMarginBottom: 100,
  });
  if (!tk.loadData(musicxml)) throw new Error('Verovio no pudo leer la partitura');
  const pages: string[] = [];
  for (let p = 1; p <= tk.getPageCount(); p++) pages.push(tk.renderToSVG(p));
  return pages;
}

/** One standalone SVG of the full score (export). */
export async function renderSingleSvg(musicxml: string): Promise<string> {
  const tk = await getToolkit();
  tk.setOptions({ pageWidth: 2100, pageHeight: 60000, adjustPageHeight: true, breaks: 'auto', scale: 40, svgViewBox: true, footer: 'none', header: 'auto' });
  if (!tk.loadData(musicxml)) throw new Error('Verovio no pudo leer la partitura');
  return tk.renderToSVG(1);
}

/** A small standalone SVG (a few notes), for drills. */
export async function renderSnippet(musicxml: string, scale = 60): Promise<string> {
  const tk = await getToolkit();
  tk.setOptions({ pageWidth: 600, pageHeight: 400, adjustPageHeight: true, adjustPageWidth: true, breaks: 'none', scale, svgViewBox: true, footer: 'none', header: 'none', pageMarginLeft: 20, pageMarginRight: 20, pageMarginTop: 20, pageMarginBottom: 20 });
  if (!tk.loadData(musicxml)) throw new Error('Verovio no pudo leer el fragmento');
  return tk.renderToSVG(1);
}
