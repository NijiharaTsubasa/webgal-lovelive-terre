import type { ISentence } from 'webgal-parser/src/interface/sceneInterface';
import presetData from './lightingPresets.json';

export const lightShapes = [
  ['point', '点光源'], ['directional', '方向光'], ['spot', '聚光灯'], ['area', '柔光箱 · 矩形面光'],
  ['disk', '圆盘 · 椭圆柔光'], ['tube', '条形灯 · 灯管'], ['window', '窗格投射光'], ['ambient', '半球环境光 · 仿真'],
] as const;
export const beamModes = [
  ['legacy', '原有光束 · 保持旧效果'], ['sun', '斜射阳光 · 随光源定位'], ['radial', '后向点光 · 放射光束'],
  ['parallel', '太阳 · 平行光束'], ['spot', '手电筒 · 聚光锥'], ['projector', '投影灯 · 矩形切光'],
  ['street', '路灯 · 双翼配光近似'], ['soft', '柔光面 · 宽光束'],
] as const;
export const goboChoices = [
  ['none', '无 · 只用人物遮挡'], ['foliage', '原有树冠'], ['blinds', '原有百叶'], ['lattice', '原有窗格'],
  ['diamond', '原有菱格'], ['dots', '原有圆孔'], ['canopyFine', '精细树冠'], ['bamboo', '疏竹叶影'],
  ['windowFine', '高窗九宫'], ['blindsFine', '细百叶'], ['cloud', '柔软云隙'],
] as const;

const lightNumbers = {
  portrait: [0, 2],
  rayZIndex: [0, 1000], chamferGlow: [0, 4], chamferWidth: [0, 64], chamferBlur: [0, 8],
  rayDensity: [0, 20], rayLength: [.1, 20], rayPhase: [0, .85], rayContact: [0, 1], rayParallel: [0, 40],
  rayAirStart: [0, 20], raySurface: [0, 20], rayAimX: [-4, 5], rayAimY: [-4, 5], rayNoise: [0, 1],
  rayVeil: [0, 1], rayPattern: [0, 1], rayFrequency: [2, 200], rayContrast: [.2, 20],
  rayWidth: [.1, .9], raySoft: [0, 1], goboX: [-4, 4], goboY: [-4, 4], goboAngle: [-36000, 36000],
  goboSoft: [0, 30], rayAperture: [.005, 64], goboScale: [.05, 20], goboStrength: [0, 1],
  windowBars: [1, 48], windowOpen: [.1, .95], areaAspect: [.2, 32], shadowDirection: [-36000, 36000],
  shadowDistance: [0, 12], shadowScale: [.1, 16], shadowGroundLength: [.05, 16], shadowGroundFlatten: [.02, 1],
  shadowGroundDirection: [-36000, 36000], intensity: [-200, 200], radius: [.005, 80], x: [-4, 5],
  y: [-4, 5], z: [-20, 20], angle: [-89, 89], direction: [-36000, 36000], cone: [1, 179],
  rim: [-16, 16], shadow: [0, 16], softness: [0, 1200], depth: [-.5, 16], wrap: [0, 4], rays: [0, 20],
} as const;
export const globalNumbers = { ambient: [-16, 32], temperature: [-16, 16], strength: [-40, 40] } as const;
export const numericLimits = { ...lightNumbers, ...globalNumbers };
export type LightNumber = keyof typeof lightNumbers;
export type GlobalNumber = keyof typeof globalNumbers;
export type DiagnosticMode = 'off' | 'rays' | 'occlusion';
export type LightShape = typeof lightShapes[number][0];
export type AnimationMode = 'off' | 'once' | 'loop' | 'pingpong';
export interface LightingTargets {
  figures: 'all' | string[];
  background: boolean;
  shadowOnBackground: boolean;
}
export type Light = { [K in Exclude<LightNumber, 'wrap'>]: number } & {
  wrap?: number;
  id: string;
  enabled: boolean;
  type: LightShape;
  backlight: boolean;
  color: string;
  shadowMode: 'follow' | 'manual' | 'off';
  shadowLink: boolean;
  shadowColor: string;
  shadowProjection: 'ground' | 'wall';
  gobo: typeof goboChoices[number][0];
  rayMode: typeof beamModes[number][0];
  targets?: LightingTargets;
};
export interface LightingPose {
  ambient: number;
  temperature: number;
  lights: Light[];
}
export type LightingFrame = LightingPose & { at: number };
export interface LightingAnimation {
  mode: AnimationMode;
  duration: number;
  easing: 'smooth' | 'linear';
  loopTransition: number;
  frames: LightingFrame[];
}
type Phase = { enabled: boolean; duration: number };
export interface LightingConfig extends LightingPose {
  version: 2;
  id: string;
  enabled: boolean;
  transition: number;
  enter: Phase;
  exit: Phase;
  quality: 'high' | 'balanced' | 'low';
  targets: LightingTargets;
  strength: number;
  animation: LightingAnimation;
}

