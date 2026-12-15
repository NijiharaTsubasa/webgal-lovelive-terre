import type { ISentence } from 'webgal-parser/src/interface/sceneInterface';

type CameraAdjustment = { offsetX: number; offsetY: number; scaleX: number; scaleY: number; rotation?: number };
type CameraVector = { x: number; y: number };
type CameraGeometry = { position: CameraVector; scale: CameraVector; rotation?: number };
type CameraPose = { zoom: number; zoomX: number; zoomY: number; offsetX: number; offsetY: number; x: number; y: number; rotation?: number };
type CameraDepth = { id: string; bg: number; others: number; all?: true; blurIds?: string[]; focusIds?: string[] };
export type CameraPoint = CameraPose & {
  duration: number;
  focus: 'point' | 'figure';
  target: string;
  height: number;
  depth?: CameraDepth;
  objects?: Record<string, CameraAdjustment>;
};
export type CameraConfig = {
  version: 1;
  scope: 'objects' | 'stage';
  action: 'move' | 'restore' | 'capture';
  restoreAll: boolean;
  ease: 'linear' | 'easeIn' | 'easeOut' | 'easeInOut';
  independent?: true;
  targets: { background: boolean; figures: 'all' | string[] };
  points: CameraPoint[];
};
export type CameraField = 'zoom' | 'zoomX' | 'zoomY' | 'offsetX' | 'offsetY' | 'rotation';
export type CameraBounds = { x: number; y: number; width: number; height: number };
export type CameraPreviewObject = {
  id: string;
  kind: 'background' | 'figure';
  name: string;
  bounds: CameraBounds;
  transform: CameraGeometry;
};
export type CameraCapture = {
  size: { width: number; height: number };
  objects: CameraPreviewObject[];
};
export type CameraPlan = {
  duration: number;
  poses: CameraPose[];
  tracks: { target: string; anchor: CameraVector; base: CameraGeometry; start: CameraGeometry; last: CameraGeometry;
    frames: (CameraGeometry & { duration: number })[] }[];
};
export interface CameraPreviewRuntime {
  version: string;
  status(): { ready: boolean; preview: boolean; size: CameraCapture['size']; actors: CameraActor[]; scope?: CameraConfig['scope'] };
  objects(): CameraCapture;
  plan(config: CameraConfig): CameraPlan;
  preview(config: CameraConfig, elapsedMs: number): { duration: number; targets: string[]; poses: CameraPose[] };
  clearPreview(): void;
  figureParameters(config: CameraConfig, index: number, id: string): CameraFigureParameters;
}
export type CameraActor = { id: string; name: string; ready: boolean };
export type CameraFigureParameters = {
  id: string;
  position: 'left' | 'center' | 'right' | 'left13' | 'right13' | 'left14' | 'right14';
  x: Record<'left' | 'center' | 'right', number>;
  transform: CameraGeometry;
};
export type CameraSession = { runtime: CameraPreviewRuntime; capture: CameraCapture };
type CameraContext = CameraCapture & { plan: CameraPlan };
export type CameraFlags = { keep: boolean; next: boolean; continue: boolean };
export type CameraPreset = 'push' | 'pull' | 'left' | 'right' | 'up' | 'down' | 'actor' | 'cross' | 'restore' | 'capture';

const initialAdjustment = { offsetX: 0, offsetY: 0, scaleX: 1, scaleY: 1 };
const allTargets = { background: true, figures: 'all' } as const;
const initialPoint = { zoom: 1, x: .5, y: .5, duration: 1200, focus: 'point', target: '', height: .3 } as const;
const cameraDefaults = {
  version: 1, scope: 'objects', action: 'move', restoreAll: false, ease: 'easeInOut', independent: true,
  targets: { background: false, figures: [] }, points: [initialPoint],
} as const;

export const defaultCameraConfig: CameraConfig = {
  version: 1, scope: 'objects', action: 'move', restoreAll: false, ease: 'easeInOut', independent: true,
  targets: { background: false, figures: [] },
  points: [{ ...initialPoint, zoomX: 1, zoomY: 1, offsetX: 0, offsetY: 0 }],
};

