import builtinPresets from './cinematicFilterPresets.json';

const filterKeys = [
  'blur', 'brightness', 'contrast', 'saturation', 'gamma', 'colorRed', 'colorGreen', 'colorBlue',
  'oldFilm', 'dotFilm', 'reflectionFilm', 'glitchFilm', 'rgbFilm', 'godrayFilm',
  'shockwaveFilter', 'radiusAlphaFilter',
  'bevel', 'bevelThickness', 'bevelRotation', 'bevelSoftness', 'bevelRed', 'bevelGreen', 'bevelBlue',
  'bloom', 'bloomBrightness', 'bloomBlur', 'bloomThreshold',
] as const;

export type FilterCategory = 'background' | 'figure' | 'both';
type FilterKey = (typeof filterKeys)[number];
type FilterValues = Partial<Record<FilterKey, number>>;
type FilterSnapshot = Partial<Record<FilterKey, unknown>>;

export interface CinematicFilterPreset {
  id: string;
  name: string;
  category: FilterCategory;
  transform: FilterValues;
}

export const cinematicFilterPresets = builtinPresets as CinematicFilterPreset[];
export const projectFilterFile = 'cinematic-filter-presets.json';
const projectWrites = new Map<string, Promise<CinematicFilterPreset[]>>();

export function parseTransformObject(json: string): Record<string, unknown> {
  const value: unknown = json.trim() ? JSON.parse(json) : {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('效果参数应为 JSON 对象');
  return value as Record<string, unknown>;
}

export function pickCinematicFilter(transform: Record<string, unknown>): FilterSnapshot {
  const filter: FilterSnapshot = {};
  for (const key of filterKeys) {
    if (Object.hasOwn(transform, key)) filter[key] = transform[key];
  }
  return filter;
}

export function mergeCinematicFilter(json: string, filter: FilterValues): string {
  const transform = parseTransformObject(json);
  for (const key of filterKeys) delete transform[key];
  Object.assign(transform, filter);
  return Object.keys(transform).length ? JSON.stringify(transform) : '';
}

export function matchCinematicFilter(filter: FilterSnapshot, presets: CinematicFilterPreset[]): string {
  const keys = Object.keys(filter) as FilterKey[];
  if (!keys.length) return '';
  return presets.find(({ transform }) => {
    const preset = pickCinematicFilter(transform);
    return Object.keys(preset).length === keys.length && keys.every((key) => preset[key] === filter[key]);
  })?.id ?? 'custom';
}

export function parseFilterInput(text: string): FilterValues {
  const raw = text.trim().replace(/^(?:setTransform\s*:|-transform\s*=)\s*/, '');
  if (!raw.startsWith('{')) throw new Error('请填写滤镜 JSON，或粘贴 setTransform 代码');

  // A script command can continue after the closing brace, including on another line.
  let depth = 0;
  let quoted = false;
  let escaped = false;
  let end = -1;
  for (let i = 0; i < raw.length; i++) {
    const char = raw[i];
    if (quoted) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === '{') depth++;
    else if (char === '}' && --depth === 0) {
      end = i + 1;
      break;
    }
  }

  if (end < 0) throw new Error('JSON 不完整');
  if (!/^\s*(?:-|;|$)/.test(raw.slice(end))) throw new Error('JSON 后存在无法识别的内容');
  const object = parseTransformObject(raw.slice(0, end));
  for (const [key, value] of Object.entries(object)) {
    if (!(filterKeys as readonly string[]).includes(key)) throw new Error(`不是滤镜参数：${key}（位置、缩放等请在效果编辑器中调整）`);
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${key} 必须是有限数值`);
  }
  if (!Object.keys(object).length) throw new Error('预设至少需要一个滤镜参数');
  return object as FilterValues;
}

function validateProjectFilters(file: unknown): CinematicFilterPreset[] {
  if (!file || typeof file !== 'object' || !('version' in file) || file.version !== 1 ||
      !('presets' in file) || !Array.isArray(file.presets)) throw new Error('工程滤镜预设文件格式有误');
  const ids = new Set<string>();
  return file.presets.map((preset) => {
    if (!preset || typeof preset.id !== 'string' || !preset.id.startsWith('project-') || ids.has(preset.id) ||
        typeof preset.name !== 'string' || !preset.name.trim() || preset.name.length > 80 ||
        !['background', 'figure', 'both'].includes(preset.category)) {
      throw new Error('工程滤镜预设文件格式有误');
    }
    ids.add(preset.id);
    const { id, name, category, transform } = preset;
    return { id, name, category, transform: parseFilterInput(JSON.stringify(transform) ?? '') };
  });
}

export async function readProjectFilters(url: string): Promise<CinematicFilterPreset[]> {
  const response = await fetch(url, { cache: 'no-store' });
  if (response.status === 404) return [];
  if (!response.ok) throw new Error(`读取滤镜预设失败（${response.status}）`);
  const text = await response.text();
  return text.trim() ? validateProjectFilters(JSON.parse(text)) : [];
}

export function writeProjectFilters(
  project: string,
  url: string,
  modify: (current: CinematicFilterPreset[]) => CinematicFilterPreset[],
): Promise<CinematicFilterPreset[]> {
  const previous = projectWrites.get(url) ?? Promise.resolve([]);
  const operation = previous.catch(() => []).then(async () => {
    const expected = await readProjectFilters(url);
    const presets = modify(expected);
    const response = await fetch('/api/assets/cinematic-project-presets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ project, expected, presets }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.message || '保存工程滤镜预设失败');
    return validateProjectFilters({ version: 1, presets: result.presets });
  });
  projectWrites.set(url, operation);
  const clear = () => { if (projectWrites.get(url) === operation) projectWrites.delete(url); };
  void operation.then(clear, clear);
  return operation;
}
