/** 작업도구·태블릿 바로가기 저장. */
import {
  loadAppState,
  saveAppState,
} from './idbStorage';
import {
  hasIndexedDb,
  readIdbAppData,
  safeReadLocalJson,
  safeWriteLocalJson,
  writeIdbAppData,
} from './crossPlatformStorage';
import {
  loadNativeTabletShortcuts,
  saveNativeTabletShortcuts,
  type NativeTabletAppLauncherPlugin,
} from './tabletAppLauncher';

export interface ConvenienceShortcut {
  name: string;
  target: string;
}

export const CONVENIENCE_PC_KEY = 'omnis_convenience_pc';

export const CONVENIENCE_TABLET_KEY = 'omnis_convenience_tablet';

export const CONVENIENCE_TABLET_V2_KEY = 'omnis_convenience_tablet_v2';

export const CONVENIENCE_TABLET_IDB_KEY = 'convenience_tablet_shortcuts_v2';

export interface ConvenienceShortcutSnapshot {
  version: 2;
  updatedAt: string;
  items: ConvenienceShortcut[];
}

export const DEFAULT_CONVENIENCE_PC: ConvenienceShortcut[] = ['main_os', 'subboard', 'archive', 'settings'].map(
  (target, i) => ({ name: `PC ${i + 1}`, target })
);

export const DEFAULT_CONVENIENCE_TABLET: ConvenienceShortcut[] = [
  { name: '태블릿 1', target: '' },
  { name: '폴더', target: '' },
];

function emitStorageEvent(name: string, detail?: unknown): void {
  if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
    window.dispatchEvent(new CustomEvent(name, { detail }));
  }
}

function extractShortcutArrayAndMeta(raw: unknown): {
  items: unknown;
  updatedAt: string;
} {
  if (Array.isArray(raw)) {
    return { items: raw, updatedAt: '' };
  }
  if (raw && typeof raw === 'object') {
    const rec = raw as Record<string, unknown>;
    if (Array.isArray(rec.items)) {
      return {
        items: rec.items,
        updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt : '',
      };
    }
    if (Array.isArray(rec.shortcuts)) {
      return {
        items: rec.shortcuts,
        updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt : '',
      };
    }
  }
  return { items: null, updatedAt: '' };
}

function isConfiguredShortcutSlot(slot: ConvenienceShortcut, def?: ConvenienceShortcut): boolean {
  const target = (slot.target || '').trim();
  if (target.length > 0) return true;
  if (def && (slot.name || '').trim() && slot.name.trim() !== def.name.trim()) {
    return true;
  }
  return false;
}

function hasAnyConfiguredShortcut(
  list: ConvenienceShortcut[],
  defaults: ConvenienceShortcut[]
): boolean {
  return list.some((item, i) => isConfiguredShortcutSlot(item, defaults[i]));
}

export function sanitizeConvenienceShortcuts(
  raw: unknown,
  defaults: ConvenienceShortcut[]
): ConvenienceShortcut[] {
  const { items } = extractShortcutArrayAndMeta(raw);
  if (!Array.isArray(items)) return defaults.map((d) => ({ ...d }));

  const targetLen = Math.max(defaults.length, items.length);
  const result: ConvenienceShortcut[] = [];
  for (let i = 0; i < targetLen; i++) {
    const def = defaults[i] || { name: `태블릿 ${i + 1}`, target: '' };
    const candidate = items[i];
    if (
      candidate &&
      typeof candidate === 'object' &&
      typeof (candidate as any).name === 'string' &&
      typeof (candidate as any).target === 'string'
    ) {
      const cleanedName = (candidate as any).name.trim() || def.name;
      const cleanedTarget = (candidate as any).target.trim();
      result.push({
        name: cleanedName,
        target: cleanedTarget,
      });
    } else if (i < defaults.length) {
      result.push({ ...def });
    }
  }
  return result.length >= defaults.length ? result : defaults.map((d) => ({ ...d }));
}

