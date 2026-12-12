/**
 * PDF pane: pdf.js in the webview (both platforms) with SyncTeX highlights as
 * an overlay. Forward/inverse search use @devtex/core's SyncTeX port.
 */
import * as pdfjs from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { scrollWithin } from './scroll.js';
import {
  decodeSyncTex,
  parseSyncTex,
  syncToPdf,
  syncToSource,
  clampZoom,
  stepZoom,
  type SyncTexData,
} from '@devtex/core';

type Rect = { left: number; top: number; right: number; bottom: number };

pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface PageView {
  wrap: HTMLElement;
  scale: number;
  heightPt: number;
  widthPt: number;
  /** Layout generation whose canvas is drawn (-1 = not yet). */
  renderedGen: number;
}

export class PdfPane {
  private pages: PageView[] = [];
  private synctex: SyncTexData | null = null;
  /** Absolute folder latexmk ran in (root's folder); SyncTeX inputs are relative to it. */
  private baseDir = '';
  private projectRoot = '';
  private overlay: HTMLElement | null = null;

  constructor(
    private readonly container: HTMLElement,
    private readonly onInverse: (file: string, line: number) => void,
    private readonly onZoom?: (zoom: number) => void,
  ) {
    this.visibleObserver = new IntersectionObserver((entries) => this.onVisible(entries), {
      root: container,
      rootMargin: '800px 0px',
    });
    // relayout when the pane is first shown or resized
    new ResizeObserver(() => {
      const w = this.container.clientWidth;
      if (this.doc !== null && w > 0 && Math.abs(w - this.layoutWidth) > 8) void this.render();
    }).observe(container);
    // trackpad pinch (ctrl+wheel in WebKit) zooms the PDF only
    container.addEventListener(
      'wheel',
      (ev) => {
        if (!ev.ctrlKey || this.doc === null) return;
        ev.preventDefault();
        this.pinch += ev.deltaY;
        if (this.pinchTimer !== null) return;
        this.pinchTimer = setTimeout(() => {
          const dir = this.pinch < 0 ? 1 : -1;
          this.pinch = 0;
          this.pinchTimer = null;
          void this.setZoom(stepZoom(this.zoom, dir, 0.25, 4));
        }, 120);
      },
      { passive: false },
    );
  }

  private pinch = 0;
  private pinchTimer: ReturnType<typeof setTimeout> | null = null;

  /** 1 = fit page width to the pane; other values multiply that. */
  private zoom = 1;
  private doc: pdfjs.PDFDocumentProxy | null = null;
  private task: pdfjs.PDFDocumentLoadingTask | null = null;
  /** Incremented per render so an older, slower render stops early. */
  private generation = 0;
  /** Incremented per load or clear so an older, slower load is dropped. */
  private loadSeq = 0;
  private marker: { page: number; x: number; y: number; rect: Rect | null } | null = null;

  async load(
    bytes: Uint8Array,
    synctexBytes: Uint8Array | null,
    baseDirAbs: string,
    projectRootAbs: string,
  ): Promise<void> {
    const seq = ++this.loadSeq;
    const task = pdfjs.getDocument({ data: bytes });
    let doc: pdfjs.PDFDocumentProxy;
    let synctex: SyncTexData | null;
    try {
      // the previous document stays up until the new one has been read
      doc = await task.promise;
      synctex = synctexBytes ? parseSyncTex(decodeSyncTex(synctexBytes)) : null;
    } catch (e) {
      await task.destroy();
      throw e;
    }
    if (seq !== this.loadSeq) {
      await task.destroy(); // a newer load or clear() took over
      return;
    }
    const previous = this.task;
    this.generation++; // stops page renders of the previous document
    this.baseDir = baseDirAbs;
    this.projectRoot = projectRootAbs;
    this.synctex = synctex;
    this.task = task;
    this.doc = doc;
    this.marker = null;
    this.sizes = [];
    await previous?.destroy(); // frees the previous document in the pdf.js worker
    await this.render();
  }

  /** The loaded PDF's bytes (for printing), or null when none is loaded. */
  async bytes(): Promise<Uint8Array | null> {
    return this.doc === null ? null : this.doc.getData();
  }

  getZoom(): number {
    return this.zoom;
  }

  /** Re-render at a new zoom, keeping the same relative scroll position. */
  async setZoom(z: number): Promise<void> {
    const next = clampZoom(z, 0.25, 4);
    if (next === this.zoom && this.pages.length > 0) return;
    this.zoom = next;
    this.onZoom?.(next);
    await this.render();
  }

