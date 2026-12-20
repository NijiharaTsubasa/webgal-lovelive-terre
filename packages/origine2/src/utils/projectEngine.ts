import { cameraPayload, lightingPayload } from '@webgal/editor-preview-protocol';
import { useEffect, useSyncExternalStore } from 'react';
import useEditorStore from '@/store/useEditorStore';
import { cameraCommandType, handheldCommandType, lightingCommandType, windCommandType } from '@/webgalscript/commands';

let project = '';
type ProjectEngine = 'lovelive' | 'beifeng' | 'other';
let engine: ProjectEngine | undefined | null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
export const hasExtendedStageFeatures = () => project === useEditorStore.getState().subPage && (engine === 'lovelive' || engine === 'beifeng');
const canQuickEdit = () => project === useEditorStore.getState().subPage && (engine === 'other' || engine === 'lovelive');

export function useQuickFigureEditing() {
  return useSyncExternalStore(subscribe, canQuickEdit);
}

export const isBeifeng = () => project === useEditorStore.getState().subPage && engine === 'beifeng';

export function useBeifengEngine() {
  return useSyncExternalStore(subscribe, isBeifeng);
}

export function isFigureUpdateOnly(args: { key: string }[]) {
  return args.some(({ key }) =>
    ['walk', 'hairColor', 'irisColor', 'skinColor', 'clothColor', 'eyeLight', 'eyeBeam', 'bfxPose'].includes(key));
}

// WebVideo+ uses the same active-project decision as Terre's native menus.
const stageCommandTypes = [cameraCommandType, handheldCommandType, windCommandType, lightingCommandType];
function figureUpdateOnly(source: string, args: { key: string; value: unknown }[]) {
  if (!isBeifeng() || /^[^:]*:\s*none(?=\s*(?:-|;|$))/.test(source)) return false;
  const clear = args.find(arg => arg.key === 'clear')?.value;
  return !(typeof clear === 'number' ? clear !== 0 : String(clear).trim().toLowerCase() === 'true')
    && isFigureUpdateOnly(args);
}

function rewriteFigureReferences(
  row: { command: string; content: string; startLine: number },
  resolve: (id: string) => string[], warn: (message: string) => void,
) {
  if (!hasExtendedStageFeatures() || !['setCamera', 'setLighting'].includes(row.command)) return null;
  let config;
  try { config = JSON.parse(row.content); } catch { return null; }
  if (!config || typeof config !== 'object' || Array.isArray(config)) return null;
  let changed = false;
  const targetsFor = (id: string) => ['all', 'bg-main', 'stage-main'].includes(id) ? [] : resolve(id);
  const mapId = (id: string) => {
    const targets = targetsFor(id);
    return targets.length ? targets : [id];
  };
  const targetList = (targets?: { figures?: string[] }) => {
    if (!Array.isArray(targets?.figures)) return;
    const next = targets.figures.flatMap(mapId);
    if (JSON.stringify(targets.figures) !== JSON.stringify(next)) {
      targets.figures = next;
      changed = true;
    }
  };
  targetList(config.targets);
  if (row.command === 'setLighting') {
    const lamps = (lights: unknown) => {
      if (Array.isArray(lights)) for (const light of lights) targetList(light?.targets);
    };
    lamps(config.lights);
    if (Array.isArray(config.animation?.frames)) for (const frame of config.animation.frames) lamps(frame?.lights);
  } else if (Array.isArray(config.points)) for (const point of config.points) {
    if (!point || typeof point !== 'object') continue;
    if (point.focus === 'figure' && typeof point.target === 'string') {
      const targets = targetsFor(point.target);
      if (targets.length === 1 && targets[0] !== point.target) {
        point.target = targets[0];
        changed = true;
      } else if (targets.length > 1) warn('运镜取景位置对应多个角色，未自动选择取景人物。');
    }
    if (point.objects && typeof point.objects === 'object' && !Array.isArray(point.objects)) {
      const entries = new Map<string, unknown>();
      let moved = false;
      for (const [id, value] of Object.entries(point.objects)) for (const target of mapId(id)) {
        if (entries.has(target)) throw Error('第 ' + row.startLine + ' 行的独立运镜对象转换后 ID 重复，未修改剧本。');
        entries.set(target, value);
        if (target !== id) moved = true;
      }
      if (moved) {
        point.objects = Object.fromEntries(entries);
        changed = true;
      }
    }
  }
  return changed ? JSON.stringify(config).replace(/;/g, '\\u003b') : null;
}

Object.assign(window, { WebGALProjectEngine: {
  subscribe, getSnapshot: hasExtendedStageFeatures, stageCommandTypes,
  figureUpdateOnly, rewriteFigureReferences,
  get batchNextTypes() { return hasExtendedStageFeatures() ? [['setLighting', '灯光'], ['setCamera', '便捷运镜']] : []; },
  commandPayload: (source: string) => hasExtendedStageFeatures() ? cameraPayload(source) ?? lightingPayload(source) : undefined,
} });

function setEngine(game: string, next?: ProjectEngine | null) {
  if (project === game && engine === next) return;
  project = game;
  engine = next;
  listeners.forEach(listener => listener());
}

const currentEngine = () => project === useEditorStore.getState().subPage ? engine : undefined;
export function useProjectEngine() {
  return useSyncExternalStore(subscribe, currentEngine);
}

export let retryProjectEngine: (() => void) | undefined;

export function useLoadProjectEngine() {
  const game = useEditorStore.use.subPage();
  useEffect(() => {
    setEngine(game);
    if (!game) return;
    const controller = new AbortController();
    const load = () => {
      setEngine(game);
      fetch(`/api/manageGame/projectEngine/${encodeURIComponent(game)}`, {
        cache: 'no-store',
        signal: controller.signal,
      }).then(response => response.ok ? response.json() : null).then(result => {
        if (controller.signal.aborted) return;
        setEngine(game, ['lovelive', 'beifeng', 'other'].includes(result?.engine) ? result.engine : null);
      }).catch(() => {
        if (!controller.signal.aborted) setEngine(game, null);
      });
    };
    retryProjectEngine = load;
    load();
    return () => {
      controller.abort();
      retryProjectEngine = undefined;
      setEngine('');
    };
  }, [game]);
}

export function useExtendedStageFeatures() {
  return useSyncExternalStore(subscribe, hasExtendedStageFeatures);
}

export function isAvailableStageCommand(type: number, extended: boolean) {
  return extended || !stageCommandTypes.includes(type);
}