export const defaultLight: Light = {
  id: 'key', enabled: true, type: 'point', x: .25, y: .15, z: 1, color: '#ffecd5', intensity: .075,
  radius: 1.05, angle: 45, direction: 90, cone: 65, backlight: false, rim: .25, rayZIndex: 1.8, portrait: 0,
  chamferGlow: 0, chamferWidth: 6, chamferBlur: 1.5, rays: 0, rayAperture: .32, softness: 18,
  depth: .16, shadow: .55, areaAspect: 1.8, shadowMode: 'follow', shadowLink: true, shadowDirection: 35,
  shadowDistance: .18, shadowScale: 1, shadowColor: '#192131', shadowProjection: 'wall', shadowGroundLength: 1.2,
  shadowGroundFlatten: .28, shadowGroundDirection: 325, windowBars: 3, windowOpen: .65,
  gobo: 'none', goboScale: 1, goboStrength: .85, rayMode: 'legacy', rayDensity: .8, rayLength: 1.8, rayPhase: .4,
  rayContact: .15, rayParallel: 2.4, rayAirStart: .15, raySurface: .9, rayAimX: .52, rayAimY: .5,
  rayNoise: .25, rayVeil: .08, rayPattern: .9, rayFrequency: 12, rayContrast: 1.2, rayWidth: .55,
  raySoft: .005, goboX: 0, goboY: 0, goboAngle: 0, goboSoft: 1.5,
};
export const defaultLightingConfig: LightingConfig = {
  version: 2, id: '', enabled: true, ambient: .9, temperature: 0, transition: 800,
  enter: { enabled: true, duration: 800 }, exit: { enabled: true, duration: 500 }, quality: 'high',
  targets: { figures: 'all', background: false, shadowOnBackground: false }, strength: 1,
  lights: [defaultLight], animation: { mode: 'off', duration: 6000, easing: 'smooth', loopTransition: 0, frames: [] },
};

export interface LightingOptics {
  view: DiagnosticMode;
  active: boolean;
  lights: number;
  occluders: number;
  samples: number;
  buffer?: number[];
}
export interface LightingRuntime {
  version?: string;
  status(): { ready: boolean; stageSize?: { width: number; height: number }; optics?: LightingOptics };
  normalize(config: unknown): LightingConfig;
  sampleAnimation(config: LightingConfig, milliseconds: number): LightingConfig;
  preview(config: LightingConfig): unknown;
  apply(config: LightingConfig, options: { persist: boolean; restart?: boolean; transition?: number }): unknown;
  clearPreview(): void;
  setDiagnosticView(mode: DiagnosticMode): boolean;
  goboThumbnails?(): Record<string, string>;
}

interface FigureObject {
  key: string;
  sourceUrl: string;
  isExiting?: boolean;
  pixiContainer?: { getBounds(): { x: number; y: number; width: number; height: number } };
}
export type LightingWindow = Window & {
  HermesLighting?: LightingRuntime;
  PIXIapp?: {
    figureObjects?: FigureObject[];
    stageWidth: number;
    stageHeight: number;
    mainStageContainer?: { toLocal(point: { x: number; y: number }): { x: number; y: number } };
  };
};

export function lightingWindow() {
  return (document.getElementById('gamePreviewIframe') as HTMLIFrameElement | null)?.contentWindow as LightingWindow | null;
}

export function lightingRuntime() {
  try { return lightingWindow()?.HermesLighting; }
  catch { return undefined; }
}

export function supportsLightingPreview(runtime: LightingRuntime) {
  if (!runtime.version) return true;
  const [major, minor, patch] = runtime.version.split('.').map(Number);
  return major > 2 || major === 2 && (minor > 12 || minor === 12 && patch >= 1);
}

export const limitNumber = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
export const lightingAngle = (value: number) => (value % 360 + 360) % 360 || (value > 0 ? 360 : 0);
export const disabledAnimation = <T extends LightingConfig>(config: T): T => ({
  ...config, animation: { ...config.animation, mode: 'off' },
});

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function ranged(value: unknown, bounds: readonly [number, number], fallback: number) {
  const number = typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN;
  return Number.isFinite(number) ? limitNumber(number, ...bounds) : fallback;
}

function normalizeTargets(value: unknown): LightingTargets {
  const targets = record(value);
  const background = targets.background === true;
  return {
    figures: Array.isArray(targets.figures) ? [...new Set(targets.figures.map(String).map(value => value.trim()).filter(Boolean))] : 'all',
    background, shadowOnBackground: background && targets.shadowOnBackground === true,
  };
}

