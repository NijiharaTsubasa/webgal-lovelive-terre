import { commandType, type ISentence, type arg } from 'webgal-parser/src/interface/sceneInterface';
import { combineSubmitString } from '@/utils/combineSubmitString';
import { getArgByKey as get } from './getArgByKey';
import {
  changedIdentity,
  indexFigures,
  mergeTransform,
  prefillFigure,
  unreliableFigureRows,
  type QuickFigure,
} from './quickFigureState';
import type { QuickMode } from './quickFigureContext';

type Figures = ReadonlyMap<string, QuickFigure>;
export interface FigureCard {
  mode: QuickMode;
  figures: Figures;
  original: ISentence;
  movement?: ISentence;
}
export interface FigureLine {
  mode?: QuickMode;
}
const positions = ['left', 'left14', 'left13', 'right13', 'right14', 'right'];
const basic = new Set(['id', 'next', 'clear']);
const exitFields = new Set([...basic, 'exitDuration', 'enterDuration', 'duration', 'zIndex']);
const fields = new Set([
  ...basic,
  ...positions,
  'transform',
  'zIndex',
  'duration',
  'ease',
  'blendMode',
  'motion',
  'expression',
  'blink',
  'focus',
  'bounds',
  'enter',
  'exit',
  'enterDuration',
  'exitDuration',
  'animationFlag',
  'eyesOpen',
  'eyesClose',
  'mouthOpen',
  'mouthHalfOpen',
  'mouthClose',
]);
const optionKeys: Record<string, string[]> = {
  blink: ['blinkInterval', 'blinkIntervalRandom', 'openingDuration', 'closingDuration', 'closedDuration'],
  focus: ['x', 'y', 'instant'],
};
const extendedFields = new Set(['walk', 'bfxPose', 'hairColor', 'irisColor', 'colorDuration']);
const animationFields = new Set(['target', 'duration', 'next', 'ease', 'keep']);
const idOf = (s: ISentence) => String(get(s, 'id'));
const isObject = (text: string) => {
  try {
    const value = JSON.parse(text);
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  } catch {
    return false;
  }
};

function patch(s: ISentence, changes: Record<string, arg['value'] | undefined>) {
  const values = new Map(s.args.map((a) => [a.key, a.value]));
  for (const [k, v] of Object.entries(changes)) {
    if (v === '' || v === undefined) values.delete(k);
    else values.set(k, v);
  }
  return { ...s, args: Array.from(values, ([key, value]) => ({ key, value })) };
}

function serialize(s: ISentence) {
  return combineSubmitString(
    s.commandRaw,
    s.content,
    [],
    s.args.map((a) => ({ ...a, fullMode: a.value === false })),
    s.inlineComment,
  );
}

export function writeExit(sentence: ISentence, id: string, next: boolean, explicitNone: boolean) {
  const edited = patch(sentence, { id, next: next || undefined });
  return serialize(explicitNone ? { ...edited, content: 'none' } : edited);
}

function recognize(s: ISentence, figures: Figures, extended: boolean, hint?: QuickMode): QuickMode {
  const id = idOf(s);
  if (hint === 'full' || (!id && hint !== 'enter') || new Set(s.args.map((a) => a.key)).size !== s.args.length)
    return 'full';
  if (!s.content || s.content === 'none' || get(s, 'clear') === true)
    return s.args.every((a) => exitFields.has(a.key)) ? 'exit' : 'full';
  if (s.args.some((a) => !fields.has(a.key) && !(extended && extendedFields.has(a.key)))) return 'full';
  if (['transform', 'blink', 'focus'].some((k) => get(s, k) !== '' && !isObject(String(get(s, k))))) return 'full';
  for (const [key, allowed] of Object.entries(optionKeys)) {
    const value = get(s, key);
    if (value && Object.keys(JSON.parse(String(value))).some((k) => !allowed.includes(k))) return 'full';
  }
  const previous = figures.get(id);
  if (!previous) return 'enter';
  return previous.dynamic ? 'action' : 'full';
}

function simpleMovement(s: ISentence) {
  return s.args.every((a) => animationFields.has(a.key)) &&
    new Set(s.args.map((a) => a.key)).size === s.args.length && isObject(s.content);
}

function movementView(figure: ISentence, movement: ISentence) {
  const view = patch(figure, {
    transform: movement.content,
    duration: get(movement, 'duration'),
    ease: get(movement, 'ease'),
    keep: get(movement, 'keep'),
    next: get(movement, 'next'),
  });
  return { ...view, endLine: movement.endLine };
}

