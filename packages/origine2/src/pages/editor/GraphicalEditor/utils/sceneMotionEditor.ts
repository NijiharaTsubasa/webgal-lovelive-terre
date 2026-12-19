import type { ISentence } from 'webgal-parser/src/interface/sceneInterface';
import { combineSubmitString } from '@/utils/combineSubmitString';
import { getArgByKey } from './getArgByKey';
import type { FigurePose, PoseModelData } from './figurePose';

export const defaultHandheldConfig = {
  enabled: true, strength: 24, period: 6, horizontal: 70, vertical: 55, roll: 12, cover: 1, fade: 650,
};

export type HandheldConfig = typeof defaultHandheldConfig;
export const defaultWindConfig = {
  enabled: true, strength: 38, direction: 1, gust: 40, period: 4, hair: 100, lift: 0,
  cloth: 75, accessory: 65, flat: 22, target: '', fade: 750,
};
export type WindConfig = typeof defaultWindConfig;
export type SceneMotionKind = 'setHandheld' | 'setWind';
export type SceneMotionConfig = HandheldConfig | WindConfig;
export type SceneMotionNumberKey = Exclude<keyof HandheldConfig | keyof WindConfig, 'enabled' | 'direction' | 'target'>;
type SentenceSource = Pick<ISentence, 'args' | 'inlineComment'>;

const motionLimits: Record<SceneMotionNumberKey, number> = {
  strength: 100, period: 18, horizontal: 100, vertical: 100, roll: 100, cover: 6, fade: 5000,
  gust: 100, hair: 100, lift: 100, cloth: 100, accessory: 100, flat: 100,
};

export const handheldPresets: [string, Partial<HandheldConfig>][] = [
  ['对白呼吸', {}],
  ['纪录片跟拍', { strength: 46, period: 3.8, horizontal: 85, vertical: 67, roll: 26, cover: 2 }],
  ['紧张近景', { strength: 64, period: 2.3, horizontal: 48, vertical: 82, roll: 34, cover: 3 }],
];

export const windPresets: [string, Partial<WindConfig>][] = [
  ['室内微风', { strength: 23, gust: 22, period: 6 }],
  ['街头常风', {}],
  ['间歇阵风', { strength: 74, gust: 90, period: 3.2, cloth: 95, flat: 38 }],
];

export function readSceneMotionConfig(kind: SceneMotionKind, content: string) {
  const value: unknown = JSON.parse(content);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('需要 JSON 对象');
  const fields = value as Record<string, unknown>;
  const config = { ...(kind === 'setHandheld' ? defaultHandheldConfig : defaultWindConfig), enabled: fields.enabled !== false };
  const numbers: Partial<Record<SceneMotionNumberKey, number>> = config;
  for (const key of Object.keys(motionLimits) as SceneMotionNumberKey[]) {
    const fallback = numbers[key];
    if (fallback === undefined) continue;
    const number = Number(fields[key] ?? fallback);
    if (Number.isFinite(number)) numbers[key] = Math.max(key === 'period' ? 0.5 : 0, Math.min(motionLimits[key] * 10, number));
  }
  if ('target' in config) {
    config.target = String(fields.target ?? '').trim();
    config.direction = Number(fields.direction) < 0 ? -1 : 1;
  }
  return config;
}

export function writeHandheldSentence(content: string, args: ISentence['args'], comment: string) {
  return writeMotionSentence('setHandheld', content, args, comment);
}

export function writeWindSentence(content: string, args: ISentence['args'], comment: string) {
  return writeMotionSentence('setWind', content, args, comment);
}

function writeMotionSentence(kind: SceneMotionKind, content: string, args: ISentence['args'], comment: string) {
  const suffix = args.map(({ key, value }) => value === true ? ` -${key}` : value === false ? '' : ` -${key}=${value}`).join('');
  return `${kind}:${content}${suffix};${comment ? ` ${comment}` : ''}`;
}

export function sceneMotionSentence(
  kind: SceneMotionKind, config: SceneMotionConfig, next: boolean,
  sentence: SentenceSource = { args: [], inlineComment: '' },
) {
  const args = sentence.args.filter(arg => !['next', 'keep', 'continue'].includes(arg.key));
  if (next) args.push({ key: 'next', value: true });
  const normalized = readSceneMotionConfig(kind, JSON.stringify(config));
  return writeMotionSentence(kind, JSON.stringify(normalized), args, sentence.inlineComment);
}