function normalizeLight(value: unknown, index: number, list: unknown[]): Light {
  const input = record(value);
  const light = { ...defaultLight, ...input } as Light;
  if (typeof input.id === 'string' && input.id) light.id = input.id;
  else {
    light.id = `light-${index + 1}`;
    while (list.some(candidate => record(candidate).id === light.id)) light.id += '-';
  }
  light.enabled = input.enabled !== false;
  light.backlight = input.backlight === true;
  light.type = lightShapes.some(([type]) => type === light.type) ? light.type : 'point';
  light.rayMode = beamModes.some(([mode]) => mode === light.rayMode) ? light.rayMode : 'legacy';
  light.gobo = goboChoices.some(([pattern]) => pattern === light.gobo) ? light.gobo : 'none';
  light.color = /^#[a-f\d]{6}$/i.test(light.color) ? light.color : '#ffd7ac';
  light.shadowColor = /^#[a-f\d]{6}$/i.test(light.shadowColor) ? light.shadowColor : defaultLight.shadowColor;
  light.shadowMode = light.shadowMode === 'manual' || light.shadowMode === 'off' ? light.shadowMode : 'follow';
  light.shadowLink = light.shadowMode === 'follow';
  light.shadowProjection = light.shadowProjection === 'ground' ? 'ground' : 'wall';
  for (const key of Object.keys(lightNumbers) as LightNumber[]) {
    if (key !== 'wrap' || input.wrap !== undefined) light[key] = ranged(light[key], lightNumbers[key], defaultLight[key] ?? .65);
  }
  for (const key of ['direction', 'shadowDirection', 'shadowGroundDirection'] as const) {
    light[key] = lightingAngle(light[key]);
  }
  light.windowBars = Math.round(light.windowBars);
  if (input.rayAperture === undefined) {
    const relativeWidth = 2 * Math.sqrt(.085) * light.radius
      * (1 + .22 * Math.log1p(Math.max(0, Math.abs(light.intensity) - 2)))
      * (.72 + Math.max(.35, Math.abs(light.z)) * .28) * 16 / 9;
    light.rayAperture = limitNumber(relativeWidth, .005, 64);
  }
  if (input.targets && typeof input.targets === 'object') light.targets = normalizeTargets(input.targets);
  else delete light.targets;
  return light;
}

function normalizePose(input: Record<string, unknown>, defaults: LightingPose): LightingPose {
  return {
    ambient: ranged(input.ambient, globalNumbers.ambient, defaults.ambient),
    temperature: ranged(input.temperature, globalNumbers.temperature, defaults.temperature),
    lights: Array.isArray(input.lights) ? input.lights.slice(0, 32).map(normalizeLight) : structuredClone(defaults.lights),
  };
}

function normalizeOffline(value: unknown): LightingConfig {
  const input = record(value);
  const pose = normalizePose(input, defaultLightingConfig);
  const enter = record(input.enter);
  const exit = record(input.exit);
  const transition = ranged(enter.duration ?? input.transition, [0, 600000], 800);
  const animation = record(input.animation);
  const frames: LightingFrame[] = (Array.isArray(animation.frames) ? animation.frames : []).slice(0, 64).map(item => {
    const frame = record(item);
    return { at: ranged(frame.at, [0, 1], 0), ...normalizePose(frame, pose) };
  }).sort((a, b) => a.at - b.at).filter((frame, index, list) => !index || frame.at !== list[index - 1].at);
  if (frames.length && frames[0].at !== 0) frames.unshift({ at: 0, ...structuredClone(pose) });
  const last = frames.at(-1);
  if (last && last.at !== 1) frames.push({ ...structuredClone(last), at: 1 });
  if (frames.length > 64) frames.splice(63, frames.length - 64);
  const mode = animation.mode;
  return {
    ...input, ...pose, version: 2,
    id: typeof input.id === 'string' ? input.id.trim().slice(0, 100) : '',
    enabled: input.enabled !== false, transition,
    enter: { enabled: enter.enabled !== false, duration: transition },
    exit: { enabled: exit.enabled !== false, duration: ranged(exit.duration, [0, 600000], 500) },
    quality: input.quality === 'balanced' || input.quality === 'low' ? input.quality : 'high',
    strength: ranged(input.strength, globalNumbers.strength, 1),
    targets: normalizeTargets(input.targets),
    animation: {
      mode: frames.length >= 2 && (mode === 'once' || mode === 'loop' || mode === 'pingpong') ? mode : 'off',
      duration: ranged(animation.duration, [100, 3600000], 6000),
      loopTransition: ranged(animation.loopTransition, [0, 3600000], 0),
      easing: animation.easing === 'linear' ? 'linear' : 'smooth',
      frames,
    },
  };
}