export const cameraPresets: [CameraPreset, string][] = [
  ['push', '缓慢推近'], ['pull', '缓慢拉远'], ['left', '向左取景'], ['right', '向右取景'],
  ['up', '向上取景'], ['down', '向下取景'], ['actor', '人物特写'], ['cross', '从左移向右'],
  ['restore', '恢复全部运镜'], ['capture', '记录当前构图'],
];

export const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export function observeCamera(view: { zoom: number; x: number; y: number }, factor: number, x: number, y: number) {
  const zoom = clamp(view.zoom * factor, .25, 4);
  const ratio = zoom / view.zoom;
  return { zoom, x: x - ratio * (x - view.x), y: y - ratio * (y - view.y) };
}

type CameraSelection = { mode: 'selection' | 'all'; ids: string[] };

export function chooseCameraObjects(selection: CameraSelection, id: string, additive: boolean): CameraSelection {
  return { mode: 'selection', ids: additive ? selection.ids.includes(id)
    ? selection.ids.filter(item => item !== id) : [...selection.ids, id] : [id] };
}

function checkedAdjustment(adjustment: CameraAdjustment = initialAdjustment): CameraAdjustment {
  if (!adjustment || typeof adjustment !== 'object' || Array.isArray(adjustment)) throw new Error('独立对象参数无效');
  const value = { offsetX: adjustment.offsetX ?? 0, offsetY: adjustment.offsetY ?? 0,
    scaleX: adjustment.scaleX ?? 1, scaleY: adjustment.scaleY ?? 1,
    ...(adjustment.rotation !== undefined ? { rotation: adjustment.rotation } : {}) };
  if (!Object.values(value).every(Number.isFinite) || Math.abs(value.rotation ?? 0) > 7200000
    || Math.abs(value.offsetX) > 1000000 || Math.abs(value.offsetY) > 1000000
    || value.scaleX < .01 || value.scaleX > 100 || value.scaleY < .01 || value.scaleY > 100) {
    throw new Error('独立对象移动、旋转或缩放超出范围');
  }
  return value;
}

export function readCameraConfig(content: string): CameraConfig {
  return normalizeCameraConfig(JSON.parse(content));
}

export function normalizeCameraConfig(config: CameraConfig): CameraConfig {
  if (!config || config.version !== 1 || !['stage', 'objects'].includes(config.scope) || !['move', 'restore', 'capture'].includes(config.action)) {
    throw new Error('运镜配置格式无效');
  }
  if (!['linear', 'easeIn', 'easeOut', 'easeInOut'].includes(config.ease)) throw new Error('运镜缓动无效');
  const targets = config.scope === 'stage' && !config.targets ? { background: false, figures: [] } : config.targets;
  if (!targets || typeof targets.background !== 'boolean' || (targets.figures !== 'all'
    && (!Array.isArray(targets.figures) || targets.figures.length > 64
      || targets.figures.some(id => typeof id !== 'string' || !id.trim() || id.length > 100)))) {
    throw new Error('运镜对象格式无效');
  }
  if (!Array.isArray(config.points) || config.points.length < 1 || config.points.length > 8) {
    throw new Error('运镜路径需要 1～8 段');
  }
  const within = (value: number, min: number, max: number) => Number.isFinite(value) && value >= min && value <= max;
  const points = config.points.map(item => {
    if (!item || typeof item !== 'object') throw new Error('运镜路径无效');
    const point = config.scope === 'stage' ? { ...{ height: .3, focus: 'point', target: '' }, ...item } : item;
    const bounds = [['zoom', .1, 10], ['x', -2, 3], ['y', -2, 3], ['duration', 0, 600000], ['height', 0, 1]] as const;
    for (const [key, min, max] of bounds) {
      if (!within(point[key], min, max)) throw new Error(`运镜参数超出范围：${key}`);
    }
    const { zoom, x, y, duration, focus, target, height, objects } = point;
    if (!['point', 'figure'].includes(focus) || typeof target !== 'string' || target.length > 100
      || (focus === 'figure' && !target.trim())) throw new Error('请选择取景人物');
    const { zoomX, zoomY, offsetX, offsetY } = point;
    const normalized: CameraPoint = { zoom, zoomX: zoomX ?? zoom, zoomY: zoomY ?? zoom, offsetX: offsetX ?? 0,
      offsetY: offsetY ?? 0, x, y, duration: Math.round(duration), focus, target, height };
    if (![normalized.zoomX, normalized.zoomY].every(value => within(value, .1, 10))
      || ![normalized.offsetX, normalized.offsetY].every(value => within(value, -100000, 100000))) {
      throw new Error('X／Y 移动或缩放超出范围');
    }
    if (point.rotation !== undefined) {
      if (!within(point.rotation, -3600000, 3600000)) throw new Error('旋转角度超出范围');
      normalized.rotation = point.rotation;
    }
    const depth = point.depth;
    if (depth && typeof depth.id === 'string' && Number.isFinite(depth.bg) && Number.isFinite(depth.others)) {
      normalized.depth = {
        id: depth.id, bg: clamp(depth.bg, 0, 30), others: clamp(depth.others, 0, 30),
        ...(depth.all === true ? { all: true }
          : Array.isArray(depth.blurIds) ? { blurIds: depth.blurIds }
            : Array.isArray(depth.focusIds) ? { focusIds: depth.focusIds } : {}),
      };
    }
    if (objects !== undefined) {
      if (!objects || typeof objects !== 'object' || Array.isArray(objects) || Object.keys(objects).length > 128) {
        throw new Error('独立运镜对象无效');
      }
      normalized.objects = Object.fromEntries(Object.entries(objects).map(([id, adjustment]) => {
        if (!id.trim() || id.length > 100 || id === 'stage-main') throw new Error('独立对象 ID 无效');
        return [id, checkedAdjustment(adjustment)];
      }));
    }
    return normalized;
  });
  if (config.scope === 'objects' && !targets.background && Array.isArray(targets.figures) && !targets.figures.length
    && !points.some(point => Object.keys(point.objects ?? {}).length) && config.independent !== true) {
    throw new Error('请至少选择一个运镜对象');
  }
  if (points.reduce((sum, point) => sum + point.duration, 0) > 3600000) throw new Error('整段运镜最长 3600 秒');
  return {
    version: 1, scope: config.scope, action: config.action, restoreAll: config.restoreAll === true, ease: config.ease,
    targets: { background: targets.background, figures: targets.figures === 'all' ? 'all' : [...new Set(targets.figures)] },
    points, ...(config.independent === true ? { independent: true } : {}),
  };
}

