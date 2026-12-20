import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import { transform } from 'esbuild';

const require = createRequire(import.meta.url);
const { default: SceneParser, SCRIPT_CONFIG } = require('webgal-parser');
const parser = new SceneParser(() => {}, name => name, [], SCRIPT_CONFIG);

async function renderEditor(sentence, index, json = '') {
  const effects = [];
  const events = [];
  const frames = new Map();
  const updates = [];
  const changes = [];
  let nextFrame = 0;
  const React = {
    createElement: (type, props, ...children) => ({ type, props, children: children.flat() }),
    Fragment: 'Fragment',
    memo: component => component,
    useState: initial => [typeof initial === 'function' ? initial() : initial, () => {}],
    useRef: current => ({ current }),
    useMemo: compute => compute(),
    useCallback: callback => callback,
    useEffect: effect => { effects.push(effect); },
  };
  const fields = new URL('../src/pages/editor/GraphicalEditor/utils/effectEditorFields.ts', import.meta.url);
  const fieldsModule = { exports: {} };
  const fieldsCode = await transform(await readFile(fields, 'utf8'), { loader: 'ts', format: 'cjs' });
  vm.runInNewContext(fieldsCode.code, { module: fieldsModule, exports: fieldsModule.exports });
  const t = strings => strings.join('');
  const config = new URL('../src/pages/editor/GraphicalEditor/utils/useEffectEditorConfig.ts', import.meta.url);
  const configModule = { exports: {} };
  const configCode = await transform(await readFile(config, 'utf8'), { loader: 'ts', format: 'cjs' });
  vm.runInNewContext(configCode.code, {
    module: configModule, exports: configModule.exports,
    require: name => name === 'react' ? React : { t },
  });
  const valueModule = { exports: {} };
  const valueCode = await transform(await readFile(new URL('../src/hooks/useValue.ts', import.meta.url), 'utf8'),
    { loader: 'ts', format: 'cjs' });
  vm.runInNewContext(valueCode.code, { module: valueModule, exports: valueModule.exports, require: () => React });
  const modules = {
    react: { ...React, default: React },
    'react-dom': { createPortal: child => child },
    lodash: require('lodash'),
    '@lingui/macro': { t },
    '@/utils/eventBus': { eventBus: { emit: (name, payload) => events.push({ name, payload }) } },
    '@/store/useEditorStore': { default: { use: {
      isUseRealtimeEffect: () => false,
      isWindowAdjustment: () => false,
      updateIsWindowAdjustment: () => () => {},
    } } },
    '@/pages/editor/GraphicalEditor/utils/useEffectEditorConfig': configModule.exports,
    '@/pages/editor/GraphicalEditor/utils/effectEditorFields': fieldsModule.exports,
    '@/pages/editor/GraphicalEditor/utils/rgbToColor': { rgbToColor: () => ({}) },
    '@/pages/editor/TransformableBox/TransformableBox': { default: 'TransformableBox' },
    '@/hooks/useValue': valueModule.exports,
  };
  const source = await readFile(new URL('../src/pages/editor/GraphicalEditor/components/EffectEditor.tsx', import.meta.url), 'utf8');
  const { code } = await transform(source, { loader: 'tsx', format: 'cjs', jsx: 'transform',
    jsxFactory: 'React.createElement', jsxFragment: 'React.Fragment' });
  const module = { exports: {} };
  vm.runInNewContext(code, { module, exports: module.exports,
    document: { getElementById: () => ({}) },
    window: {
      requestAnimationFrame: callback => { frames.set(++nextFrame, callback); return nextFrame; },
      cancelAnimationFrame: id => frames.delete(id),
    },
    require: name => {
      if (name in modules) return { __esModule: true, ...modules[name] };
      return new Proxy({ __esModule: true, default: name }, {
        get: (target, key) => target[key] ?? String(key),
      });
    },
  });
  const tree = module.exports.EffectEditor({
    sentence,
    index,
    json,
    targetPath: 'game/scene/test.txt',
    onChange: value => changes.push(value),
    onUpdate: value => updates.push(JSON.parse(JSON.stringify(value))),
  });
  const renderNodes = node => {
    if (!node || typeof node !== 'object') return [];
    if (typeof node.type === 'function') return renderNodes(node.type(node.props));
    return [node, ...node.children.flatMap(renderNodes)];
  };
  const nodes = renderNodes(tree);
  const cleanups = effects.map(effect => effect());
  return {
    events, nodes, box: nodes.find(node => node.type === 'TransformableBox'), frames, updates, changes,
    renderFrame: () => { for (const [id, callback] of frames) { frames.delete(id); callback(); } },
    close: () => cleanups.forEach(cleanup => cleanup?.()),
  };
}

const scene = `changeFigure:first/config.json
  -left
  -motion=anon/bye01;
第一句;
changeFigure:CH_ruby_petitedevil01/config.json
  -motion=anon/smile01
  -expression=anon/smile01;
setTransform:{"position":{"x":100}}
  -target=fig-center;
最后一句;`;

