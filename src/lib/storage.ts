import { compressToUTF16, decompressFromUTF16 } from 'lz-string';
import type {
  AppData,
  AppMeta,
  Category,
  CompactCategory,
  CompactData,
  CompactSubTask,
  CompactTask,
  Priority,
  SubTask,
  Task,
} from './types';
import { syncParent } from './sync';
import { dayNumToDate, todayDayNum } from './dates';

const KEY_V1_DATA = 'plan:v1:data';
const KEY_V1_META = 'plan:v1:meta';
const KEY_V1_BACKUP = 'plan:v1:backup';
const KEY_META = 'plan:v1:meta';
const KEY_CORE = 'plan:v2:core';
const KEY_INDEX = 'plan:v2:idx';
const CURRENT_VERSION = 2;

export const DEFAULT_CATEGORIES: Category[] = [
  { id: 1, name: 'Work', color: 'var(--cat-blue)' },
  { id: 2, name: 'Editing', color: 'var(--cat-green)' },
  { id: 3, name: 'Reading', color: 'var(--cat-amber)' },
  { id: 4, name: 'Learning', color: 'var(--cat-violet)' },
  { id: 5, name: 'Personal', color: 'var(--cat-orange)' },
  { id: 6, name: 'Health', color: 'var(--cat-rose)' },
];

export const CATEGORY_COLORS = [
  'var(--cat-blue)',
  'var(--cat-green)',
  'var(--cat-amber)',
  'var(--cat-rose)',
  'var(--cat-violet)',
  'var(--cat-teal)',
  'var(--cat-orange)',
  'var(--cat-slate)',
];

const monthCache = new Map<string, Task[]>();
let cachedCategories: Category[] = [];
let cachedCore: Task[] = [];

export function compactTask(task: Task): CompactTask {
  const ct: CompactTask = {
    i: task.id,
    t: task.title,
    c: task.categoryId,
    s: task.skipped ? 2 : task.done ? 1 : 0,
    a: task.startDay,
    b: task.endDay,
  };
  if (task.notes) ct.n = task.notes;
  if (task.priority !== 1) ct.p = task.priority;
  if (task.subtasks.length > 0) {
    ct.k = task.subtasks.map(compactSubTask);
  }
  return ct;
}

function compactSubTask(st: SubTask): CompactSubTask {
  return [st.title, st.done ? 1 : 0, st.day, st.skipped ? 1 : 0];
}

function compactCategory(cat: Category): CompactCategory {
  return { i: cat.id, n: cat.name, c: cat.color };
}

export function expandTask(ct: CompactTask): Task {
  return {
    id: ct.i,
    title: ct.t,
    notes: ct.n ?? '',
    categoryId: ct.c,
    done: ct.s === 1,
    skipped: ct.s === 2,
    startDay: ct.a,
    endDay: ct.b,
    priority: (ct.p ?? 1) as Priority,
    subtasks: (ct.k ?? []).map(expandSubTask),
  };
}

function expandSubTask(cst: CompactSubTask): SubTask {
  return {
    title: cst[0],
    done: cst[1] === 1,
    day: cst[2],
    ...(cst[3] === 1 ? { skipped: true } : {}),
  };
}

function expandCategory(cc: CompactCategory): Category {
  return { id: cc.i, name: cc.n, color: cc.c };
}

export function packData(data: AppData): CompactData {
  return {
    t: data.tasks.map(compactTask),
    c: data.categories.map(compactCategory),
  };
}

export function unpackData(cd: CompactData): AppData {
  return {
    tasks: cd.t.map(expandTask),
    categories: cd.c.map(expandCategory),
  };
}

export function serializeData(data: AppData): string {
  return compressToUTF16(JSON.stringify(packData(data)));
}

export function deserializeData(compressed: string): AppData {
  const json = decompressFromUTF16(compressed);
  if (!json) throw new Error('Decompression returned null');
  return unpackData(JSON.parse(json) as CompactData);
}

export function measureStorage(data: AppData): { compressed: number; uncompressed: number } {
  const compact = packData(data);
  const json = JSON.stringify(compact);
  const compressed = compressToUTF16(json);
  return {
    compressed: compressed.length * 2,
    uncompressed: new Blob([JSON.stringify(data)]).size,
  };
}