type CameraSentenceSource = Pick<ISentence, 'args' | 'inlineComment'>;

export function readCameraFlags(sentence: Pick<ISentence, 'args'>): CameraFlags {
  const enabled = (key: string) => sentence.args.find(arg => arg.key === key)?.value === true;
  return {
    keep: enabled('keep'), next: enabled('next'), continue: enabled('continue'),
  };
}

export function cameraSentence(config: CameraConfig, sentence: CameraSentenceSource, flags: CameraFlags) {
  const normalized = normalizeCameraConfig(config);
  const args = sentence.args.filter(arg => !['next', 'continue', 'keep'].includes(arg.key));
  if (normalized.action === 'capture') args.push({ key: 'next', value: true });
  else {
    if (flags.keep) args.push({ key: 'keep', value: true });
    if (flags.next) args.push({ key: 'next', value: true });
    else if (flags.continue) args.push({ key: 'continue', value: true });
  }
  return writeCameraSentence(JSON.stringify(normalized), args, sentence.inlineComment);
}

export function writeCameraSentence(content: string, args: ISentence['args'], comment: string) {
  const suffix = args.map(({ key, value }) => value === true ? ` -${key}` : value === false ? '' : ` -${key}=${value}`).join('');
  return `setCamera:${content}${suffix};${comment ? ` ${comment}` : ''}`;
}

export function blankCameraFigure(parameters: CameraFigureParameters) {
  return `changeFigure: -transform=${JSON.stringify(parameters.transform)}${parameters.position === 'center' ? '' : ` -${parameters.position}`};`;
}

export function cameraEndpoint(config: CameraConfig, pointIndex = config.points.length - 1) {
  if (config.action === 'capture') return 0;
  if (config.action === 'restore') return config.points[0].duration;
  return config.points.slice(0, pointIndex + 1).reduce((sum, point) => sum + point.duration, 0);
}

export function cameraAdjustmentAt(points: CameraPoint[], index: number, target: string): CameraAdjustment {
  for (let i = index; i >= 0; i -= 1) {
    const objects = points[i].objects;
    if (objects && Object.hasOwn(objects, target)) return checkedAdjustment(objects[target]);
  }
  return { ...initialAdjustment };
}