test('effect editor previews the complete source command after folded multiline rows', async () => {
  const sentences = parser.parse(scene, 'editing', 'test.txt').sentenceList.filter(sentence => !sentence.isLineBreakHolder);
  const ruby = sentences.find(sentence => sentence.content === 'CH_ruby_petitedevil01/config.json');
  const cardIndex = sentences.indexOf(ruby) + 1;
  assert.equal(ruby.endLine + 1, 7);
  assert.notEqual(cardIndex, 7);
  const { events, box } = await renderEditor(ruby, cardIndex);
  assert.equal(events.find(event => event.name === 'editor:pixi-sync-command').payload.lineNumber, 7);
  assert.equal(box.props.sentenceInfo.lineNumber, 7);
  assert.equal(box.props.sentenceInfo.lineSentence.content, ruby.content);
});

test('transform editing also targets source lines rather than folded card positions', async () => {
  const sentences = parser.parse(scene, 'editing', 'test.txt').sentenceList.filter(sentence => !sentence.isLineBreakHolder);
  const sentence = sentences.find(item => item.commandRaw === 'setTransform');
  const { events, box } = await renderEditor(sentence, sentences.indexOf(sentence) + 1);
  assert.equal(events.find(event => event.name === 'editor:pixi-sync-command').payload.lineNumber, 9);
  assert.equal(box.props.sentenceInfo.lineNumber, 9);
});

test('single-line commands retain their preview position', async () => {
  const sentence = parser.parse('changeFigure:single/config.json;', 'editing', 'test.txt').sentenceList[0];
  const { events, box } = await renderEditor(sentence, 1);
  assert.equal(events.find(event => event.name === 'editor:pixi-sync-command').payload.lineNumber, 1);
  assert.equal(box.props.sentenceInfo.lineNumber, 1);
});

test('drag edits preview the latest fields within one frame and flush a queued commit on close', async () => {
  const sentence = parser.parse('setTransform:{"position":{"x":1}};', 'editing', 'test.txt').sentenceList[0];
  const editor = await renderEditor(sentence, 1, '{"position":{"x":1},"shockwaveFilter":3}');
  editor.box.props.onBaselineChange({ position: { x: 1, y: 4 }, brightness: 0.6 });
  editor.box.props.onDragging({ position: { x: 2 } });
  editor.box.props.onDragging({ position: { x: 9 } });
  assert.equal(editor.frames.size, 1);
  assert.deepEqual(editor.updates, []);
  editor.renderFrame();
  assert.deepEqual(editor.updates, [{ position: { x: 9, y: 4 }, brightness: 0.6, shockwaveFilter: 3 }]);

  editor.box.props.onDragging({ position: { x: 12 } });
  editor.box.props.onDragEnd();
  assert.deepEqual(editor.changes, []);
  editor.close();
  assert.deepEqual(editor.changes.map(JSON.parse), [{ position: { x: 12 }, shockwaveFilter: 3 }]);
  assert.equal(editor.frames.size, 0);
  assert.equal(editor.updates.length, 1);
});

test('effect controls preview while editing and apply the color and filter changes through their controls', async () => {
  const sentence = parser.parse('setTransform:{"brightness":1};', 'editing', 'test.txt').sentenceList[0];
  const editor = await renderEditor(sentence, 1, '{"brightness":1,"contrast":1.25,"oldFilm":1}');
  const brightness = editor.nodes.find(node => node.type === 'Input' && node.props.value === '1');
  const contrast = editor.nodes.find(node => node.type === 'Slider' && node.props.value === 1.25);
  const colors = editor.nodes.filter(node => node.type === 'ColorPicker');
  const applyColors = editor.nodes.find(node => node.type === 'Button' && node.children.includes('应用颜色变化'));
  const oldFilm = editor.nodes.find(node => node.type === './WheelDropdown' && node.props.value === '1');

  brightness.props.onChange(null, { value: '0.8' });
  contrast.props.onChange(null, { value: 1.23456 });
  colors[0].props.onChange(null, { r: 10, g: 100, b: 200 });
  colors[1].props.onChange(null, { r: 90, g: 80, b: 70 });
  assert.equal(editor.frames.size, 1);
  assert.deepEqual(editor.changes, []);
  editor.renderFrame();
  assert.deepEqual(editor.updates[0], {
    brightness: 0.8, contrast: 1.235, oldFilm: 1,
    colorRed: 10, colorGreen: 100, colorBlue: 200,
    bevelRed: 90, bevelGreen: 80, bevelBlue: 70,
  });

  applyColors.props.onClick();
  oldFilm.props.onValueChange('0');
  editor.renderFrame();
  editor.close();
  assert.deepEqual(editor.changes.map(JSON.parse), [{ ...editor.updates[0], oldFilm: 0 }]);
  assert.deepEqual(editor.updates[1], { ...editor.updates[0], oldFilm: 0 });
});