function mergeShortcutSnapshots(
  candidates: Array<{ raw: unknown; sourcePriority: number }>,
  defaults: ConvenienceShortcut[]
): { items: ConvenienceShortcut[]; updatedAt: string; hadConfiguredSource: boolean } {
  const parsed = candidates
    .map((entry) => {
      const { items, updatedAt } = extractShortcutArrayAndMeta(entry.raw);
      if (!Array.isArray(items) || items.length === 0) return null;
      const sanitized = sanitizeConvenienceShortcuts(items, defaults);
      return {
        items: sanitized,
        updatedAt,
        configured: hasAnyConfiguredShortcut(sanitized, defaults),
        sourcePriority: entry.sourcePriority,
      };
    })
    .filter((v): v is NonNullable<typeof v> => Boolean(v));

  if (parsed.length === 0) {
    return {
      items: defaults.map((d) => ({ ...d })),
      updatedAt: '',
      hadConfiguredSource: false,
    };
  }

  // Never let an empty/default snapshot overwrite a user-configured snapshot after an OS/APK update.
  const configuredOnes = parsed.filter((p) => p.configured);
  const pool = configuredOnes.length > 0 ? configuredOnes : parsed;

  pool.sort((a, b) => {
    if (a.updatedAt !== b.updatedAt) {
      return b.updatedAt.localeCompare(a.updatedAt);
    }
    return b.sourcePriority - a.sourcePriority;
  });

  const primary = pool[0];
  const mergedLen = Math.max(defaults.length, ...pool.map((p) => p.items.length));
  const merged: ConvenienceShortcut[] = [];
  for (let i = 0; i < mergedLen; i++) {
    const def = defaults[i] || { name: `태블릿 ${i + 1}`, target: '' };
    const primarySlot = primary.items[i];
    if (primarySlot && isConfiguredShortcutSlot(primarySlot, def)) {
      merged.push({ ...primarySlot });
      continue;
    }
    const fallbackConfigured = pool.find(
      (p) => p.items[i] && isConfiguredShortcutSlot(p.items[i], def)
    );
    if (fallbackConfigured) {
      merged.push({ ...fallbackConfigured.items[i] });
    } else if (primarySlot) {
      merged.push({ ...primarySlot });
    } else {
      merged.push({ ...def });
    }
  }

  return {
    items: merged,
    updatedAt: primary.updatedAt || new Date().toISOString(),
    hadConfiguredSource: configuredOnes.length > 0,
  };
}

export function readConvenienceShortcutsSync(
  group: 'pc' | 'tablet',
  defaults = group === 'pc' ? DEFAULT_CONVENIENCE_PC : DEFAULT_CONVENIENCE_TABLET
): ConvenienceShortcut[] {
  if (group === 'pc') {
    return sanitizeConvenienceShortcuts(safeReadLocalJson<unknown>(CONVENIENCE_PC_KEY), defaults);
  }
  const v2Raw = safeReadLocalJson<unknown>(CONVENIENCE_TABLET_V2_KEY);
  const legacyRaw = safeReadLocalJson<unknown>(CONVENIENCE_TABLET_KEY);
  return mergeShortcutSnapshots(
    [
      { raw: v2Raw, sourcePriority: 2 },
      { raw: legacyRaw, sourcePriority: 1 },
    ],
    defaults
  ).items;
}

export async function saveConvenienceShortcuts(
  group: 'pc' | 'tablet',
  list: ConvenienceShortcut[],
  options?: { nativePlugin?: NativeTabletAppLauncherPlugin | null }
): Promise<ConvenienceShortcut[]> {
  const defaults = group === 'pc' ? DEFAULT_CONVENIENCE_PC : DEFAULT_CONVENIENCE_TABLET;
  const sanitized = sanitizeConvenienceShortcuts(list, defaults);
  const nowIso = new Date().toISOString();

  if (group === 'pc') {
    safeWriteLocalJson(CONVENIENCE_PC_KEY, sanitized);
    emitStorageEvent('omnis-convenience-updated', { group, list: sanitized });
    if (hasIndexedDb()) {
      await saveAppState({ conveniencePc: sanitized }).catch(() => {});
    }
    return sanitized;
  }

  const snapshot: ConvenienceShortcutSnapshot = {
    version: 2,
    updatedAt: nowIso,
    items: sanitized,
  };

  safeWriteLocalJson(CONVENIENCE_TABLET_KEY, sanitized);
  safeWriteLocalJson(CONVENIENCE_TABLET_V2_KEY, snapshot);
  emitStorageEvent('omnis-convenience-updated', { group, list: sanitized, updatedAt: nowIso });

  const tasks: Promise<unknown>[] = [];
  if (hasIndexedDb()) {
    tasks.push(
      writeIdbAppData(CONVENIENCE_TABLET_IDB_KEY, snapshot).catch(() => {}),
      saveAppState({ convenienceTablet: sanitized }).catch(() => {})
    );
  }
  tasks.push(
    saveNativeTabletShortcuts(JSON.stringify(snapshot), options?.nativePlugin).catch(() => false)
  );
  await Promise.all(tasks);
  return sanitized;
}

