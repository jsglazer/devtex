/**
 * Scroll `target` to the vertical centre of `container` by changing only the
 * container's own scroll offset. (Element.scrollIntoView also scrolls every
 * scrollable ancestor, including overflow:hidden ones, which can shift the
 * whole window layout.) Does nothing while the container is hidden.
 */
export function scrollWithin(
  container: HTMLElement,
  target: HTMLElement,
  onlyIfHidden: boolean,
): void {
  const c = container.getBoundingClientRect();
  if (c.height === 0) return;
  const r = target.getBoundingClientRect();
  if (onlyIfHidden && r.top >= c.top && r.bottom <= c.bottom) return;
  const top = container.scrollTop + (r.top - c.top) - (c.height - Math.min(r.height, c.height)) / 2;
  container.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
}

export interface ScrollLockOptions {
  now(): number;
  /** Run `fn` before the next paint (requestAnimationFrame). */
  frame(fn: () => void): void;
  /** After one side scrolls the other, ignore that side's echo scroll for this long (ms). */
  echoMs: number;
  /** Centre the Preview/PDF on the editor's centre line. */
  editorToRight(): void;
  /** Centre the editor on the Preview/PDF's centre position. */
  rightToEditor(): void;
}

/**
 * Scroll Lock between the editor and the Preview/PDF: one follow per frame
 * in each direction, echo suppression so a follow scroll doesn't bounce
 * back, and a re-align whenever the right pane's content changes (its first
 * render after opening or switching project, typeset math changing heights).
 * DOM-free; the App wires the scroll events and the two follow functions.
 */
export class ScrollLockLink {
  private editorFrame = false;
  private rightFrame = false;
  private ignoreEditorUntil = 0;
  private ignoreRightUntil = 0;

  constructor(
    private readonly opts: ScrollLockOptions,
    private on_ = false,
  ) {}

  get on(): boolean {
    return this.on_;
  }

  /** Turn Scroll Lock on or off; turning it on aligns the right pane at once. */
  set(on: boolean): void {
    this.on_ = on;
    if (on) this.followEditor();
  }

  /** The editor scrolled (scroll event). */
  editorScrolled(): void {
    if (!this.on_ || this.editorFrame) return;
    if (this.opts.now() < this.ignoreEditorUntil) return; // our own follow scroll
    this.editorFrame = true;
    this.opts.frame(() => {
      this.editorFrame = false;
      this.followEditor();
    });
  }

  /** The Preview/PDF scrolled (scroll event). */
  rightScrolled(): void {
    if (!this.on_ || this.rightFrame) return;
    if (this.opts.now() < this.ignoreRightUntil) return; // our own follow scroll
    this.rightFrame = true;
    this.opts.frame(() => {
      this.rightFrame = false;
      if (!this.on_) return;
      this.ignoreEditorUntil = this.opts.now() + this.opts.echoMs;
      this.opts.rightToEditor();
    });
  }

  /**
   * The right pane's content or layout changed (a preview render, typeset
   * math, a PDF load, switching views): re-align it on the editor.
   */
  rightChanged(): void {
    this.followEditor();
  }

  /** Align the right pane on the editor now (when on). */
  followEditor(): void {
    if (!this.on_) return;
    this.ignoreRightUntil = this.opts.now() + this.opts.echoMs;
    this.opts.editorToRight();
  }
}
