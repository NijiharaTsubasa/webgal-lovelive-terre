import { mkdtemp, mkdir, readFile, readdir, rmdir, unlink, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { saveCinematicProjectPresets } from './cinematic-project-presets';

const project = '滤镜测试 100%';
const fileName = 'cinematic-filter-presets.json';
const preset = (id: string, name: string, category = 'background', brightness = 0.7) => ({
  id: `project-${id}`,
  name,
  category,
  transform: { contrast: 1, brightness },
});

describe('cinematic project presets', () => {
  let root: string;
  let directory: string;
  const write = (expected: unknown[], presets: unknown[]) => saveCinematicProjectPresets(root, { project, expected, presets });

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'terre-cinematic-presets-'));
    directory = join(root, project, 'game');
    await mkdir(directory, { recursive: true });
  });

  afterEach(async () => {
    const files = await readdir(directory);
    expect(files.filter((file) => file !== fileName)).toEqual([]);
    if (files.includes(fileName)) await unlink(join(directory, fileName));
    await rmdir(directory);
    await rmdir(join(root, project));
    await rmdir(root);
  });

  it('merges concurrent edits from a blank file and keeps both categories', async () => {
    await writeFile(join(directory, fileName), ' \n');
    const first = preset('1', ' 初夜 ');
    const second = preset('2', '初夜', 'figure', 0.25);
    await Promise.all([write([], [first]), write([], [second])]);
    const document = JSON.parse(await readFile(join(directory, fileName), 'utf8'));
    expect(document.version).toBe(1);
    expect(document.presets.sort((a, b) => a.id.localeCompare(b.id))).toEqual([{ ...first, name: '初夜' }, second]);
    expect(Object.keys(document.presets[0].transform)).toEqual(['brightness', 'contrast']);
  });

  it('preserves existing duplicate names and long IDs when editing another preset', async () => {
    const saved = [preset('1'.repeat(210), '夕暮'), preset('2', '夕暮'), preset('3', ' 初夜 ')];
    await writeFile(join(directory, fileName), JSON.stringify({ version: 1, presets: saved }));
    const next = [...saved, preset('4', '初夜')];
    expect((await write(saved, next)).presets).toEqual(next);
    await expect(write(next, [...next, preset('5', '初夜')])).rejects.toMatchObject({ status: 400 });
  });

  it('rejects conflicting writers and accepts the same update again', async () => {
    const original = preset('1', '夕暮');
    const updated = { ...original, transform: { contrast: 1.5, brightness: 0.4 } };
    await write([], [original]);
    await write([original], [updated]);
    await expect(write([original], [{ ...original, transform: { contrast: 1.9 } }])).rejects.toMatchObject({ status: 409 });
    await expect(write([original], [updated])).resolves.toEqual({ presets: [updated] });
    await expect(write([updated], [])).resolves.toEqual({ presets: [] });
  });

  it('retains the existing file when a proposed preset or file version is invalid', async () => {
    const first = preset('1', '黎明');
    const second = preset('2', '黎明');
    await expect(write([], [first, second])).rejects.toMatchObject({ status: 400 });
    await expect(write([], [{ ...first, transform: { position: { x: 10 } } }])).rejects.toMatchObject({ status: 400 });
    await expect(write([], [{ ...first, transform: { brightness: '0.5' } }])).rejects.toMatchObject({ status: 400 });
    const invalid = '{"version":2,"presets":[]}';
    await writeFile(join(directory, fileName), invalid);
    await expect(write([], [first])).rejects.toMatchObject({ status: 400 });
    expect(await readFile(join(directory, fileName), 'utf8')).toBe(invalid);
  });

  it('preserves a project preset list with more than 200 entries', async () => {
    const presets = Array.from({ length: 205 }, (_, index) => preset(String(index), `Preset ${index}`));
    await expect(write([], presets)).resolves.toEqual({ presets });
  });
});