export async function hydrateConvenienceStorage(
  savedAppState?: {
    conveniencePc?: unknown;
    convenienceTablet?: unknown;
  } | null,
  options?: { nativePlugin?: NativeTabletAppLauncherPlugin | null }
): Promise<{ pc: ConvenienceShortcut[]; tablet: ConvenienceShortcut[] }> {
  const pcLocal = safeReadLocalJson<unknown>(CONVENIENCE_PC_KEY);
  const tabletLocalLegacy = safeReadLocalJson<unknown>(CONVENIENCE_TABLET_KEY);
  const tabletLocalV2 = safeReadLocalJson<unknown>(CONVENIENCE_TABLET_V2_KEY);

  let resolvedAppState = savedAppState;
  let tabletIdbV2: unknown = null;

  if (hasIndexedDb()) {
    const [dedicatedV2, loadedState] = await Promise.all([
      readIdbAppData<unknown>(CONVENIENCE_TABLET_IDB_KEY).catch(() => null),
      resolvedAppState === undefined ? loadAppState().catch(() => null) : Promise.resolve(resolvedAppState),
    ]);
    tabletIdbV2 = dedicatedV2;
    resolvedAppState = loadedState;
  }

  let nativeRaw: unknown = null;
  const nativeJson = await loadNativeTabletShortcuts(options?.nativePlugin).catch(() => null);
  if (nativeJson) {
    try {
      nativeRaw = JSON.parse(nativeJson);
    } catch {
      nativeRaw = null;
    }
  }

  const pcResolved = mergeShortcutSnapshots(
    [
      { raw: resolvedAppState?.conveniencePc, sourcePriority: 2 },
      { raw: pcLocal, sourcePriority: 1 },
    ],
    DEFAULT_CONVENIENCE_PC
  ).items;

  const tabletMerged = mergeShortcutSnapshots(
    [
      { raw: nativeRaw, sourcePriority: 5 },
      { raw: tabletIdbV2, sourcePriority: 4 },
      { raw: tabletLocalV2, sourcePriority: 3 },
      { raw: resolvedAppState?.convenienceTablet, sourcePriority: 2 },
      { raw: tabletLocalLegacy, sourcePriority: 1 },
    ],
    DEFAULT_CONVENIENCE_TABLET
  );
  const tabletResolved = tabletMerged.items;
  const snapshot: ConvenienceShortcutSnapshot = {
    version: 2,
    updatedAt: tabletMerged.updatedAt || new Date().toISOString(),
    items: tabletResolved,
  };

  safeWriteLocalJson(CONVENIENCE_PC_KEY, pcResolved);
  safeWriteLocalJson(CONVENIENCE_TABLET_KEY, tabletResolved);
  safeWriteLocalJson(CONVENIENCE_TABLET_V2_KEY, snapshot);

  const syncTasks: Promise<unknown>[] = [];
  if (hasIndexedDb()) {
    const patch: Record<string, unknown> = {};
    if (!resolvedAppState?.conveniencePc && pcLocal) patch.conveniencePc = pcResolved;
    if (tabletMerged.hadConfiguredSource) {
      patch.convenienceTablet = tabletResolved;
      syncTasks.push(writeIdbAppData(CONVENIENCE_TABLET_IDB_KEY, snapshot).catch(() => {}));
    }
    if (Object.keys(patch).length > 0) {
      syncTasks.push(saveAppState(patch).catch(() => {}));
    }
  }
  if (tabletMerged.hadConfiguredSource) {
    syncTasks.push(
      saveNativeTabletShortcuts(JSON.stringify(snapshot), options?.nativePlugin).catch(() => false)
    );
  }
  if (syncTasks.length > 0) {
    await Promise.all(syncTasks);
  }

  emitStorageEvent('omnis-convenience-updated', { hydrated: true, tablet: tabletResolved });
  return { pc: pcResolved, tablet: tabletResolved };
}