export const walkPresets = [
  ['原版步态', 0, -8, 2.5],
  ['轻步', 2, -5, 1.8],
  ['快步', 5, -13, 3.4],
  ['重步', 8, -22, 1.65],
] as const;

export interface WalkDraft {
  mode: '' | 'on' | 'off';
  side: number;
  dy: number;
  rate: number;
  scale: boolean;
  x: number;
  y: number;
  sideAuthored: boolean;
  raw?: string;
}

export function readWalkDraft(raw: string): WalkDraft {
  const mode = !raw || raw === 'inherit' ? '' : raw === 'off' ? 'off' : 'on';
  const [amplitude, rate, x = 0, y = 0, side] = raw.split(',').map(Number);
  const valid = mode === 'on' && [amplitude, rate, x, y, side ?? 0].every(Number.isFinite) &&
    rate > 0 && x > -100 && y > -100 && (side !== undefined || amplitude >= 0);
  return {
    mode, raw, side: valid ? (side ?? 0) : 0, dy: valid ? -amplitude : -8, rate: valid ? rate : 2.5,
    scale: valid && Boolean(x || y), x: valid ? x : 0, y: valid ? y : 0, sideAuthored: valid && side !== undefined,
  };
}

export function walkPreview(draft: WalkDraft) {
  if (draft.mode === '') return 'inherit' as const;
  if (draft.mode === 'off') return null;
  const tuple = [-draft.dy, draft.rate, draft.scale ? draft.x : 0, draft.scale ? draft.y : 0];
  if (draft.sideAuthored) tuple.push(draft.side);
  return tuple;
}

export function walkSentence(draft: WalkDraft, file: string, sentence: ISentence) {
  const value = walkPreview(draft);
  const walk = draft.raw ?? (Array.isArray(value) ? value.join(',') : value === null ? 'off' : '');
  // A motion-only figure statement needs an argument to retain its update-in-place meaning.
  const motionOnly = !file && !getArgByKey(sentence, 'hairColor') && !getArgByKey(sentence, 'irisColor');
  return combineSubmitString(sentence.commandRaw, file, sentence.args,
    [{ key: 'walk', value: walk || (motionOnly ? 'inherit' : '') }], sentence.inlineComment);
}

export type ColorChannel = 'hairColor' | 'irisColor';
export const gradientPresets: ReadonlyArray<readonly [string, readonly string[]]> = [
  ['暮色樱霞', ['#ffbd79', '#ff72ab', '#855df6']],
  ['薄荷星河', ['#6af5d1', '#48bcff', '#6861ef', '#ed91ff']],
];