  /** Drop the document (e.g. the PDF was deleted on disk) and show an empty-state note. */
  async clear(message: string): Promise<void> {
    this.generation++;
    this.loadSeq++;
    this.visibleObserver.disconnect();
    const task = this.task;
    this.task = null;
    this.doc = null;
    this.synctex = null;
    this.pages = [];
    this.sizes = [];
    this.marker = null;
    this.overlay = null;
    const note = document.createElement('div');
    note.className = 'dt-pdf-empty';
    note.textContent = message;
    this.container.replaceChildren(note);
    await task?.destroy();
  }

  hasDocument(): boolean {
    return this.doc !== null;
  }

  /** Page sizes in PDF points at scale 1, cached per document. */
  private sizes: { w: number; h: number }[] = [];
  private layoutWidth = 0;
  private readonly visibleObserver: IntersectionObserver;

  /**
   * Layout pass: sized placeholders for every page (cheap), then canvases are
   * drawn only for pages near the viewport (onVisible). Never blocks on
   * rasterizing the whole document.
   */
  private async render(): Promise<void> {
    const doc = this.doc;
    if (doc === null) return;
    const gen = ++this.generation;
    const c = this.container;
    const width = c.clientWidth;
    if (width === 0) return; // pane hidden: the ResizeObserver lays out once it is shown
    if (this.sizes.length !== doc.numPages) {
      const sizes: { w: number; h: number }[] = [];
      for (let i = 1; i <= doc.numPages; i++) {
        const vp = (await doc.getPage(i)).getViewport({ scale: 1 });
        if (gen !== this.generation) return;
        sizes.push({ w: vp.width, h: vp.height });
      }
      this.sizes = sizes;
    }
    const relTop = c.scrollHeight > 0 ? c.scrollTop / c.scrollHeight : 0;
    const relLeft = c.scrollWidth > 0 ? c.scrollLeft / c.scrollWidth : 0;
    const fitWidth = Math.max(300, width - 24);
    this.layoutWidth = width;
    this.visibleObserver.disconnect();
    const frag = document.createDocumentFragment();
    const pages: PageView[] = this.sizes.map((size, idx) => {
      const scale = (fitWidth / size.w) * this.zoom;
      const wrap = document.createElement('div');
      wrap.className = 'dt-pdf-page';
      wrap.dataset['page'] = String(idx + 1);
      wrap.style.width = `${Math.floor(size.w * scale)}px`;
      wrap.style.height = `${Math.floor(size.h * scale)}px`;
      frag.append(wrap);
      const pv: PageView = { wrap, scale, heightPt: size.h, widthPt: size.w, renderedGen: -1 };
      wrap.addEventListener('click', (ev) => this.onClick(ev, idx + 1, pv));
      return pv;
    });
    c.replaceChildren(frag);
    this.pages = pages;
    this.overlay = null;
    c.scrollTop = relTop * c.scrollHeight;
    c.scrollLeft = relLeft * c.scrollWidth;
    for (const pv of pages) this.visibleObserver.observe(pv.wrap);
    const m = this.marker;
    const mpv = m ? this.pages[m.page - 1] : undefined;
    if (m && mpv) this.drawMarker(mpv, m.page, m.x, m.y, m.rect);
  }

