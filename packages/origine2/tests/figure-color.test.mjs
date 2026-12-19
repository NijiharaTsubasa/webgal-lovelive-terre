import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const require = createRequire(import.meta.url);
const { default: SceneParser, SCRIPT_CONFIG } = require('webgal-parser');
const parser = new SceneParser(() => {}, name => name, [], SCRIPT_CONFIG);
const parse = line => parser.parse(line, 'test.txt').sentenceList[0];
const args = sentence => Object.fromEntries(sentence.args.map(({ key, value }) => [key, value]));
const { outputFiles: [{ text }] } = await build({
  absWorkingDir: fileURLToPath(new URL('..', import.meta.url)),
  entryPoints: ['src/pages/editor/GraphicalEditor/utils/sceneMotionEditor.ts'],
  platform: 'node', format: 'esm', bundle: true, write: false,
});
const { readColorDraft, colorSentence, colorPreview } = await import(`data:text/javascript;base64,${Buffer.from(text).toString('base64')}`);

test('editing an iris gradient preserves a dynamic hair selection, other effects, and the shared duration', () => {
  const sentence = parse('changeFigure:角色.jsonl -id=live -left -hairColor=flow,aurora,6,75,240@0.sig.3.4~2.alt.8' +
    ' -irisColor=#ef0fa1 -skinColor=grad,#010203,#c0ffee -clothColor=rgb,4,78,all' +
    ' -colorDuration=1300 -eyeLight=dim -eyeBeam=#11bbcc,0,14,2900,0,0,0 -eyeDuration=420; 现有立绘');
  const draft = readColorDraft(sentence);
  assert.equal(draft.hairColor.mode, 'unsupported');
  assert.equal(colorPreview(draft).hairColor, args(sentence).hairColor);
  draft.irisColor = {
    ...draft.irisColor, raw: undefined, gradient: true, gradientAngle: 17.5,
    stops: ['#001122', '#223344', '#445566', '#667788', '#8899aa'],
  };
  const output = parse(colorSentence(draft, sentence.content, sentence));
  assert.deepEqual(args(output), { ...args(sentence), irisColor: 'grad,17.5,#001122,#223344,#445566,#667788,#8899aa' });
  assert.equal(output.inlineComment.trim(), '现有立绘');
  assert.deepEqual(readColorDraft(output).irisColor.stops, draft.irisColor.stops);
});

test('a two-stop hair gradient retains sparse model-slot selections and leaves a dynamic iris untouched', () => {
  const sentence = parse('changeFigure:portrait.wmdl -hairColor=grad,#ffddaa,#334455@0.sig.3~2.alt.8.10' +
    ' -irisColor=rgb,4,70,all;');
  const draft = readColorDraft(sentence);
  assert.equal(draft.hairColor.gradientAngle, 180);
  assert.equal(draft.irisColor.mode, 'unsupported');
  draft.hairColor = { ...draft.hairColor, raw: undefined, stops: ['#99aaee', '#261946'] };
  const output = parse(colorSentence(draft, sentence.content, sentence));
  assert.deepEqual(args(output), { ...args(sentence), hairColor: 'grad,#99aaee,#261946@0.sig.3~2.alt.8.10' });
});

test('changes to the shared duration still apply to skin and clothing color alone', () => {
  const sentence = parse('changeFigure:portrait.jsonl -skinColor=#ddffaa -clothColor=off -colorDuration=500;');
  const draft = { ...readColorDraft(sentence), colorDuration: 900, durationEdited: true };
  assert.deepEqual(colorPreview(draft), {
    hairColor: 'inherit', irisColor: 'inherit', skinColor: '#ddffaa', clothColor: null, colorDuration: 900,
  });
  assert.deepEqual(args(parse(colorSentence(draft, sentence.content, sentence))), { ...args(sentence), colorDuration: 900 });
});