export function groupFigures(source: ISentence[], lines: FigureLine[], extended: boolean) {
  const states = indexFigures(source);
  const uncertain = unreliableFigureRows(source);
  const cards = new Map<number, FigureCard>();
  const rows: ISentence[] = [];
  const choices = (index: number) => new Map([...states[index]].filter(([, figure]) => !figure.slot));
  for (let i = 0; i < source.length; i++) {
    const original = source[i];
    if (original.command === commandType.setTransform && !uncertain.has(i) &&
        lines[original.startLine]?.mode !== 'full') {
      const target = String(get(original, 'target'));
      const active = states[i].get(target);
      if (active?.dynamic && !active.slot && simpleMovement(original)) {
        // Only the editor sees this figure. The source line is still the movement.
        const figure: ISentence = {
          ...original, command: commandType.changeFigure, commandRaw: 'changeFigure',
          content: active.file, args: actionArgs(active), inlineComment: '',
        };
        cards.set(original.startLine, { original: figure, movement: original, mode: 'action', figures: choices(i) });
        rows.push(movementView(figure, original));
        continue;
      }
    }
    if (original.command !== commandType.changeFigure || uncertain.has(i)) {
      rows.push(original);
      continue;
    }
    const figures = choices(i);
    const card: FigureCard = {
      original,
      figures,
      mode: recognize(original, figures, extended, lines[original.startLine]?.mode),
    };
    cards.set(original.startLine, card);
    const next = source[i + 1];
    if (
      card.mode === 'action' &&
      next?.command === commandType.setTransform &&
      next.startLine === original.endLine + 1 &&
      get(original, 'next') === true &&
      String(get(next, 'target')) === idOf(original) &&
      lines[next.startLine]?.mode !== 'full'
    ) {
      if (simpleMovement(next)) {
        card.movement = next;
        rows.push(movementView(original, next));
        i++;
        continue;
      }
      card.mode = 'full';
    }
    rows.push(original);
  }
  function atLine(line: number) {
    const i = source.findIndex((s) => s.startLine >= line);
    const index = i < 0 ? source.length : i;
    return uncertain.has(index) ? undefined : states[index];
  }
  return { rows, cards, atLine };
}

function actionArgs(figure: QuickFigure): arg[] {
  const args: arg[] = [{ key: 'id', value: figure.id }];
  if (figure.position) args.push({ key: figure.position, value: true });
  args.push({ key: 'next', value: true });
  return args;
}

export function newFigureText(mode: Exclude<QuickMode, 'full'>, figures: Figures, placeholder: string) {
  const all = Array.from(figures.values());
  if (mode === 'enter')
    return combineSubmitString(
      'changeFigure',
      placeholder,
      [],
      [
        { key: 'zIndex', value: Math.max(0, ...all.map((f) => f.zIndex)) + 1 },
        { key: 'next', value: true },
      ],
      '',
    );
  const figure = all.find((f) => !f.slot && (mode === 'exit' || f.dynamic));
  if (!figure) return;
  const args = mode === 'exit'
    ? [{ key: 'id', value: figure.id }, { key: 'clear', value: true }, { key: 'next', value: true }]
    : actionArgs(figure);
  return combineSubmitString('changeFigure', mode === 'action' ? figure.file : '', [], args, '');
}

// Keep the start transform on the figure and expose only the destination in a merged card.
export function writeAction(card: FigureCard, view: ISentence, edited: ISentence, raw: (s: ISentence) => string) {
  const { original, movement } = card;
  const id = idOf(edited);
  const previous = card.figures.get(id);
  const changed = (key: string) => get(view, key) !== get(edited, key);
  const replacing =
    edited.content !== original.content || changed('id') || positions.some(changed) || changed('bounds');
  const moved = changed('transform') || changed('duration') || changed('ease') || changed('keep');
  const duration = get(edited, 'duration');
  const effect = String(get(edited, 'transform'));
  const replacement = previous && changedIdentity(previous, edited);
  const keep = get(edited, 'keep');
  const inline = replacement && duration === '' && !keep;
  const next = get(movement ?? original, 'next');
  const start = movement ? get(original, 'transform') : '';
  const keepStart = changed('id') ? '' : start;
  const writeMovement = effect && (moved || replacing ? !inline : !!movement);
  let figure = edited;
  if (movement || moved || replacing) {
    figure = patch(figure, {
      keep: undefined,
      transform: writeMovement ? keepStart : effect || keepStart,
      duration: writeMovement ? (movement ? get(original, 'duration') : '') : duration,
      ease: writeMovement ? (movement ? get(original, 'ease') : '') : get(edited, 'ease'),
      next: writeMovement ? true : next,
    });
  }
  if (previous && (replacing || (writeMovement && !movement))) {
    figure = prefillFigure(previous, figure);
  }
  // Folding a destination back into an entrance must retain unedited axes and effects.
  if (inline && movement && !writeMovement && keepStart && effect) {
    const base = JSON.parse(String(keepStart));
    const target = JSON.parse(effect);
    const merged = mergeTransform(base, target);
    figure = patch(figure, { transform: JSON.stringify(merged) });
  }
  const standalone = movement?.startLine === original.startLine;
  const unchanged =
    !standalone &&
    original.content === figure.content &&
    original.args.length === figure.args.length &&
    original.args.every((a) => get(figure, a.key) === a.value);
  const first = unchanged ? raw(original) : serialize(figure);
  if (!writeMovement) {
    // Keep a stand-alone comment when removing its only animation.
    return movement?.inlineComment ? first + '\n; ' + movement.inlineComment : first;
  }
  const positionOnly = previous && !replacement &&
    figure.args.every(({ key }) => key === 'id' || key === 'next' || positions.includes(key));
  const prefix = positionOnly ? '' : first + '\n';
  const comment = positionOnly ? original.inlineComment : '';
  if (movement && !moved && !changed('id') && !comment) return prefix + raw(movement);
  const anim = patch(movement ?? { ...edited, commandRaw: 'setTransform', args: [], inlineComment: '' }, {
    target: id,
    keep,
    duration,
    ease: get(edited, 'ease'),
    next,
  });
  const inlineComment = [comment, anim.inlineComment].filter(Boolean).join(' / ');
  return prefix + serialize({ ...anim, content: effect, inlineComment });
}