export function normalizeLighting(value: unknown) {
  const runtime = lightingRuntime();
  return runtime && supportsLightingPreview(runtime) ? runtime.normalize(value) : normalizeOffline(value);
}

export function sampleLighting(config: LightingConfig, time: number, playback = false) {
  if (config.animation.mode === 'off') return disabledAnimation(config);
  const { animation } = config;
  const runtime = lightingRuntime();
  if (runtime && supportsLightingPreview(runtime)) {
    const mode = playback || animation.mode === 'loop' && time > animation.duration ? animation.mode : 'once';
    return runtime.sampleAnimation({ ...config, animation: { ...animation, mode } }, time);
  }
  const frame = animation.frames.reduce((closest, next) =>
    Math.abs(next.at * animation.duration - time) < Math.abs(closest.at * animation.duration - time) ? next : closest);
  const { lights, ambient, temperature } = frame;
  return disabledAnimation({ ...config, lights, ambient, temperature });
}

export function readLighting(text: string) {
  let parsed: unknown = JSON.parse(text);
  if (typeof parsed === 'string') parsed = JSON.parse(parsed);
  const config = record(parsed);
  if (config !== parsed || config.lights !== undefined && (!Array.isArray(config.lights) || config.lights.length > 32)) {
    throw new Error('灯光配置应为对象。lights 可省略，填写时须为数组且最多 32 盏灯。');
  }
  if (config.animation !== undefined) {
    const animation = record(config.animation);
    if (!['off', 'once', 'loop', 'pingpong'].includes(String(animation.mode))) throw new Error('灯光动画播放方式无效。');
    const frames = animation.frames ?? [];
    if (!Array.isArray(frames) || frames.length > 64 || animation.mode !== 'off' && frames.length < 2) {
      throw new Error('灯光动画需要 2 到 64 个关键帧。');
    }
    let previousAt = -1;
    for (const value of frames) {
      const frame = record(value);
      if (typeof frame.at !== 'number' || !Number.isFinite(frame.at) || frame.at <= previousAt || frame.at < 0 || frame.at > 1) {
        throw new Error('关键帧时间必须在 0 到 1 之间按顺序递增。');
      }
      if (!Array.isArray(frame.lights) || frame.lights.length > 32) throw new Error('每个关键帧最多包含 32 盏灯。');
      previousAt = frame.at;
    }
  }
  return normalizeLighting(parsed);
}

export function writeLightingSentence(content: string, args: ISentence['args'], comment: string) {
  const suffix = args.filter((arg, index) => args.findIndex(item => item.key === arg.key) === index)
    .map(({ key, value }) => value === true ? ` -${key}` : ` -${key}=${value}`).join('');
  return `setLighting:${content}${suffix};${comment ? ` ${comment}` : ''}`;
}

export function lightingSentence(config: LightingConfig, sentence: Pick<ISentence, 'args' | 'inlineComment'>) {
  return writeLightingSentence(JSON.stringify(config), sentence.args, sentence.inlineComment);
}

interface Preset {
  name: string;
  enhanced: boolean;
  category: string;
  description: string;
  ambient: number;
  temperature: number;
  strength?: number;
  quality?: LightingConfig['quality'];
  background: boolean;
  projection: boolean;
  lights: Partial<Light>[];
  motion?: {
    mode: AnimationMode;
    duration: number;
    easing?: LightingAnimation['easing'];
    states: { at?: number; ambient?: number; temperature?: number; changes?: Array<Partial<Light>> }[];
  };
}
export const lightingPresets = presetData as Preset[];

export function applyLightingPreset(preset: Preset, previous: LightingConfig): LightingConfig {
  const lights = preset.lights.map((light, index) => ({ ...defaultLight, ...light, id: light.id || `key-${index}` }));
  const animation = structuredClone(defaultLightingConfig.animation);
  if (preset.motion) {
    const { motion } = preset;
    animation.mode = motion.mode;
    animation.duration = motion.duration;
    animation.easing = motion.easing ?? 'smooth';
    animation.frames = motion.states.map((state, index) => ({
      at: state.at ?? index / (motion.states.length - 1),
      ambient: state.ambient ?? preset.ambient, temperature: state.temperature ?? preset.temperature,
      lights: lights.map((light, index) => ({ ...light, ...state.changes?.[index] })),
    }));
    if (motion.mode === 'loop') animation.frames[animation.frames.length - 1] = { ...structuredClone(animation.frames[0]), at: 1 };
  }
  return normalizeLighting({
    ...defaultLightingConfig, id: previous.id, enabled: previous.enabled, enter: previous.enter, exit: previous.exit,
    ambient: preset.ambient, temperature: preset.temperature, quality: preset.quality, strength: preset.strength,
    targets: { ...previous.targets, background: preset.background, shadowOnBackground: preset.projection },
    lights, animation,
  });
}