const solidColor = /^#[\da-f]{6}$/i;
const fixedGradient = /^grad(?:,\d+(?:\.\d+)?)?(?:,#[\da-f]{6}){2,5}$/i;

export interface FigureColorDraft {
  mode: '' | 'on' | 'off' | 'unsupported';
  raw?: string;
  color: string;
  gradient: boolean;
  gradientAngle: number;
  stops: readonly string[];
  region: string;
}

export type ColorDraft = Record<ColorChannel, FigureColorDraft> & {
  skinColor: string;
  clothColor: string;
  colorDuration: number;
  durationEdited?: boolean;
};

export function readColorDraft(sentence: ISentence): ColorDraft {
  const arg = (key: string) => String(getArgByKey(sentence, key));
  const channel = (key: ColorChannel): FigureColorDraft => {
    const raw = arg(key);
    const [value, region = ''] = key === 'hairColor' ? raw.split('@') : [raw];
    const solid = solidColor.test(value);
    const gradient = fixedGradient.test(value);
    const stops = gradient ? value.split(',').slice(1) : gradientPresets[0][1];
    const directed = gradient && !stops[0].startsWith('#');
    const mode = solid || gradient ? 'on' : value === 'off' ? 'off' : !value || value === 'inherit' ? '' : 'unsupported';
    return {
      mode, raw, color: solid ? value : '#9285b9', gradient, region,
      gradientAngle: directed ? Number(stops[0]) : 180, stops: directed ? stops.slice(1) : stops,
    };
  };
  return {
    hairColor: channel('hairColor'), irisColor: channel('irisColor'),
    skinColor: arg('skinColor'), clothColor: arg('clothColor'),
    colorDuration: Math.max(0, Number(arg('colorDuration')) || 0),
  };
}

function writeFigureColor({ raw, mode, color, gradient, gradientAngle, stops, region }: FigureColorDraft) {
  if (raw !== undefined) return raw;
  if (mode === 'off') return 'off';
  if (mode !== 'on') return '';
  const value = gradient ? ['grad', ...(gradientAngle === 180 ? [] : [gradientAngle]), ...stops].join(',') : color;
  return region ? `${value}@${region}` : value;
}

export function colorPreview(draft: ColorDraft) {
  const color = (value: string) => value === 'off' ? null : value || 'inherit';
  return {
    hairColor: color(writeFigureColor(draft.hairColor)), irisColor: color(writeFigureColor(draft.irisColor)),
    skinColor: color(draft.skinColor), clothColor: color(draft.clothColor), colorDuration: draft.colorDuration,
  };
}

export function colorSentence(draft: ColorDraft, file: string, sentence: ISentence) {
  const colors = ['hairColor', 'irisColor'] as const;
  const args = colors.filter(key => draft[key].raw === undefined).map(key => ({ key: String(key), value: writeFigureColor(draft[key]) }));
  if (draft.durationEdited) {
    const hasColor = [...colors.map(key => writeFigureColor(draft[key])), draft.skinColor, draft.clothColor]
      .some(value => value && value !== 'inherit');
    args.push({ key: 'colorDuration', value: hasColor && draft.colorDuration ? String(draft.colorDuration) : '' });
  }
  // The engine treats an empty changeFigure without a figure option as figure removal.
  if (!file && !['walk', 'hairColor', 'irisColor', 'skinColor', 'clothColor', 'eyeLight', 'eyeBeam', 'bfxPose']
    .some(key => args.find(arg => arg.key === key)?.value ?? getArgByKey(sentence, key))) {
    args.push({ key: 'walk', value: 'inherit' });
  }
  return combineSubmitString(sentence.commandRaw, file, sentence.args, args, sentence.inlineComment);
}

export interface FigureColorHit {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  w: number;
  mask: Uint8Array;
  visible: Uint8Array;
}

export interface FigureColorPart {
  i: number;
  value: string;
}

export interface FigureColorVisiblePart extends FigureColorPart {
  hit: FigureColorHit;
}

export interface FigureColorParts {
  source: string;
  image: HTMLCanvasElement;
  models: Array<{ shape: string; rows: FigureColorPart[] }>;
  parts: FigureColorVisiblePart[];
}

const figurePositions = ['left', 'left14', 'left13', 'right', 'right14', 'right13'];

export function sceneMotionFigureTarget(sentence: ISentence) {
  return String(getArgByKey(sentence, 'id')) ||
    `fig-${figurePositions.find(key => getArgByKey(sentence, key) === true) ?? 'center'}`;
}

interface SceneMotionPreview {
  set: (owner: string, kind: SceneMotionKind, config: SceneMotionConfig, replay?: boolean) => void;
  figure: (owner: string, target: string, line: number, values:
    { bfxWalk: ReturnType<typeof walkPreview> } | ReturnType<typeof colorPreview> | { bfxPose: { to: FigurePose } }) => void;
  poseData?: (target: string) => PoseModelData | null | undefined;
  pickParts?: (target: string, file: string) => FigureColorParts | null | undefined;
  figurePresent: (target: string, file?: string) => boolean;
  clear: (owner: string) => void;
}

interface PreviewFigure {
  key: string;
  sourceType: string;
  sourceExt: string;
  isExiting?: boolean;
  pixiContainer?: { children: Array<{ internalModel?: unknown }> };
}

type SceneMotionWindow = Window & {
  BeifengSceneMotionPreview?: SceneMotionPreview;
  PIXIapp?: { figureObjects?: PreviewFigure[] };
};

function previewWindow() {
  return (document.getElementById('gamePreviewIframe') as HTMLIFrameElement | null)?.contentWindow as SceneMotionWindow | null;
}

export function sceneMotionPreview() {
  try { return previewWindow()?.BeifengSceneMotionPreview; }
  catch { return undefined; }
}

function previewFigures() {
  try { return previewWindow()?.PIXIapp?.figureObjects ?? []; }
  catch { return []; }
}

export function windTargets() {
  return [...new Set(previewFigures().filter(figure => !figure.isExiting && (
    figure.sourceType === 'gltf' ||
    figure.sourceType === 'live2d' && figure.sourceExt === 'json' &&
      figure.pixiContainer?.children.some(child => !!child.internalModel) ||
    ['img', 'gif'].includes(figure.sourceType) && figure.sourceExt !== 'json'
  )).map(figure => figure.key))];
}