  private onVisible(entries: IntersectionObserverEntry[]): void {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      const n = Number((e.target as HTMLElement).dataset['page']);
      const pv = this.pages[n - 1];
      if (pv && pv.renderedGen !== this.generation) void this.renderPage(n, pv, this.generation);
    }
  }

  private async renderPage(n: number, pv: PageView, gen: number): Promise<void> {
    const doc = this.doc;
    if (doc === null) return;
    pv.renderedGen = gen;
    const page = await doc.getPage(n);
    if (gen !== this.generation) return;
    const vp = page.getViewport({ scale: pv.scale * window.devicePixelRatio });
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(vp.width);
    canvas.height = Math.floor(vp.height);
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    const ctx = canvas.getContext('2d');
    if (ctx === null) return;
    await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
    if (gen !== this.generation) return;
    pv.wrap.querySelector('canvas')?.remove();
    pv.wrap.prepend(canvas);
  }

  private toAbs(rel: string): string {
    return `${this.projectRoot}/${rel}`;
  }

  private toRel(abs: string): string | null {
    const prefix = `${this.projectRoot}/`;
    return abs.startsWith(prefix) ? abs.slice(prefix.length) : null;
  }

  private onClick(ev: MouseEvent, page: number, pv: PageView): void {
    if (this.synctex === null) return;
    const rect = pv.wrap.getBoundingClientRect();
    const x = (ev.clientX - rect.left) / pv.scale;
    const y = (ev.clientY - rect.top) / pv.scale;
    const src = syncToSource(this.synctex, page, x, y, this.baseDir);
    const rel = src ? this.toRel(src.file) : null;
    if (src && rel !== null) {
      this.drawMarker(pv, page, x, y, null);
      this.onInverse(rel, src.line);
    }
  }

  /**
   * Source -> PDF: scroll to and highlight (file, line). Returns false without
   * SyncTeX data. `quiet` (cursor-follow): only scroll when the target is off
   * screen; `scroll: false` (scroll lock) only moves the highlight. Scrolls this
   * pane only, never its ancestors.
   */
  reveal(relFile: string, line: number, opts: { quiet?: boolean; scroll?: boolean } = {}): boolean {
    if (this.synctex === null) return false;
    const loc = syncToPdf(this.synctex, this.toAbs(relFile), line, this.baseDir);
    if (!loc) return false;
    const pv = this.pages[loc.page - 1];
    if (!pv) return false;
    this.drawMarker(pv, loc.page, loc.x, loc.y, loc.rect ?? null);
    if (this.overlay && opts.scroll !== false)
      scrollWithin(this.container, this.overlay, opts.quiet === true);
    return true;
  }

  /**
   * Scroll-lock: put the PDF position of (file, line) at the vertical centre of
   * the pane without drawing a highlight. Instant (no smooth scroll) so it tracks the editor.
   */
  centerOnSource(relFile: string, line: number): void {
    if (this.synctex === null) return;
    const loc = syncToPdf(this.synctex, this.toAbs(relFile), Math.floor(line), this.baseDir);
    const pv = loc ? this.pages[loc.page - 1] : undefined;
    if (!loc || !pv) return;
    // interpolate toward the next line on the same page so scrolling is smooth
    const whole = Math.floor(line);
    const next = syncToPdf(this.synctex, this.toAbs(relFile), whole + 1, this.baseDir);
    let y = loc.y;
    const r = loc.rect;
    if (r && r.bottom - r.top >= pv.heightPt / 3) {
      y = pv.heightPt / 2; // whole-page box (a Beamer frame): centre the slide
    } else if (next && next.page === loc.page && next.y > loc.y) {
      y += (next.y - loc.y) * (line - whole);
    }
    const c = this.container;
    const top = pv.wrap.getBoundingClientRect().top - c.getBoundingClientRect().top + c.scrollTop;
    c.scrollTop = Math.max(0, top + y * pv.scale - c.clientHeight / 2);
  }

  /**
   * Scroll Lock, PDF -> editor: the source line at the vertical centre of the
   * pane (the inverse of centerOnSource). Null without SyncTeX data or a project file there.
   */
  centerSource(): { file: string; line: number } | null {
    if (this.synctex === null) return null;
    const c = this.container;
    const edge = c.getBoundingClientRect().top + c.clientHeight / 2;
    for (let i = 0; i < this.pages.length; i++) {
      const pv = this.pages[i];
      if (!pv) continue;
      const r = pv.wrap.getBoundingClientRect();
      if (r.bottom <= edge) continue;
      const y = Math.max(0, Math.min(pv.heightPt, (edge - r.top) / pv.scale));
      const src = syncToSource(this.synctex, i + 1, pv.widthPt / 2, y, this.baseDir);
      const rel = src ? this.toRel(src.file) : null;
      return src && rel !== null ? { file: rel, line: src.line } : null;
    }
    return null;
  }

  private drawMarker(pv: PageView, page: number, x: number, y: number, r0: Rect | null): void {
    this.marker = { page, x, y, rect: r0 };
    this.overlay?.remove();
    const o = document.createElement('div');
    o.className = 'dt-pdf-highlight';
    // clamp to the page: SyncTeX boxes can overrun it (page-high vboxes, margins)
    const r =
      r0 === null
        ? null
        : {
            left: Math.max(0, r0.left),
            top: Math.max(0, r0.top),
            right: Math.min(pv.widthPt, r0.right),
            bottom: Math.min(pv.heightPt, r0.bottom),
          };
    const tall = r !== null && r.bottom - r.top >= pv.heightPt / 3;
    if (tall) {
      // a box this tall is a container, not a line. Beamer records a whole frame
      // against its \end{frame} line, so the honest answer is "this slide".
      o.classList.add('dt-pdf-highlight-page');
    } else if (r !== null && r.right > r.left + 2 && r.bottom > r.top) {
      o.style.left = `${r.left * pv.scale}px`;
      o.style.top = `${r.top * pv.scale}px`;
      o.style.width = `${(r.right - r.left) * pv.scale}px`;
      o.style.height = `${(r.bottom - r.top) * pv.scale}px`;
    } else {
      o.style.left = '0';
      o.style.right = '0';
      o.style.top = `${Math.max(0, Math.min(pv.heightPt - 14, y - 10)) * pv.scale}px`;
      o.style.height = `${14 * pv.scale}px`;
      void x;
    }
    pv.wrap.append(o);
    this.overlay = o;
  }

  hasSyncTex(): boolean {
    return this.synctex !== null;
  }
}