function setAdjustment(point: CameraPoint, target: string, adjustment: CameraAdjustment) {
  point.objects = { ...point.objects, [target]: checkedAdjustment(adjustment) };
}

function appliesTo(config: CameraConfig, target: string) {
  return target === 'bg-main' ? config.targets.background : config.targets.figures === 'all' || config.targets.figures.includes(target);
}

/** Enter a new edit scope without moving objects that did not take part in the preceding composition. */
function cameraContext(config: CameraConfig, session?: CameraSession): CameraContext | undefined {
  try {
    if (session) return { ...session.capture, plan: session.runtime.plan({ ...config, targets: allTargets }) };
  } catch {
    // An incomplete draft can still be edited without stage geometry.
  }
}

function prepareObjects(config: CameraConfig, targets: string[], context?: CameraContext) {
  const next = normalizeCameraConfig(config);
  if (!context) return next;
  const pending = targets.filter(target => !appliesTo(next, target) && !next.points.some(point => point.objects && Object.hasOwn(point.objects, target)));
  const { size, plan, objects } = context;
  for (const target of pending) {
    const track = plan.tracks.find(item => item.target === target);
    const object = objects.find(item => item.id === target);
    if (!track || !object) continue;
    const { anchor, base } = track;
    next.points.forEach((point, index) => {
      const pose = plan.poses[index];
      const rotationDifference = (object.transform.rotation ?? 0) - (base.rotation ?? 0);
      setAdjustment(point, target, {
        offsetX: pose.x * size.width + (anchor.x + object.transform.position.x - size.width / 2 - pose.offsetX) / pose.zoomX - anchor.x - base.position.x,
        offsetY: pose.y * size.height + (anchor.y + object.transform.position.y - size.height / 2 - pose.offsetY) / pose.zoomY - anchor.y - base.position.y,
        scaleX: object.transform.scale.x / (base.scale.x * pose.zoomX),
        scaleY: object.transform.scale.y / (base.scale.y * pose.zoomY),
        ...(pose.rotation || rotationDifference ? { rotation: rotationDifference * 180 / Math.PI - (pose.rotation ?? 0) } : {}),
      });
    });
  }
  return next;
}

export function wholeCamera(config: CameraConfig, session?: CameraSession) {
  return wholeCameraFromContext(config, cameraContext(config, session));
}

function wholeCameraFromContext(config: CameraConfig, context?: CameraContext) {
  return {
    ...prepareObjects(config, context?.objects.map(object => object.id) ?? [], context),
    targets: allTargets,
  };
}

export function cameraObjectValues(config: CameraConfig, index: number, targets: string[], session?: CameraSession) {
  const prepared = prepareObjects(config, targets, cameraContext(config, session));
  return targets.map(target => objectPoint(prepared, index, target));
}

function objectPoint(config: CameraConfig, index: number, target: string) {
  const point = config.points[index];
  const adjust = cameraAdjustmentAt(config.points, index, target);
  const pointZoomX = point.zoomX ?? point.zoom;
  const pointZoomY = point.zoomY ?? point.zoom;
  const zoomX = pointZoomX * adjust.scaleX;
  const zoomY = pointZoomY * adjust.scaleY;
  return {
    ...point,
    rotation: (point.rotation ?? 0) + (adjust.rotation ?? 0),
    zoom: Math.sqrt(pointZoomX * pointZoomY * adjust.scaleX * adjust.scaleY), zoomX, zoomY,
    offsetX: (point.offsetX ?? 0) + pointZoomX * adjust.offsetX,
    offsetY: (point.offsetY ?? 0) + pointZoomY * adjust.offsetY,
  };
}

export function updateCameraField(
  config: CameraConfig, index: number, targets: string[] | null, key: CameraField, value: number,
  linked: boolean, session?: CameraSession,
) {
  if (targets) return editObjects(config, index, targets, key, value, linked, cameraContext(config, session));
  const next = config.scope === 'stage' ? structuredClone(config) : wholeCamera(config, session);
  const point = next.points[index];
  point[key] = value;
  if (key === 'zoom' || (linked && (key === 'zoomX' || key === 'zoomY'))) {
    point.zoomX = value;
    point.zoomY = value;
  }
  if (key.startsWith('zoom')) point.zoom = Math.sqrt(point.zoomX * point.zoomY);
  return next;
}