export function monthForDay(day: number): string {
  const d = dayNumToDate(day);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function monthBucket(task: Task): string {
  return monthForDay(task.startDay);
}

export function buildSpanIndex(tasks: Task[]): Record<string, string> {
  const index: Record<string, string> = {};
  for (const task of tasks) {
    if (task.done || task.skipped) {
      const bucket = monthBucket(task);
      const end = monthForDay(task.endDay);
      if (!index[bucket] || end > index[bucket]) index[bucket] = end;
    }
  }
  return index;
}

export function partitionData(data: AppData): {
  core: Task[];
  buckets: Record<string, Task[]>;
  index: Record<string, string>;
} {
  const core: Task[] = [];
  const buckets: Record<string, Task[]> = {};
  for (const task of data.tasks) {
    if (!task.done && !task.skipped) {
      core.push(task);
    } else {
      const bucket = monthBucket(task);
      (buckets[bucket] ??= []).push(task);
    }
  }
  return { core, buckets, index: buildSpanIndex(data.tasks) };
}

export function serializeStoreTasks(tasks: Task[], categories: Category[] = cachedCategories): string {
  return serializeData({ tasks, categories });
}

function quotaError(err: unknown): Error {
  if (err instanceof DOMException && err.name === 'QuotaExceededError') {
    return new Error('Storage is full. Please export your data and clear some tasks.');
  }
  return err instanceof Error ? err : new Error('Failed to save data.');
}

function writeCompressed(key: string, data: AppData): void {
  try {
    localStorage.setItem(key, serializeData(data));
  } catch (err) {
    throw quotaError(err);
  }
}

function readBucket(key: string): Task[] {
  const month = key.slice('plan:v2:m:'.length);
  if (monthCache.has(month)) return monthCache.get(month)!;
  const raw = localStorage.getItem(key);
  if (!raw) {
    monthCache.set(month, []);
    return [];
  }
  try {
    const data = deserializeData(raw);
    monthCache.set(month, data.tasks);
    return data.tasks;
  } catch {
    try {
      localStorage.setItem(`plan:v2:backup:${key}`, raw);
    } catch {
      /* ignore backup failure */
    }
    monthCache.set(month, []);
    return [];
  }
}

export function ensureLoaded(rangeStart: number, rangeEnd: number): Task[] {
  let index: Record<string, string> = {};
  try {
    index = JSON.parse(localStorage.getItem(KEY_INDEX) ?? '{}') as Record<string, string>;
  } catch {
    index = {};
  }
  const startMonth = monthForDay(rangeStart);
  const endMonth = monthForDay(rangeEnd);
  for (const [bucket, latestEnd] of Object.entries(index)) {
    if (bucket <= endMonth && latestEnd >= startMonth) readBucket(`plan:v2:m:${bucket}`);
  }
  return [...cachedCore, ...Array.from(monthCache.values()).flat()];
}

export function loadHotData(): AppData {
  monthCache.clear();
  let meta = loadMeta();

  if (!localStorage.getItem(KEY_CORE)) {
    const migrated = migrateV1();
    if (migrated) meta = loadMeta();
  }

  let core: Task[] = [];
  let categories = DEFAULT_CATEGORIES;
  const coreRaw = localStorage.getItem(KEY_CORE);
  if (coreRaw) {
    try {
      const coreData = deserializeData(coreRaw);
      core = coreData.tasks;
      cachedCategories = coreData.categories;
      categories = coreData.categories;
    } catch {
      try {
        localStorage.setItem(`plan:v2:backup:${KEY_CORE}`, coreRaw);
      } catch {}
    }
  }
  if (!coreRaw && cachedCore.length) {
    core = cachedCore;
    categories = cachedCategories.length ? cachedCategories : DEFAULT_CATEGORIES;
  }
  cachedCore = core;

  const current = dayNumToDate(todayDayNum());
  for (let i = 0; i < 4; i++) {
    const d = new Date(current.getFullYear(), current.getMonth() - i, 1);
    const key = `plan:v2:m:${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    readBucket(key);
  }

  const tasks = [...core, ...Array.from(monthCache.values()).flat()];
  return { tasks, categories };
}

export function loadData(): AppData | null {
  try {
    return loadHotData();
  } catch {
    return null;
  }
}

export function saveData(data: AppData): void {
  const { core, buckets, index } = partitionData(data);
  cachedCore = core;
  cachedCategories = data.categories;

  const coreRaw = serializeStoreTasks(core, data.categories);
  const oldCoreRaw = localStorage.getItem(KEY_CORE);
  if (coreRaw !== oldCoreRaw) localStorage.setItem(KEY_CORE, coreRaw);

  const existing = Array.from({ length: localStorage.length }, (_, i) =>
    localStorage.key(i)
  ).filter((key): key is string => !!key && key.startsWith('plan:v2:m:'));

  for (const key of existing) {
    const month = key.slice('plan:v2:m:'.length);
    const desired = buckets[month] ?? [];
    const raw = serializeStoreTasks(desired, data.categories);
    const oldRaw = localStorage.getItem(key);
    if (desired.length === 0) {
      if (oldRaw !== null) localStorage.removeItem(key);
    } else if (raw !== oldRaw) {
      localStorage.setItem(key, raw);
    }
  }

  for (const [month, tasks] of Object.entries(buckets)) {
    const key = `plan:v2:m:${month}`;
    if (existing.includes(key)) continue;
    localStorage.setItem(key, serializeStoreTasks(tasks, data.categories));
  }

  const indexRaw = JSON.stringify(index);
  if (localStorage.getItem(KEY_INDEX) !== indexRaw) localStorage.setItem(KEY_INDEX, indexRaw);
  monthCache.clear();
  for (const [month, tasks] of Object.entries(buckets)) monthCache.set(month, tasks);
}

export function saveMeta(meta: AppMeta): void {
  try {
    localStorage.setItem(KEY_META, JSON.stringify({ ...meta, version: CURRENT_VERSION }));
  } catch {
    /* best-effort */
  }
}

export function loadMeta(): AppMeta | null {
  try {
    const raw = localStorage.getItem(KEY_META);
    if (!raw) return null;
    return JSON.parse(raw) as AppMeta;
  } catch {
    return null;
  }
}

export function clearAllData(): void {
  const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).filter(
    (key): key is string => !!key && key.startsWith('plan:')
  );
  for (const key of keys) localStorage.removeItem(key);
  monthCache.clear();
  cachedCore = [];
  cachedCategories = [];
}

export function getStorageInfo(): {
  stores: Array<{ store: string; compressed: number; uncompressed: number }>;
  loadedBuckets: number;
  totalBuckets: number;
} {
  const stores: Array<{ store: string; compressed: number; uncompressed: number }> = [];
  let loadedBuckets = monthCache.size;
  let totalBuckets = 0;
  try {
    totalBuckets = Object.keys(JSON.parse(localStorage.getItem(KEY_INDEX) ?? '{}')).length;
  } catch {}
  for (const key of ['plan:v2:core', 'plan:v2:idx']) {
    const raw = localStorage.getItem(key);
    if (raw) {
      stores.push({
        store: key,
        compressed: raw.length * 2,
        uncompressed: raw.length * 2,
      });
    }
  }
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key?.startsWith('plan:v2:m:')) {
      const raw = localStorage.getItem(key) ?? '';
      stores.push({ store: key, compressed: raw.length * 2, uncompressed: raw.length * 2 });
    }
  }
  return { stores, loadedBuckets, totalBuckets };
}

export function loadAllBuckets(): AppData {
  const indexRaw = localStorage.getItem(KEY_INDEX);
  let index: Record<string, string> = {};
  try {
    index = JSON.parse(indexRaw ?? '{}');
  } catch {}
  const tasks = [...cachedCore];
  for (const bucket of Object.keys(index)) {
    const bucketTasks = readBucket(`plan:v2:m:${bucket}`);
    tasks.push(...bucketTasks);
  }
  return { tasks, categories: cachedCategories };
}

export function exportData(data: AppData, meta: AppMeta): void {
  const all = loadAllBuckets();
  const payload = JSON.stringify(
    { version: CURRENT_VERSION, meta: { ...meta, version: CURRENT_VERSION }, data: all },
    null,
    2
  );
  const blob = new Blob([payload], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `task-planner-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export function parseImportFile(text: string): { data: AppData; meta: AppMeta } {
  const parsed = JSON.parse(text);
  if (!parsed.data || !parsed.meta) throw new Error('Invalid backup file format.');
  const data = parsed.data as AppData;
  const meta = parsed.meta as AppMeta;
  for (const task of data.tasks) {
    if (task.done === undefined) task.done = false;
  }
  return { data, meta: { ...meta, version: CURRENT_VERSION } };
}

export function migrate(_fromVersion: number, data: unknown): AppData {
  return data as AppData;
}

function migrateV1(): boolean {
  const raw = localStorage.getItem(KEY_V1_DATA);
  if (!raw) return false;

  try {
    const old = deserializeData(raw);
    old.tasks = old.tasks.map(syncParent);

    const partition = partitionData(old);
    writeCompressed(KEY_CORE, { tasks: partition.core, categories: old.categories });
    for (const [month, tasks] of Object.entries(partition.buckets)) {
      writeCompressed(`plan:v2:m:${month}`, { tasks, categories: old.categories });
    }
    localStorage.setItem(KEY_INDEX, JSON.stringify(partition.index));

    const reCore = deserializeData(localStorage.getItem(KEY_CORE)!);
    const reBuckets: Task[] = [];
    for (const month of Object.keys(partition.buckets)) {
      reBuckets.push(
        ...deserializeData(localStorage.getItem(`plan:v2:m:${month}`)!).tasks
      );
    }
    const reTasks = [...reCore.tasks, ...reBuckets];
    const counts = (data: AppData) => [
      data.tasks.length,
      data.tasks.reduce((n, task) => n + task.subtasks.length, 0),
      data.categories.length,
    ];
    const before = counts(old);
    const after = counts({ tasks: reTasks, categories: reCore.categories });
    if (before.join(',') !== after.join(',')) throw new Error('Migration verification failed');

    localStorage.setItem('plan:v1:premigration-backup', raw);
    localStorage.removeItem(KEY_V1_DATA);
    return true;
  } catch (err) {
    cachedCategories = DEFAULT_CATEGORIES;
    try {
      const legacy = deserializeData(raw);
      legacy.tasks = legacy.tasks.map(syncParent);
      cachedCore = legacy.tasks.filter((task) => !task.done && !task.skipped);
      cachedCategories = legacy.categories;
      localStorage.setItem(
        'plan:migration-error',
        err instanceof Error ? err.message : 'Migration failed'
      );
    } catch {}
    return false;
  }
}

export function getMigrationError(): string | null {
  return localStorage.getItem('plan:migration-error');
}

export function generateId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}
