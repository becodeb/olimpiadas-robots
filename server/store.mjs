// One JSON file per class: DATA_DIR/clases/<CODE>.json. Lazy load, debounced atomic writes.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

const CODE_RE = /^[A-Z]{4}$/;
const DAY = 24 * 3600 * 1000;

export function makeRuntime() {
  return {
    clients: new Set(), // SSE connections
    online: new Map(), // player id -> open connections
    timers: [], // final timers
    dirty: false,
    writeTimer: null,
    lastWrite: 0,
    writing: Promise.resolve(),
    lastChallenge: new Map(),
    lastPorra: new Map(),
    torneoRecs: new Map(), // match id -> recording (small LRU)
    torneoEmitted: null,
    building: false,
  };
}

export class Store {
  constructor({ dir, debounceMs = 1000, maxAgeMs = 45 * DAY, onLoad = () => {} }) {
    this.dir = path.resolve(dir, 'clases');
    this.archiveDir = path.resolve(dir, 'archivo');
    this.debounceMs = debounceMs;
    this.maxAgeMs = maxAgeMs;
    this.onLoad = onLoad;
    this.loaded = new Map();
    this.codes = new Set();
  }

  /** Creates the folder, forgets classes untouched for too long and indexes the codes in use. */
  init() {
    fs.mkdirSync(this.dir, { recursive: true });
    const limit = Date.now() - this.maxAgeMs;
    for (const name of fs.readdirSync(this.dir)) {
      const file = path.join(this.dir, name);
      const m = /^([A-Z]{4})\.json$/.exec(name);
      try {
        if (!m) {
          if (name.endsWith('.tmp') && fs.statSync(file).mtimeMs < Date.now() - DAY) fs.unlinkSync(file);
          continue;
        }
        if (fs.statSync(file).mtimeMs < limit) fs.unlinkSync(file);
        else this.codes.add(m[1]);
      } catch (err) {
        console.error('store init:', name, err.message);
      }
    }
  }

  /** The most recently written class (the active one), or null when there is none. */
  newestCode() {
    let best = null, bestT = -1;
    for (const code of this.codes) {
      try {
        const t = fs.statSync(this.file(code)).mtimeMs;
        if (t > bestT) (best = code, bestT = t);
      } catch {
        /* file not written yet: a class created a moment ago */
        if (this.loaded.has(code) && Infinity > bestT) (best = code, bestT = Infinity);
      }
    }
    return best;
  }

  /** Writes the class one last time and moves its file to DATA_DIR/archivo/. */
  async archive(cls) {
    const rt = cls.rt;
    if (rt.writeTimer) {
      clearTimeout(rt.writeTimer);
      rt.writeTimer = null;
    }
    rt.dirty = true;
    await this.#write(cls);
    fs.mkdirSync(this.archiveDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    try {
      fs.renameSync(this.file(cls.code), path.join(this.archiveDir, `${cls.code}-${stamp}.json`));
    } catch (err) {
      console.error('store archive:', cls.code, err.message);
    }
    cls.archived = true;
    this.codes.delete(cls.code);
    this.loaded.delete(cls.code);
  }

  file(code) {
    return path.join(this.dir, code + '.json');
  }

  has(code) {
    return this.codes.has(code);
  }

  get(code) {
    if (!CODE_RE.test(code)) return null;
    const hit = this.loaded.get(code);
    if (hit) return hit;
    if (!this.codes.has(code)) return null;
    let cls;
    try {
      cls = JSON.parse(fs.readFileSync(this.file(code), 'utf8'));
    } catch (err) {
      console.error('store load:', code, err.message);
      return null;
    }
    cls.rt = makeRuntime();
    this.loaded.set(code, cls);
    this.onLoad(cls);
    return cls;
  }

  add(cls) {
    cls.rt = makeRuntime();
    this.codes.add(cls.code);
    this.loaded.set(cls.code, cls);
    this.markDirty(cls);
  }

  all() {
    return [...this.loaded.values()];
  }

  markDirty(cls) {
    if (cls.archived) return;
    const rt = cls.rt;
    rt.dirty = true;
    if (rt.writeTimer) return;
    const wait = Math.max(0, rt.lastWrite + this.debounceMs - Date.now());
    rt.writeTimer = setTimeout(() => {
      rt.writeTimer = null;
      this.#write(cls);
    }, wait);
    rt.writeTimer.unref();
  }

  #write(cls) {
    const rt = cls.rt;
    if (!rt.dirty) return rt.writing;
    rt.dirty = false;
    rt.lastWrite = Date.now();
    const data = JSON.stringify(cls, (k, v) => (k === 'rt' ? undefined : v));
    const file = this.file(cls.code);
    const tmp = `${file}.${process.pid}.tmp`;
    rt.writing = rt.writing
      .then(async () => {
        await fsp.writeFile(tmp, data);
        await fsp.rename(tmp, file);
      })
      .catch((err) => {
        console.error('store write:', cls.code, err.message);
        rt.dirty = true;
      });
    return rt.writing;
  }

  /** Writes every pending class right now (used on shutdown and in tests). */
  async flush() {
    const jobs = [];
    for (const cls of this.loaded.values()) {
      if (cls.rt.writeTimer) {
        clearTimeout(cls.rt.writeTimer);
        cls.rt.writeTimer = null;
      }
      jobs.push(this.#write(cls));
    }
    await Promise.all(jobs);
  }
}