function editObjects(config: CameraConfig, index: number, targets: string[], key: CameraField, value: number, linked: boolean, context?: CameraContext) {
  const next = prepareObjects(config, targets, context);
  const point = next.points[index];
  for (const target of targets) {
    const adjust = cameraAdjustmentAt(next.points, index, target);
    if (key === 'rotation') adjust.rotation = value - (point.rotation ?? 0);
    if (key === 'offsetX') adjust.offsetX = (value - point.offsetX) / point.zoomX;
    if (key === 'offsetY') adjust.offsetY = (value - point.offsetY) / point.zoomY;
    if (key === 'zoom' || key === 'zoomX' || (linked && key === 'zoomY')) adjust.scaleX = value / point.zoomX;
    if (key === 'zoom' || key === 'zoomY' || (linked && key === 'zoomX')) adjust.scaleY = value / point.zoomY;
    setAdjustment(point, target, adjust);
  }
  return next;
}

type CameraPointerChange = { x: number; y: number; factor?: number };

export function dragCamera(
  config: CameraConfig, index: number, targets: string[] | null, change: CameraPointerChange, session: CameraSession,
) {
  const { x, y, factor } = change;
  const context = cameraContext(config, session);
  if (targets) {
    return factor === undefined ? moveObjects(config, index, targets, x, y, false, false, context)
      : scaleObjects(config, index, targets, factor, x, y, context);
  }
  const next = config.scope === 'stage' ? config : wholeCameraFromContext(config, context);
  return factor === undefined ? movePoint(next, index, x, y) : scalePoint(next, index, factor, x, y, session.capture.size);
}

function movePoint(config: CameraConfig, index: number, dx: number, dy: number, lockX = false, lockY = false) {
  const next = structuredClone(config);
  const point = next.points[index];
  if (!lockX) point.offsetX = clamp((point.offsetX ?? 0) + dx, -100000, 100000);
  if (!lockY) point.offsetY = clamp((point.offsetY ?? 0) + dy, -100000, 100000);
  return next;
}

function scalePoint(config: CameraConfig, index: number, factor: number, x: number, y: number, size: CameraCapture['size']) {
  const next = structuredClone(config);
  const point = next.points[index];
  const oldX = point.zoomX ?? point.zoom;
  const oldY = point.zoomY ?? point.zoom;
  const zoomX = clamp(oldX * factor, .1, 10);
  const zoomY = clamp(oldY * factor, .1, 10);
  const ratioX = zoomX / oldX;
  const ratioY = zoomY / oldY;
  point.offsetX = clamp((x - size.width / 2) * (1 - ratioX) + (point.offsetX ?? 0) * ratioX, -100000, 100000);
  point.offsetY = clamp((y - size.height / 2) * (1 - ratioY) + (point.offsetY ?? 0) * ratioY, -100000, 100000);
  point.zoomX = zoomX;
  point.zoomY = zoomY;
  point.zoom = Math.sqrt(zoomX * zoomY);
  return next;
}

function moveObjects(config: CameraConfig, index: number, targets: string[], dx: number, dy: number, lockX: boolean, lockY: boolean, context?: CameraContext) {
  const next = prepareObjects(config, targets, context);
  const point = next.points[index];
  for (const target of targets) {
    const adjust = cameraAdjustmentAt(next.points, index, target);
    if (!lockX) adjust.offsetX += dx / point.zoomX;
    if (!lockY) adjust.offsetY += dy / point.zoomY;
    setAdjustment(point, target, adjust);
  }
  return next;
}

