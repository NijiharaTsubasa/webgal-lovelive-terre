import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const { outputFiles } = await build({
  absWorkingDir: root,
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  stdin: {
    resolveDir: root,
    contents: `
    import SceneParser from 'webgal-parser';
    import { SCRIPT_CONFIG } from 'webgal-parser/src/config/scriptConfig';
    export * from './src/pages/editor/GraphicalEditor/utils/quickFigure';
    const parser = new SceneParser(() => {}, file => file, [], SCRIPT_CONFIG);
    export const parse = text => parser.parse(text, 'test', 'test.txt').sentenceList.filter(s => !s.isLineBreakHolder);
  `,
  },
});
const { parse, groupFigures, newFigureText, writeAction, writeExit } = await import(
  'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64')
);
const entry =
  'changeFigure:a/model.json -id=a -left -blink={"blinkInterval":2} -zIndex=4 -transform={"position":{"x":20,"y":32},"scale":{"x":1.2}} -next;';
const action = 'changeFigure:a/model.json -id=a -left -next; 动作';
const move = 'setTransform:{"position":{"x":240}} -target=a -duration=400; 位移';
const group = (...lines) => groupFigures(parse(lines.join('\n')), [], true);
const arg = (s, k) => s.args.find((a) => a.key === k)?.value;
function edit(lines, changes) {
  const { rows, cards } = group(...lines);
  const view = rows.at(-1);
  const args = new Map(view.args.map((a) => [a.key, a.value]));
  for (const [key, value] of Object.entries(changes)) {
    if (key === 'file') continue;
    if (value === undefined) args.delete(key);
    else args.set(key, value);
  }
  return writeAction(
    cards.get(view.startLine),
    view,
    { ...view, content: changes.file ?? view.content, args: Array.from(args, ([key, value]) => ({ key, value })) },
    (s) => lines.slice(s.startLine, s.endLine + 1).join('\n'),
  );
}

test('exit edits keep existing timing, layer, none and comment', () => {
  for (const extra of ['-exitDuration=220', '-duration=0', '-zIndex=5 -enterDuration=260 -exitDuration=220']) {
    const line = `changeFigure:none -id=a ${extra} -next; 离场`;
    const card = group(entry, line).cards.get(1);
    assert.equal(card.mode, 'exit');
    const text = writeExit(card.original, 'b', false, true);
    assert.equal(text.replace(/\s+/g, ' '), `changeFigure:none -id=b ${extra}; 离场`);
  }
  assert.equal(group(entry, 'changeFigure:none -id=a -custom=value;').cards.get(1).mode, 'full');
});

test('insertion uses the state before that line and forgets a departed role', () => {
  const { atLine, cards } = group(entry, action, 'changeFigure: -id=a -clear -next;', entry);
  assert.deepEqual(
    [...cards.values()].map((c) => c.mode),
    ['enter', 'action', 'exit', 'enter'],
  );
  assert.equal(newFigureText('action', atLine(1), ''), 'changeFigure:a/model.json -id=a -left -next;');
  assert.match(newFigureText('enter', atLine(1), 'file'), /-zIndex=5/);
  assert.equal(newFigureText('exit', atLine(3), ''), undefined);
});

test('only an adjacent simple setTransform in the same execution can join a card', () => {
  assert.equal(group(entry, action, move).rows.length, 2);
  for (const line of [
    move.replace('a -duration', 'b -duration'),
    move.replace(';', ' -parallel;'),
    'setTempAnimation:[{"duration":0},{"position":{"x":3},"duration":500}] -target=a;',
  ]) {
    assert.equal(group(entry, action, line).rows.length, 3);
  }
  assert.equal(group(entry, action.replace(' -next', ''), move).rows.length, 3);
  assert.equal(group(entry, action.replace(';', ' -other=2;')).cards.get(1).mode, 'full');
});

test('cross-sentence movement defaults off and stays on the transform only', () => {
  const kept = move.replace(';', ' -keep -next;');
  assert.equal(group(entry, action, kept).rows.length, 2);
  assert.equal(arg(group(entry, kept).rows[1], 'keep'), true);
  const plain = edit([entry, action], { transform: '{"position":{"x":12}}' });
  assert.doesNotMatch(plain, /-keep/);
  const enabled = edit([entry, move], { keep: true });
  assert.match(enabled, /-keep/);
  assert.doesNotMatch(enabled, /-next/);
  assert.equal(edit([entry, kept], { keep: undefined }), kept.replace(' -keep', ''));
  const pair = parse(edit([entry, kept], { expression: 'anon/smile01', duration: 0 }));
  assert.equal(arg(pair[0], 'keep'), undefined);
  assert.equal(arg(pair[1], 'keep'), true);
  assert.equal(arg(pair[1], 'duration'), 0);
  assert.equal(arg(pair[1], 'next'), true);
  assert.doesNotMatch(edit([entry, kept], { transform: undefined, duration: undefined }), /-keep/);
});

