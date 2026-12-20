import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import vm from 'node:vm';
import { build, transform } from 'esbuild';

const compiled = await build({
  entryPoints: [fileURLToPath(new URL('../src/pages/editor/GraphicalEditor/utils/cinematicFilters.ts', import.meta.url))],
  bundle: true,
  format: 'esm',
  write: false,
});
const filters = await import(`data:text/javascript;base64,${Buffer.from(compiled.outputFiles[0].text).toString('base64')}`);

test('pasted filter commands retain multiline numeric JSON and reject other transform fields', () => {
  for (const prefix of ['setTransform:', '-transform = ']) {
    assert.deepEqual(filters.parseFilterInput(`${prefix}{\n "brightness": 1.25,\n "bloomBlur": 0\n}\n -target=fig-center;`), {
      brightness: 1.25, bloomBlur: 0,
    });
  }
  for (const text of ['{}', '{"brightness":"1"}', '{"blur":1e999}', '{"blur":1} x', '{"position":{"x":1},"blur":0}']) {
    assert.throws(() => filters.parseFilterInput(text));
  }
  assert.throws(() => filters.parseFilterInput('{"brightness":"a{\\\"}b", "blur":0}'), /brightness/);
});

test('all builtin presets match a preset and applying one replaces only the cinematic fields', () => {
  assert.equal(filters.cinematicFilterPresets.length, 33);
  for (const { transform } of filters.cinematicFilterPresets) {
    const matched = filters.matchCinematicFilter(transform, filters.cinematicFilterPresets);
    assert.deepEqual(filters.cinematicFilterPresets.find(entry => entry.id === matched)?.transform, transform);
  }
  const repeated = filters.cinematicFilterPresets.find(entry => entry.id === 'builtin-19');
  assert.equal(filters.matchCinematicFilter(repeated.transform, filters.cinematicFilterPresets), 'builtin-5');
  const source = '{"brightness":1,"alpha":0.5,"position":{"x":7},"scale":{"y":1.3},"extension":true}';
  assert.deepEqual(JSON.parse(filters.mergeCinematicFilter(source, { blur: 2 })), {
    blur: 2, alpha: 0.5, position: { x: 7 }, scale: { y: 1.3 }, extension: true,
  });
  assert.equal(filters.mergeCinematicFilter('{"brightness":0.4}', {}), '');
});

test('loads blank project libraries and serializes multiple edits against the latest saved list', async (context) => {
  let presets = [];
  let loads = 0;
  const project = '映画';
  const url = `/games/${encodeURIComponent(project)}/game/${filters.projectFilterFile}`;
  context.mock.method(globalThis, 'fetch', async (path, request) => {
    if (path === url) {
      loads++;
      return new Response(loads === 1 ? ' \n' : JSON.stringify({ version: 1, presets }));
    }
    assert.equal(path, '/api/assets/cinematic-project-presets');
    const submitted = JSON.parse(request.body);
    assert.equal(submitted.project, project);
    assert.deepEqual(submitted.expected, presets);
    presets = submitted.presets;
    return Response.json({ presets });
  });

  const one = { id: 'project-1', name: '一', category: 'figure', transform: { brightness: 0.5 } };
  const two = { id: 'project-2', name: '二', category: 'both', transform: { bloom: 1.2 } };
  const saved = await Promise.all([
    filters.writeProjectFilters(project, url, current => [...current, one]),
    filters.writeProjectFilters(project, url, current => [...current, two]),
  ]);
  assert.deepEqual(saved, [[one], [one, two]]);
});

test('the figure selector can load its current filter and apply a background preset', async () => {
  const source = await readFile(new URL(
    '../src/pages/editor/GraphicalEditor/components/CinematicFilterControl.tsx', import.meta.url,
  ), 'utf8');
  const { code } = await transform(source, { loader: 'tsx', format: 'cjs', jsx: 'automatic' });
  const state = [];
  let stateIndex = 0;
  let reloads = 0;
  let previous;
  let cleanup;
  let current = '{"position":{"x":25},"blur":3.5}';
  const jsx = (type, props) => ({ type, ...props });
  const dependencies = {
    react: { useEffect: (effect, deps) => {
      if (JSON.stringify(deps) === previous) return;
      previous = JSON.stringify(deps);
      cleanup?.();
      cleanup = effect();
    }, useState: initial => {
      const index = stateIndex++;
      if (!(index in state)) state[index] = initial;
      return [state[index], value => { state[index] = value; }];
    } },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    '@fluentui/react-components': new Proxy({}, { get: (_, key) => key }),
    '@lingui/macro': { t: strings => strings.join('') },
    './CommonOption': { default: 'CommonOptions', __esModule: true },
    '../utils/cinematicFilters': { ...filters, loadProjectFilters: async () => { reloads++; } },
    '@/utils/createId': {},
  };
  const module = { exports: {} };
  vm.runInNewContext(code, { module, exports: module.exports, require: name => dependencies[name] });
  const flatten = node => node && typeof node === 'object'
    ? [node, ...[node.children].flat(Infinity).flatMap(flatten)]
    : [];
  const render = () => {
    stateIndex = 0;
    return flatten(module.exports.CinematicFilterControl({
      value: current, category: 'figure', targetPath: 'games/demo/game/scene/start.txt',
      onChange: value => { current = value; },
    }));
  };
  let nodes = render();
  const selector = nodes.find(node => node['aria-label'] === '电影感滤镜');
  assert.equal(selector.value, '__custom');
  nodes.find(node => node.type === 'Button' && node.children === '预设管理').onClick();
  nodes = render();
  assert.equal(nodes.find(node => node.type === 'Dialog').open, true);
  assert.deepEqual(JSON.parse(nodes.find(node => node.type === 'Textarea').value), { blur: 3.5 });
  nodes.find(node => node.type === 'Button' && node.children === '关闭').onClick();
  render();
  assert.equal(reloads, 3);
  cleanup();

  const background = filters.cinematicFilterPresets.find(preset => preset.category === 'background');
  assert.ok(render().some(node => node.type === 'option' && node.value === background.id));
  selector.onChange(null, { value: background.id });
  assert.deepEqual(JSON.parse(current), { position: { x: 25 }, ...background.transform });
  selector.onChange(null, { value: '' });
  assert.deepEqual(JSON.parse(current), { position: { x: 25 } });
});

test('a late read cannot undo a saved preset and listeners receive separate copies', async (context) => {
  const url = '/games/demo2/game/cinematic-filter-presets.json';
  const store = filters.projectFilterStore(url);
  const item = { id: 'project-3', name: '三', category: 'both', transform: { blur: 1 } };
  let release;
  const slow = new Promise(resolve => { release = resolve; });
  let first = true;
  context.mock.method(globalThis, 'fetch', async (path, request) => {
    if (request.method === 'POST') return Response.json({ presets: [item] });
    if (first) { first = false; await slow; }
    return Response.json({ version: 1, presets: [] });
  });
  const seen = [];
  store.listeners.add(items => { items[0].transform.blur = 7; });
  store.listeners.add(items => { seen.push(items[0].transform.blur); });
  const late = filters.loadProjectFilters(url);
  await filters.writeProjectFilters('demo2', url, () => [item]);
  release();
  assert.deepEqual(await late, [item]);
  assert.deepEqual(seen, [1]);
  store.listeners.clear();
});
