/**
 * The open project folders, keyed by canonical root. DOM-free so the
 * multi-project routing (which folder a tab, edit, save, compile or push
 * belongs to) is unit-tested without the App.
 *
 * Opens are de-duplicated while in flight: two overlapping opens of a folder
 * that is not open yet (Open Recent File… while a Finder/Dock open is still
 * loading it) share one load instead of loading it twice and replacing the
 * first session with the second.
 */
import type { ProjectInfo } from '../shell/types.js';
import { relativeTo } from './finder-open.js';

/** The part of an open project the registry needs. */
export interface RegisteredProject {
  info: ProjectInfo;
  session: { buffers: ReadonlyMap<string, unknown>; load(): Promise<void> };
}

export interface RegistryHost<P extends RegisteredProject> {
  /** Register the folder with the shell (scope + watcher); resolves its canonical root. */
  open(path: string): Promise<ProjectInfo>;
  /** Drop the folder's scope and watcher. */
  close(root: string): Promise<void>;
  /** Build the project (session, fs) for a newly registered folder. */
  make(info: ProjectInfo): P;
}

export class ProjectRegistry<P extends RegisteredProject> {
  private readonly open_ = new Map<string, P>();
  /** In-flight opens, keyed by the requested path and by the canonical root once known. */
  private readonly pending = new Map<string, Promise<P>>();

  constructor(private readonly host: RegistryHost<P>) {}

  get size(): number {
    return this.open_.size;
  }

  get(root: string): P | undefined {
    return this.open_.get(root);
  }

  roots(): string[] {
    return [...this.open_.keys()];
  }

  values(): P[] {
    return [...this.open_.values()];
  }

  first(): P | null {
    return this.open_.values().next().value ?? null;
  }

  /**
   * Open the folder at `path`, or return it when it is already open or opening.
   * Rejects when the shell refuses it or its files cannot be loaded.
   */
  open(path: string): Promise<P> {
    const ready = this.open_.get(path);
    if (ready !== undefined) return Promise.resolve(ready);
    const inFlight = this.pending.get(path);
    if (inFlight !== undefined) return inFlight;
    const p = this.load(path);
    this.track(path, p);
    return p;
  }

  private track(key: string, p: Promise<P>): void {
    this.pending.set(key, p);
    p.then(
      () => this.untrack(key, p),
      () => this.untrack(key, p),
    );
  }

  private untrack(key: string, p: Promise<P>): void {
    if (this.pending.get(key) === p) this.pending.delete(key);
  }

  private async load(path: string): Promise<P> {
    const info = await this.host.open(path);
    const ready = this.open_.get(info.root);
    if (ready !== undefined) return ready;
    // the same folder reached through another path (symlink, trailing slash)
    const racing = info.root === path ? undefined : this.pending.get(info.root);
    if (racing !== undefined) return racing;
    const fresh = this.host.make(info);
    const loading = (async () => {
      try {
        await fresh.session.load();
      } catch (e) {
        await this.host.close(info.root).catch(() => undefined);
        throw e;
      }
      this.open_.set(info.root, fresh);
      return fresh;
    })();
    if (info.root !== path) this.track(info.root, loading);
    return loading;
  }

  /** The open project holding tab `key` (the deepest one when projects nest), with its relative path. */
  locate(key: string): { project: P; rel: string } | null {
    let best: { project: P; rel: string } | null = null;
    for (const p of this.open_.values()) {
      const rel = relativeTo(p.info.root, key);
      if (rel === null || !p.session.buffers.has(rel)) continue;
      if (best === null || p.info.root.length > best.project.info.root.length)
        best = { project: p, rel };
    }
    return best;
  }

  /**
   * Forget `p` when none of `tabs` is one of its files, unless it is the only
   * project open (Go to File… keeps working on it). True when it was closed.
   */
  async closeIfUnused(p: P, tabs: readonly string[]): Promise<boolean> {
    if (this.open_.size <= 1 || this.open_.get(p.info.root) !== p) return false;
    if (tabs.some((k) => this.locate(k)?.project === p)) return false;
    this.open_.delete(p.info.root);
    await this.host.close(p.info.root).catch(() => undefined);
    return true;
  }
}