test('editing a pair keeps comments and the final pause, including explicit zero', () => {
  const text = edit([entry, action, move], { duration: 0 });
  assert.equal(text, move.replace('400', '0').replace('位移', '动作 / 位移'));
  const removed = edit([entry, action, move], { transform: undefined, duration: undefined });
  assert.doesNotMatch(removed, /-next|setTransform/);
  assert.match(removed, /动作\n; 位移/);
});

test('same figure movement uses setTransform, replacement without time carries previous effective state', () => {
  const transform = '{"position":{"x":-30}}';
  const pair = parse(edit([entry, action], { transform }));
  assert.equal(pair.length, 1);
  assert.equal(pair[0].commandRaw, 'setTransform');
  assert.equal(arg(pair[0], 'duration'), undefined);
  assert.equal(arg(pair[0], 'next'), true);
  assert.equal(pair[0].content, transform);
  const [replacement] = parse(edit([entry, move, action], { file: 'other/config.json' }));
  assert.deepEqual(JSON.parse(arg(replacement, 'transform')), { position: { x: 240, y: 32 }, scale: { x: 1.2 } });
  assert.equal(arg(replacement, 'zIndex'), 4);
  assert.equal(arg(replacement, 'blink'), '{"blinkInterval":2}');
});

test('standalone movement reopens as an action and survives adding and removing an expression', () => {
  const { rows, cards } = group(entry, move);
  assert.equal(cards.get(1).mode, 'action');
  assert.equal(rows[1].content, 'a/model.json');
  assert.equal(arg(rows[1], 'left'), true);
  assert.equal(arg(rows[1], 'next'), undefined);
  const added = edit([entry, move], { expression: 'anon/smile01' });
  const [figure, animation] = added.split('\n');
  assert.match(figure, /^changeFigure:a\/model.json .*?-expression=anon\/smile01/);
  assert.equal(arg(parse(figure)[0], 'next'), true);
  assert.equal(animation, move);
  assert.equal(edit([entry, figure, animation], { expression: undefined }), move);
  assert.equal(edit([entry, move], { duration: 0 }), move.replace('400', '0'));
  assert.match(edit([entry, move], { transform: undefined, duration: undefined }), /^changeFigure:.*-left;[\s\S]*位移/);
  for (const changes of [{ zIndex: 3 }, { motion: 'anon/idle01' }, { left: undefined }, { file: 'other/config.json' }]) {
    assert.deepEqual(parse(edit([entry, move], changes)).map(s => s.commandRaw), ['changeFigure', 'setTransform']);
  }
});

test('unrelated transforms remain in the standard editor', () => {
  for (const lines of [[move], [entry.replace('a/model.json', 'a.png'), move],
    [entry, 'changeFigure:none -id=a;', move], [entry, move.replace('target=a', 'target=stage')],
    [entry, move.replace(';', ' -parallel;')], [entry, move.replace('setTransform', 'setTempAnimation')]]) {
    assert.equal(group(...lines).cards.has(lines.length - 1), false);
  }
  assert.equal(groupFigures(parse(entry + '\n' + move), [{}, {mode:'full'}], true).cards.has(1), false);
});

test('changing outfit then entering time separates start and destination, clearing time folds back', () => {
  const other = 'changeFigure:b/model.json -left -id=a -transform={"position":{"x":370}} -next;';
  const pair = parse(edit([entry, other], { duration: 0 }));
  assert.equal(JSON.parse(arg(pair[0], 'transform')).position.x, 20);
  assert.equal(JSON.parse(pair[1].content).position.x, 370);
  assert.equal(arg(pair[1], 'duration'), 0);
  const folded = parse(edit([entry, entry.replace('a/model', 'b/model'), move], { duration: undefined }));
  assert.deepEqual(JSON.parse(arg(folded[0], 'transform')), { position: { x: 240, y: 32 }, scale: { x: 1.2 } });
});
