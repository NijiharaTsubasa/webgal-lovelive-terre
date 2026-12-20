import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { lstat, open, readFile, realpath, rename, stat, unlink } from 'fs/promises';
import { isAbsolute, join, relative, sep } from 'path';

const fileName = 'cinematic-filter-presets.json';
const filterKeys = new Set([
  'blur', 'brightness', 'contrast', 'saturation', 'gamma', 'colorRed', 'colorGreen', 'colorBlue',
  'oldFilm', 'dotFilm', 'reflectionFilm', 'glitchFilm', 'rgbFilm', 'godrayFilm',
  'shockwaveFilter', 'radiusAlphaFilter',
  'bevel', 'bevelThickness', 'bevelRotation', 'bevelSoftness', 'bevelRed', 'bevelGreen', 'bevelBlue',
  'bloom', 'bloomBrightness', 'bloomBlur', 'bloomThreshold',
]);

export interface CinematicFilterPreset {
  id: string;
  name: string;
  category: 'background' | 'figure' | 'both';
  transform: Record<string, number>;
}

const writes = new Map<string, Promise<CinematicFilterPreset[]>>();

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function validatePresets(value: unknown): CinematicFilterPreset[] {
  if (!Array.isArray(value)) throw new BadRequestException('工程预设列表无效');
  const ids = new Set<string>();
  return value.map((item: unknown) => {
    if (!isRecord(item)) throw new BadRequestException('工程预设结构无效');
    const { id, category, transform } = item;
    const name = typeof item.name === 'string' ? item.name : '';
    if (typeof id !== 'string' || !id.startsWith('project-') || ids.has(id) ||
        !name.trim() || name.length > 80 ||
        (category !== 'background' && category !== 'figure' && category !== 'both')) {
      throw new BadRequestException('工程预设名称、ID 或分类重复或无效');
    }
    if (!isRecord(transform) || !Object.keys(transform).length) {
      throw new BadRequestException('预设至少需要一个滤镜参数');
    }
    const normalized: Record<string, number> = {};
    for (const key of Object.keys(transform).sort()) {
      const parameter = transform[key];
      if (!filterKeys.has(key)) throw new BadRequestException(`不是滤镜参数：${key}`);
      if (typeof parameter !== 'number' || !Number.isFinite(parameter)) {
        throw new BadRequestException(`${key} 必须是有限数值`);
      }
      normalized[key] = parameter;
    }
    ids.add(id);
    return { id, name, category, transform: normalized };
  });
}

async function readPresets(path: string): Promise<CinematicFilterPreset[]> {
  let text: string;
  try {
    if (!(await lstat(path)).isFile()) throw new BadRequestException('工程预设路径必须是普通文件');
    text = await readFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  if (!text.trim()) return [];
  let document: unknown;
  try {
    document = JSON.parse(text);
  } catch {
    throw new BadRequestException('工程预设文件格式有误');
  }
  if (!isRecord(document) || document.version !== 1) throw new BadRequestException('工程预设文件版本无效');
  return validatePresets(document.presets);
}

async function replacePresets(path: string, presets: CinematicFilterPreset[]) {
  const temp = `${path}.${randomUUID()}.tmp`;
  const file = await open(temp, 'wx');
  try {
    try {
      await file.writeFile(`${JSON.stringify({ version: 1, presets }, null, 2)}\n`, 'utf8');
    } finally {
      await file.close();
    }
    await rename(temp, path);
  } catch (error) {
    await unlink(temp).catch(() => undefined);
    throw error;
  }
}

export async function saveCinematicProjectPresets(games: string, body: unknown) {
  if (!isRecord(body)) throw new BadRequestException('工程预设结构无效');
  const { project } = body;
  if (typeof project !== 'string' || !project || project === '.' || project === '..' || /[\\/\0]/.test(project)) {
    throw new BadRequestException('工程名称无效');
  }
  const expected = validatePresets(body.expected);
  const proposed = validatePresets(body.presets);
  const root = await realpath(games);
  let directory: string;
  try {
    directory = await realpath(join(root, project, 'game'));
    if (!(await stat(directory)).isDirectory()) throw new NotFoundException('工程不存在');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new NotFoundException('工程不存在');
    throw error;
  }
  const inside = relative(root, directory);
  if (!inside || inside === '..' || inside.startsWith(`..${sep}`) || isAbsolute(inside)) {
    throw new BadRequestException('工程目录超出项目根目录');
  }

  const path = join(directory, fileName);
  const previous = writes.get(path) ?? Promise.resolve([]);
  const operation = previous.catch(() => []).then(async () => {
    const current = await readPresets(path);
    const before = new Map(expected.map((item) => [item.id, item]));
    const after = new Map(proposed.map((item) => [item.id, item]));
    const merged = new Map(current.map((item) => [item.id, item]));
    for (const id of new Set([...before.keys(), ...after.keys()])) {
      const original = JSON.stringify(before.get(id));
      const draft = JSON.stringify(after.get(id));
      if (original === draft) continue;
      const saved = JSON.stringify(merged.get(id));
      if (saved !== original && saved !== draft) {
        throw new ConflictException('同一预设已被其他页面修改，草稿仍保留；请重新载入后比较再保存。');
      }
      const replacement = after.get(id);
      if (replacement) {
        const prior = merged.get(id);
        if (!prior || prior.name !== replacement.name || prior.category !== replacement.category) {
          const name = replacement.name.trim();
          if ((!prior && id.length > 200) || [...merged.values()].some(item =>
            item.id !== id && item.category === replacement.category && item.name === name)) {
            throw new BadRequestException('工程预设名称或 ID 无效');
          }
          merged.set(id, { ...replacement, name });
        } else merged.set(id, replacement);
      }
      else merged.delete(id);
    }
    const presets = validatePresets([...merged.values()]);
    await replacePresets(path, presets);
    return presets;
  });
  writes.set(path, operation);
  try {
    return { presets: await operation };
  } finally {
    if (writes.get(path) === operation) writes.delete(path);
  }
}