function scaleObjects(config: CameraConfig, index: number, targets: string[], factor: number, x: number, y: number, context?: CameraContext) {
  const next = prepareObjects(config, targets, context);
  if (!context) throw new Error('请先载入画面再用鼠标缩放对象');
  const point = next.points[index];
  const pose = context.plan.poses[index];
  for (const target of targets) {
    const track = context.plan.tracks.find(item => item.target === target);
    if (!track) continue;
    const adjust = cameraAdjustmentAt(next.points, index, target);
    // Project the object's anchor through its linked view and individual offset.
    const anchorX = pose.zoomX * (track.anchor.x + track.base.position.x - pose.x * context.size.width + adjust.offsetX)
      + context.size.width / 2 + pose.offsetX;
    const anchorY = pose.zoomY * (track.anchor.y + track.base.position.y - pose.y * context.size.height + adjust.offsetY)
      + context.size.height / 2 + pose.offsetY;
    const oldX = point.zoomX * adjust.scaleX;
    const oldY = point.zoomY * adjust.scaleY;
    const ratioX = clamp(oldX * factor, .1, 10) / oldX;
    const ratioY = clamp(oldY * factor, .1, 10) / oldY;
    adjust.scaleX *= ratioX;
    adjust.scaleY *= ratioY;
    adjust.offsetX += (anchorX - x) * (ratioX - 1) / point.zoomX;
    adjust.offsetY += (anchorY - y) * (ratioY - 1) / point.zoomY;
    setAdjustment(point, target, adjust);
  }
  return next;
}

export function applyCameraPreset(config: CameraConfig, preset: CameraPreset, figures: readonly { id: string }[], session?: CameraSession) {
  return presetCamera(preset, wholeCamera(config, session), figures);
}

function presetCamera(preset: CameraPreset, config: CameraConfig, figures: readonly { id: string }[]) {
  const next = structuredClone(config);
  const first = structuredClone(defaultCameraConfig.points[0]);
  if (next.points[0].objects && Object.keys(next.points[0].objects).length) first.objects = next.points[0].objects;
  next.action = preset === 'restore' || preset === 'capture' ? preset : 'move';
  next.restoreAll = preset === 'restore';
  next.points = [first];
  switch (preset) {
  case 'push': Object.assign(first, { zoom: 1.3, duration: 1800 }); break;
  case 'pull': Object.assign(first, { zoom: .85, duration: 1800 }); break;
  case 'left': Object.assign(first, { zoom: 1.2, x: .35 }); break;
  case 'right': Object.assign(first, { zoom: 1.2, x: .65 }); break;
  case 'up': Object.assign(first, { zoom: 1.2, y: .35 }); break;
  case 'down': Object.assign(first, { zoom: 1.2, y: .65 }); break;
  case 'actor': {
    const actor = figures[0];
    Object.assign(first, { zoom: 1.6, ...(actor ? { focus: 'figure', target: actor.id } : {}) });
    break;
  }
  case 'cross':
    Object.assign(first, { zoom: 1.2, x: .35, duration: 800 });
    next.points.push({ ...structuredClone(first), x: .65, duration: 2200 });
    break;
  case 'restore': first.duration = 1000; break;
  case 'capture': first.duration = 0; break;
  }
  for (const point of next.points) point.zoomX = point.zoomY = point.zoom;
  return next;
}

type EditorFlags = { keep: boolean; next: boolean; autoContinue: boolean };
type EditorMode = EditorFlags | 'parallel' | 'auto' | 'click';

export const WebGALCameraEditor = {
  version: '1.2.1',
  defaults: () => structuredClone(cameraDefaults),
  normalize: (value: CameraConfig | string) => typeof value === 'string' ? readCameraConfig(value) : normalizeCameraConfig(value),
  command: (value: CameraConfig | string, source: Partial<CameraSentenceSource> = {}, mode?: EditorMode) => {
    const sentence = { args: source.args ?? [], inlineComment: source.inlineComment ?? '' };
    const flags = typeof mode === 'object' ? { keep: mode.keep, next: mode.next, continue: mode.autoContinue }
      : mode === 'parallel' ? { keep: true, next: true, continue: false }
        : mode === 'auto' || mode === 'click' ? { keep: false, next: false, continue: mode === 'auto' } : readCameraFlags(sentence);
    return cameraSentence(typeof value === 'string' ? readCameraConfig(value) : value, sentence, flags);
  },
  presets: () => structuredClone(cameraPresets),
  preset: presetCamera,
  move: movePoint,
  scale: scalePoint,
  observe: observeCamera,
  choose: chooseCameraObjects,
  editObjects,
  moveObjects,
  scaleObjects,
  objectPoint,
  whole: wholeCameraFromContext,
};

declare global {
  interface Window { WebGALCameraEditor?: typeof WebGALCameraEditor }
}

if (typeof window !== 'undefined') window.WebGALCameraEditor = WebGALCameraEditor;
