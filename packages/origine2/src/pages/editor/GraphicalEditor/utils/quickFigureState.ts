import type { Transform } from '@webgal/editor-preview-protocol';
import { commandType, type ISentence } from 'webgal-parser/src/interface/sceneInterface';
import { getArgByKey } from './getArgByKey';

export interface QuickFigure {
  id: string;
  file: string;
  dynamic: boolean;
  position: string;
  zIndex: number;
  slot?: boolean;
  transform?: Transform;
  blink?: string;
  focus?: string;
  bounds?: string;
  blendMode?: string;
}

const positions = ['center', 'left', 'right', 'left13', 'right13', 'left14', 'right14'];

function flag(sentence: ISentence, key: string) {
  const value = getArgByKey(sentence, key);
  if (typeof value === 'number') return value !== 0;
  return value === true || (typeof value === 'string' && value.trim().toLowerCase() === 'true');
}

function positionOf(sentence: ISentence) {
  const position = positions.find((key) => flag(sentence, key));
  return position === 'center' ? '' : position ?? '';
}

function boundsOf(raw: string) {
  const values = raw.split(',').map(Number);
  return values.length === 4 && values.every((value) => !Number.isNaN(value)) ? values.join(',') : '0,0,0,0';
}

function dynamicFile(file: string) {
  const [path] = file.split(/[?#]/);
  return /\.(json|jsonl|wmdl)$/i.test(path) && !/[?&]type=spine(?:[&#]|$)/i.test(file);
}

function parseJson(source: string): unknown {
  try {
    return JSON.parse(source, (_key, value) => (value === null ? undefined : value));
  } catch {
    return undefined;
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function mergeTransform(base: Transform | undefined, patch: Transform): Transform {
  return {
    ...base,
    ...patch,
    ...(base?.position || patch.position ? { position: { ...base?.position, ...patch.position } } : {}),
    ...(base?.scale || patch.scale ? { scale: { ...base?.scale, ...patch.scale } } : {}),
  };
}

function transformFrame(value: unknown): Transform | undefined {
  if (!isObject(value)) return;
  const { duration, ease, position, scale, ...effects } = value;
  return {
    ...effects,
    ...(isObject(position) ? { position } : {}),
    ...(isObject(scale) ? { scale } : {}),
  } as Transform;
}

function resetAnimatedFields(base: Transform | undefined, frames: Transform[]): Transform {
  const authored = frames.reduce<Transform>(mergeTransform, {});
  const { position, scale, ...effects } = base ?? {};
  const remaining = Object.fromEntries(Object.entries(effects).filter(([key]) => !Object.hasOwn(authored, key)));
  return {
    ...remaining,
    ...(position
      ? {
          position: Object.fromEntries(
            Object.entries(position).filter(([axis]) => !Object.hasOwn(authored.position ?? {}, axis)),
          ),
        }
      : {}),
    ...(scale
      ? {
          scale: Object.fromEntries(
            Object.entries(scale).filter(([axis]) => !Object.hasOwn(authored.scale ?? {}, axis)),
          ),
        }
      : {}),
  };
}

function animationState(sentence: ISentence, transform: Transform | undefined) {
  const frames =
    sentence.command === commandType.setTransform ? [parseJson(sentence.content || '{}')] : parseJson(sentence.content);
  if (!Array.isArray(frames)) return transform;
  const lastFrame = transformFrame(frames.at(-1));
  if (!lastFrame) return transform;
  if (!flag(sentence, 'writeDefault')) return mergeTransform(transform, lastFrame);
  if (!flag(sentence, 'parallel') && !flag(sentence, 'ignoreDefault')) return lastFrame;
  const authoredFrames = frames.map(transformFrame).filter((frame): frame is Transform => !!frame);
  return mergeTransform(resetAnimatedFields(transform, authoredFrames), lastFrame);
}

function figureSetting(sentence: ISentence, key: 'blink' | 'focus', previous: string | undefined, replaced: boolean) {
  const parsed = parseJson(String(getArgByKey(sentence, key)));
  if (!isObject(parsed)) return replaced ? undefined : previous;
  const oldSettings = previous ? JSON.parse(previous) : undefined;
  return JSON.stringify({ ...oldSettings, ...parsed });
}

function isTransformCommand(sentence: ISentence) {
  return sentence.command === commandType.setTransform || sentence.command === commandType.setTempAnimation;
}

function isRemoval(sentence: ISentence) {
  return !sentence.content || sentence.content === 'none' || flag(sentence, 'clear');
}

export function changedIdentity(previous: QuickFigure, sentence: ISentence): boolean {
  const bounds = String(getArgByKey(sentence, 'bounds'));
  return (
    previous.file !== sentence.content ||
    previous.position !== positionOf(sentence) ||
    (!!bounds && boundsOf(bounds) !== boundsOf(previous.bounds ?? ''))
  );
}

function figureState(id: string, slot: boolean, sentence: ISentence, previous: QuickFigure | undefined): QuickFigure {
  const replaced = !previous || changedIdentity(previous, sentence);
  const layer = sentence.args.find((arg) => arg.key === 'zIndex')?.value;
  const zIndex = layer === undefined ? -1 : Number(layer);
  const bounds = String(getArgByKey(sentence, 'bounds'));
  const authoredBounds = boundsOf(bounds);
  const blendMode = String(getArgByKey(sentence, 'blendMode'));
  return {
    id,
    file: sentence.content,
    dynamic: dynamicFile(sentence.content),
    position: positionOf(sentence),
    zIndex: zIndex >= 0 ? zIndex : replaced ? 0 : previous.zIndex,
    slot,
    // MyGO stores the inline transform as an entrance animation. Only a new
    // stage object runs it. Changes to an existing object's effect use setTransform.
    transform: replaced ? transformFrame(parseJson(String(getArgByKey(sentence, 'transform')))) : previous.transform,
    blink: figureSetting(sentence, 'blink', previous?.blink, replaced),
    focus: figureSetting(sentence, 'focus', previous?.focus, replaced),
    bounds: authoredBounds !== '0,0,0,0' ? bounds : replaced ? undefined : previous.bounds,
    blendMode: blendMode || (replaced ? undefined : previous.blendMode),
  };
}

/** Every map describes the state before its sentence. The last map is the insertion point at EOF. */
export function indexFigures(sentences: ISentence[]): ReadonlyMap<string, QuickFigure>[] {
  let figures: ReadonlyMap<string, QuickFigure> = new Map();
  const rows = sentences.map((sentence) => {
    const previous = figures;
    if (sentence.isLineBreakHolder || String(getArgByKey(sentence, 'when')) === 'false') return previous;
    if (sentence.command === commandType.changeFigure) {
      const explicitId = String(getArgByKey(sentence, 'id'));
      const id = explicitId || `fig-${positionOf(sentence) || 'center'}`;
      const next = new Map(previous);
      if (isRemoval(sentence)) next.delete(id);
      else next.set(id, figureState(id, !explicitId, sentence, previous.get(id)));
      figures = next;
    } else if (isTransformCommand(sentence)) {
      const id = String(getArgByKey(sentence, 'target'));
      const figure = previous.get(id);
      if (figure) {
        const transform = animationState(sentence, figure.transform);
        if (transform !== figure.transform) figures = new Map(previous).set(id, { ...figure, transform });
      }
    }
    return previous;
  });
  return [...rows, figures];
}

/** Positions where a linear scan alone cannot determine the on-stage figures. */
export function unreliableFigureRows(sentences: ISentence[]): ReadonlySet<number> {
  const labels = new Map<string, number>();
  sentences.forEach((sentence, index) => {
    if (sentence.command === commandType.label) labels.set(sentence.content, index);
  });
  let first = sentences.length + 1;
  sentences.forEach((sentence, index) => {
    const when = String(getArgByKey(sentence, 'when'));
    if (sentence.isLineBreakHolder || when === 'false') return;
    const variable = /(?<!\\)\{[^{}]+\}/;
    if (sentence.command === commandType.changeFigure || isTransformCommand(sentence)) {
      if (when && when !== 'true') first = Math.min(first, index + 1);
      const key = sentence.command === commandType.changeFigure ? 'id' : 'target';
      if (
        variable.test(String(getArgByKey(sentence, key))) ||
        (sentence.command === commandType.changeFigure && variable.test(sentence.content))
      ) {
        first = Math.min(first, index);
      }
    }
    const { command, content } = sentence;
    if (command === commandType.jumpLabel || command === commandType.if) {
      const target = command === commandType.if ? String(getArgByKey(sentence, 'label')) : content;
      if (variable.test(target)) first = 0;
      else if (labels.has(target)) first = Math.min(first, index + 1, labels.get(target)!);
    }
    if (command === commandType.choose || command === commandType.chooseLabel) {
      first = Math.min(first, index + 1);
      for (const choice of content.split(/(?<!\\)\|/)) {
        const [firstPart, option] = choice.trim().split('->');
        const target = (option ?? firstPart).split(/(?<!\\):/)[1] ?? '';
        if (variable.test(target)) first = 0;
        else if (labels.has(target)) first = Math.min(first, labels.get(target)!);
      }
    }
    if (
      command === commandType.changeScene ||
      command === commandType.callScene ||
      command === commandType.end ||
      command === commandType.return
    ) {
      first = Math.min(first, index + 1);
    }
  });
  const rows = new Set<number>();
  for (let index = first; index <= sentences.length; index++) rows.add(index);
  return rows;
}

/** Preserve effective options when an authored change creates a replacement object. */
export function prefillFigure(previous: QuickFigure, sentence: ISentence): ISentence {
  if (isRemoval(sentence) || !changedIdentity(previous, sentence)) return sentence;
  const args = [...sentence.args];
  const add = (key: string, value: string | number | undefined) => {
    if (value !== undefined && !args.some((arg) => arg.key === key)) args.push({ key, value });
  };
  add('zIndex', previous.zIndex);
  if (dynamicFile(sentence.content)) {
    add('blink', previous.blink);
    add('focus', previous.focus);
    if (sentence.content === previous.file) add('bounds', previous.bounds);
  }
  add('blendMode', previous.blendMode);
  const transform = args.findIndex((arg) => arg.key === 'transform');
  if (previous.transform && Object.keys(previous.transform).length) {
    if (transform < 0) add('transform', JSON.stringify(previous.transform));
    else {
      const authored = parseJson(String(args[transform].value));
      if (isObject(authored)) {
        args[transform] = {
          key: 'transform',
          value: JSON.stringify(mergeTransform(previous.transform, authored as Transform)),
        };
      }
    }
  }
  return { ...sentence, args };
}
