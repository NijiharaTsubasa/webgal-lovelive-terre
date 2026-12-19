// Beifeng 1.2 native editor. Terre supplies React, script parsing and the preview bridge.
import * as React from 'react';
import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
} from '@fluentui/react-components';
import { t } from '@lingui/macro';
import { commandType } from 'webgal-parser/src/interface/sceneInterface';
import TerreToggle from '@/components/terreToggle/TerreToggle';
import useEditorStore from '@/store/useEditorStore';
import { createId } from '@/utils/createId';
import CommonOptions from '../components/CommonOption';
import { parseScene } from '../parser';
import { getArgByKey } from '../utils/getArgByKey';
import { Menu, MenuItem, MenuList, MenuPopover, MenuTrigger } from '@fluentui/react-components';
import { EditorPreviewClient } from '@/utils/editorPreviewClient';
import { HNL_PRESETS, hnlPortraitStart } from '../utils/lightingPresets';
import './setLighting.css';
function scanLightingJsonEnd(text, start = 0, state) {
  const first = state?.first ?? text[start];
  if (state?.invalid || (first !== '{' && first !== '[' && first !== '"')) return -1;
  const stack = state?.stack || [];
  let quoted = state?.quoted ?? first === '"';
  let escaped = state?.escaped || false;
  const begin = state?.first === undefined ? start + (quoted ? 1 : 0) : start;
  for (let index = begin; index < text.length; index += 1) {
    const character = text[index];
    if (quoted) {
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === '"') {
        quoted = false;
        if (first === '"' && stack.length === 0) return index + 1;
      }
      continue;
    }
    if (character === '"') quoted = true;
    else if (character === '{' || character === '[') stack.push(character);
    else if (character === '}' || character === ']') {
      const opening = stack.pop();
      if ((character === '}' && opening !== '{') || (character === ']' && opening !== '[')) {
        if (state) state.invalid = true;
        return -1;
      }
      if (stack.length === 0) return index + 1;
    }
  }
  if (state) Object.assign(state, { first, stack, quoted, escaped });
  return -1;
}
function splitLightingComment(text) {
  let escaped = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (character === '\\') {
      escaped = true;
      continue;
    }
    if (character === ';') return [text.slice(0, index), text.slice(index + 1)];
  }
  return [text, ''];
}
function defaultLightingArgsParser(raw) {
  return raw
    .split(/\s+-/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const equal = part.indexOf('=');
      const key = (equal < 0 ? part : part.slice(0, equal)).replace(/^-/, '').trim();
      const value = equal < 0 ? true : part.slice(equal + 1).trim();
      return { key, value: value === 'true' ? true : value === 'false' ? false : value };
    });
}
function parseSetLightingSentence(raw, options = {}) {
  const match = /^\s*setLighting\s*:/.exec(raw);
  if (!match) return null;
  const commandId = options.commandId === undefined ? 9001 : options.commandId;
  const lineNumber = options.lineNumber === undefined ? 0 : options.lineNumber;
  const body = raw.slice(match[0].length).trimStart();
  const jsonEnd = scanLightingJsonEnd(body);
  let content;
  let remainder;
  let inlineComment;
  if (jsonEnd >= 0) {
    content = body.slice(0, jsonEnd).trim();
    [remainder, inlineComment] = splitLightingComment(body.slice(jsonEnd));
    // Retain invalid trailing text so the executor rejects it instead of hiding it.
    if (remainder.trim() && !remainder.trimStart().startsWith('-')) {
      content += remainder;
      remainder = '';
    }
  } else {
    content = body.trim();
    remainder = '';
    inlineComment = '';
  }
  // Match native sentence semantics: only an explicit -next continues execution.
  const args = [];
  const argsParser = options.parseArgs || defaultLightingArgsParser;
  if (remainder.trim()) args.push(...argsParser(remainder, options.assetSetter));
  return {
    command: commandId,
    commandRaw: 'setLighting',
    content,
    args,
    sentenceAssets: [],
    subScene: [],
    inlineComment: inlineComment.trim(),
    startLine: lineNumber,
    endLine: lineNumber,
    isLineBreakHolder: false,
  };
}
function validateLightingAnimation(config) {
  const a = config.animation;
  if (a === undefined) return;
  if (!a || typeof a !== 'object' || Array.isArray(a) || !['off', 'once', 'loop', 'pingpong'].includes(a.mode))
    throw new Error('Invalid lighting animation mode');
  const frames = a.frames || [];
  if (!Array.isArray(frames) || frames.length > 64 || (a.mode !== 'off' && frames.length < 2))
    throw new Error('Lighting animation needs 2 to 64 keyframes');
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    if (
      !f ||
      typeof f !== 'object' ||
      !Number.isFinite(f.at) ||
      f.at < 0 ||
      f.at > 1 ||
      (i > 0 && f.at <= frames[i - 1].at)
    )
      throw new Error('Lighting keyframe times must increase from 0 to 1');
    if (!Array.isArray(f.lights) || f.lights.length > 32)
      throw new Error('Each lighting keyframe supports at most 32 lights');
  }
}
const HNL_DEFAULT = {
  version: 2,
  id: '',
  enabled: true,
  ambient: 0.9,
  temperature: 0,
  transition: 800,
  enter: { enabled: true, duration: 800 },
  exit: { enabled: true, duration: 500 },
  quality: 'high',
  targets: { figures: 'all', background: false, shadowOnBackground: false },
  lights: [
    {
      id: 'key',
      enabled: true,
      type: 'point',
      x: 0.25,
      y: 0.15,
      z: 1,
      color: '#ffecd5',
      intensity: 0.075,
      radius: 1.05,
      angle: 45,
      direction: 90,
      cone: 65,
      backlight: false,
      rim: 0.25,
      rayZIndex: 1.8,
      portrait: 0,
      chamferGlow: 0,
      chamferWidth: 6,
      chamferBlur: 1.5,
      rays: 0,
      rayAperture: 0.32,
      softness: 18,
      depth: 0.16,
      shadow: 0.55,
      areaAspect: 1.8,
      shadowMode: 'follow',
      shadowLink: true,
      shadowDirection: 35,
      shadowDistance: 0.18,
      shadowScale: 1,
      shadowColor: '#192131',
      shadowProjection: 'wall',
      shadowGroundLength: 1.2,
      shadowGroundFlatten: 0.28,
      shadowGroundDirection: 325,
      windowBars: 3,
      windowOpen: 0.65,
      gobo: 'none',
      goboScale: 1,
      goboStrength: 0.85,
      rayMode: 'legacy',
      rayDensity: 0.8,
      rayLength: 1.8,
      rayPhase: 0.4,
      rayContact: 0.15,
      rayParallel: 2.4,
      rayAirStart: 0.15,
      raySurface: 0.9,
      rayAimX: 0.52,
      rayAimY: 0.5,
      rayNoise: 0.25,
      rayVeil: 0.08,
      rayPattern: 0.9,
      rayFrequency: 12,
      rayContrast: 1.2,
      rayWidth: 0.55,
      raySoft: 0.005,
      goboX: 0,
      goboY: 0,
      goboAngle: 0,
      goboSoft: 1.5,
    },
  ],
};
const HNL_LIMITS = {
  portrait: [0, 2],
  rayZIndex: [0, 1000],
  chamferGlow: [0, 4],
  chamferWidth: [0, 64],
  chamferBlur: [0, 8],
  rayDensity: [0, 20],
  rayLength: [0.1, 20],
  rayPhase: [0, 0.85],
  rayContact: [0, 1],
  rayParallel: [0, 40],
  rayAirStart: [0, 20],
  raySurface: [0, 20],
  rayAimX: [-4, 5],
  rayAimY: [-4, 5],
  rayNoise: [0, 1],
  rayVeil: [0, 1],
  rayPattern: [0, 1],
  rayFrequency: [2, 200],
  rayContrast: [0.2, 20],
  rayWidth: [0.1, 0.9],
  raySoft: [0, 1],
  goboX: [-4, 4],
  goboY: [-4, 4],
  goboAngle: [-36000, 36000],
  goboSoft: [0, 30],
  rayAperture: [0.005, 64],
  goboScale: [0.05, 20],
  goboStrength: [0, 1],
  windowBars: [1, 48],
  windowOpen: [0.1, 0.95],
  areaAspect: [0.2, 32],
  shadowDirection: [-36000, 36000],
  shadowDistance: [0, 12],
  shadowScale: [0.1, 16],
  shadowGroundLength: [0.05, 16],
  shadowGroundFlatten: [0.02, 1],
  shadowGroundDirection: [-36000, 36000],
  intensity: [-200, 200],
  radius: [0.005, 80],
  x: [-4, 5],
  y: [-4, 5],
  z: [-20, 20],
  angle: [-89, 89],
  direction: [-36000, 36000],
  cone: [1, 179],
  rim: [-16, 16],
  shadow: [0, 16],
  softness: [0, 1200],
  depth: [-0.5, 16],
  wrap: [0, 4],
  rays: [0, 20],
  ambient: [-16, 32],
  temperature: [-16, 16],
  strength: [-40, 40],
};
const HNL_BEAM_MODES = [
    ['legacy', '原有光束 · 保持旧效果'],
    ['sun', '斜射阳光 · 随光源定位'],
    ['radial', '后向点光 · 放射光束'],
    ['parallel', '太阳 · 平行光束'],
    ['spot', '手电筒 · 聚光锥'],
    ['projector', '投影灯 · 矩形切光'],
    ['street', '路灯 · 双翼配光近似'],
    ['soft', '柔光面 · 宽光束'],
  ],
  HNL_GOBO_CHOICES = [
    ['none', '无 · 只用人物遮挡'],
    ['foliage', '原有树冠'],
    ['blinds', '原有百叶'],
    ['lattice', '原有窗格'],
    ['diamond', '原有菱格'],
    ['dots', '原有圆孔'],
    ['canopyFine', '精细树冠'],
    ['bamboo', '疏竹叶影'],
    ['windowFine', '高窗九宫'],
    ['blindsFine', '细百叶'],
    ['cloud', '柔软云隙'],
  ];
const HNL_BEAM_FIELDS = [
  ['散射强度（%）', 'rays', 0, 600, 1, 100],
  ['空气密度', 'rayDensity', 0, 4, 0.01],
  ['光束离身距离', 'rayContact', 0, 1, 0.01],
  ['阳光平行程度', 'rayParallel', 0, 8, 0.1],
  ['照向 X（%）', 'rayAimX', -100, 200, 0.1, 100],
  ['照向 Y（%）', 'rayAimY', -100, 200, 0.1, 100],
  ['人物定向受光', 'raySurface', 0, 2, 0.01],
  ['空气长度', 'rayLength', 0.1, 3.8, 0.01],
  ['前向散射', 'rayPhase', 0, 0.85, 0.01],
  ['人物前方无雾距离', 'rayAirStart', 0, 1, 0.01],
  ['人物前方雾光', 'rayVeil', 0, 1, 0.01],
  ['光束分布强度', 'rayPattern', 0, 1, 0.01],
  ['光束疏密', 'rayFrequency', 2, 50, 1],
  ['光束明暗对比', 'rayContrast', 0.2, 4, 0.05],
  ['亮束占比', 'rayWidth', 0.1, 0.9, 0.01],
  ['雾层起伏', 'rayNoise', 0, 1, 0.01],
  ['光源半影尺寸', 'raySoft', 0, 0.15, 0.001],
  ['投影水平偏移', 'goboX', -1, 1, 0.01],
  ['投影垂直偏移', 'goboY', -1, 1, 0.01],
  ['投影图案旋转（°）', 'goboAngle', -180, 180, 1],
  ['投影图案柔化', 'goboSoft', 0, 6, 0.1],
];
const hnlClone = (v) => JSON.parse(JSON.stringify(v));
function hnlRuntime() {
  try {
    return document.getElementById('gamePreviewIframe')?.contentWindow?.HermesLighting;
  } catch (_) {
    return null;
  }
}
function hnlVersionReady(api) {
  if (!api?.version) return true;
  const v = api.version.split('.').map(Number),
    min = [2, 12, 1];
  for (let i = 0; i < 3; i++) {
    if ((v[i] || 0) !== min[i]) return (v[i] || 0) > min[i];
  }
  return true;
}
function hnlSamplePose(c, time, playback = false) {
  const a = c.animation || { mode: 'off' };
  if (a.mode === 'off') return { ...hnlClone(c), animation: { ...a, mode: 'off' } };
  const n = {
      ...c,
      animation: { ...a, mode: playback || (a.mode === 'loop' && time > a.duration) ? a.mode : 'once' },
    },
    api = hnlRuntime();
  if (api?.sampleAnimation && hnlVersionReady(api)) return api.sampleAnimation(n, time);
  const frames = a.frames || [],
    f = frames.reduce(
      (best, f) => (Math.abs(f.at - time / a.duration) < Math.abs((best?.at ?? 0) - time / a.duration) ? f : best),
      frames[0],
    );
  return { ...c, ...hnlClone(f || {}), animation: { ...a, mode: 'off' } };
}
function hnlAngle(v, fallback = 0) {
  const n = Number.isFinite(Number(v)) ? Math.max(-36000, Math.min(36000, Number(v))) : fallback,
    r = ((n % 360) + 360) % 360;
  return r === 0 && n > 0 ? 360 : r;
}
function hnlNormalize(value, withAnimation = true) {
  const api = hnlRuntime();
  if (withAnimation && api?.normalize && hnlVersionReady(api)) return api.normalize(value);
  const c = value && typeof value === 'object' ? value : {},
    n = Object.assign(hnlClone(HNL_DEFAULT), c),
    clamp = (v, lo, hi, fallback) => (Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Number(v))) : fallback);
  const targets = (v) => {
    const t = v && typeof v === 'object' ? v : {},
      figures = Array.isArray(t.figures)
        ? [
            ...new Set(
              t.figures
                .map(String)
                .map((s) => s.trim())
                .filter(Boolean),
            ),
          ]
        : 'all',
      background = t.background === true;
    return { figures, background, shadowOnBackground: background && t.shadowOnBackground === true };
  };
  n.version = 2;
  n.id = typeof c.id === 'string' ? c.id.trim().slice(0, 100) : '';
  n.enabled = c.enabled !== false;
  n.targets = targets(c.targets);
  n.enter = {
    enabled: c.enter?.enabled !== false,
    duration: clamp(c.enter?.duration ?? c.transition ?? 800, 0, 600000, 800),
  };
  n.exit = { enabled: c.exit?.enabled !== false, duration: clamp(c.exit?.duration ?? 500, 0, 600000, 500) };
  n.transition = n.enter.duration;
  n.ambient = clamp(c.ambient ?? 0.9, -16, 32, 0.9);
  n.temperature = clamp(c.temperature ?? 0, -16, 16, 0);
  n.quality = ['high', 'balanced', 'low'].includes(c.quality) ? c.quality : 'high';
  n.strength = clamp(c.strength ?? 1, -40, 40, 1);
  n.lights = (Array.isArray(c.lights) ? c.lights : HNL_DEFAULT.lights).slice(0, 32).map((v, i, list) => {
    let id = v?.id;
    if (!id) {
      id = 'light-' + (i + 1);
      while (list.some((w) => w?.id === id)) id += '-';
    }
    const l = Object.assign(hnlClone(HNL_DEFAULT.lights[0]), v, { id });
    l.rayMode = ['legacy', 'sun', 'radial', 'parallel', 'spot', 'projector', 'street', 'soft'].includes(l.rayMode)
      ? l.rayMode
      : 'legacy';
    l.enabled = l.enabled !== false;
    l.type = ['point', 'directional', 'spot', 'area', 'disk', 'tube', 'window', 'ambient'].includes(l.type)
      ? l.type
      : 'point';
    l.color = /^#[a-f\d]{6}$/i.test(l.color) ? l.color : '#ffd7ac';
    for (const [key, [lo, hi]] of Object.entries(HNL_LIMITS))
      if (!['ambient', 'temperature', 'strength', 'direction'].includes(key))
        if (key !== 'wrap' || v?.wrap !== undefined) l[key] = clamp(l[key], lo, hi, HNL_DEFAULT.lights[0][key]);
    l.direction = hnlAngle(l.direction, 90);
    l.windowBars = Math.round(l.windowBars);
    l.gobo = [
      'foliage',
      'blinds',
      'lattice',
      'diamond',
      'dots',
      'canopyFine',
      'bamboo',
      'windowFine',
      'blindsFine',
      'cloud',
    ].includes(l.gobo)
      ? l.gobo
      : 'none';
    if (v?.rayAperture === undefined) {
      const size = api?.status?.().stageSize,
        aspect = size?.width > 0 && size?.height > 0 ? size.width / size.height : 16 / 9;
      l.rayAperture = clamp(
        2 *
          Math.sqrt(0.085) *
          l.radius *
          (1 + 0.22 * Math.log1p(Math.max(0, Math.abs(l.intensity) - 2))) *
          (0.72 + Math.max(0.35, Math.abs(l.z)) * 0.28) *
          aspect,
        0.005,
        64,
        0.32,
      );
    }
    l.backlight = l.backlight === true;
    l.shadowMode = ['follow', 'manual', 'off'].includes(l.shadowMode) ? l.shadowMode : 'follow';
    l.shadowLink = l.shadowMode === 'follow';
    l.shadowColor = /^#[a-f\d]{6}$/i.test(l.shadowColor || '') ? l.shadowColor : '#192131';
    l.shadowDirection = hnlAngle(l.shadowDirection);
    l.shadowProjection = l.shadowProjection === 'ground' ? 'ground' : 'wall';
    l.shadowGroundDirection = hnlAngle(l.shadowGroundDirection);
    if (v?.targets && typeof v.targets === 'object') l.targets = targets(v.targets);
    else delete l.targets;
    return l;
  });
  if (withAnimation) {
    const a = c.animation || {},
      frames = (Array.isArray(a.frames) ? a.frames : [])
        .slice(0, 64)
        .map((f) => {
          const p = hnlNormalize({ ...n, ...f, animation: undefined }, false);
          return { at: clamp(f?.at, 0, 1, 0), ambient: p.ambient, temperature: p.temperature, lights: p.lights };
        })
        .sort((a, b) => a.at - b.at)
        .filter((f, i, list) => !i || f.at !== list[i - 1].at);
    if (frames.length && frames[0].at !== 0)
      frames.unshift({ at: 0, ambient: n.ambient, temperature: n.temperature, lights: hnlClone(n.lights) });
    if (frames.length && frames.at(-1).at !== 1) frames.push({ ...hnlClone(frames.at(-1)), at: 1 });
    while (frames.length > 64) frames.splice(frames.length - 2, 1);
    n.animation = {
      mode: ['once', 'loop', 'pingpong'].includes(a.mode) && frames.length >= 2 ? a.mode : 'off',
      duration: clamp(a.duration ?? 6000, 100, 3600000, 6000),
      easing: a.easing === 'linear' ? 'linear' : 'smooth',
      loopTransition: clamp(a.loopTransition ?? 0, 0, 3600000, 0),
      frames,
    };
  } else delete n.animation;
  return n;
}
function hnlDecode(text) {
  let c = JSON.parse(text);
  if (typeof c === 'string') c = JSON.parse(c);
  if (
    !c ||
    typeof c !== 'object' ||
    Array.isArray(c) ||
    (c.lights !== undefined && (!Array.isArray(c.lights) || c.lights.length > 32))
  )
    throw Error('灯光配置应为对象。lights 可省略，填写时须为数组且最多 32 盏灯。');
  if (typeof validateLightingAnimation === 'function') validateLightingAnimation(c);
  return hnlNormalize(c);
}
function hnlCommand(config, sentence) {
  const args = (sentence?.args || []).filter((a, i, list) => list.findIndex((b) => b.key === a.key) === i);
  return (
    'setLighting:' +
    JSON.stringify(hnlNormalize(config)) +
    args.map((a) => (a.value === true ? ' -' + a.key : ' -' + a.key + '=' + String(a.value))).join('') +
    ';' +
    (sentence?.inlineComment || '')
  );
}
function hnlPresetAnimation(p, lights) {
  if (!p.motion) return { mode: 'off', duration: 6000, easing: 'smooth', loopTransition: 0, frames: [] };
  const m = p.motion,
    frames = m.states.map((s, i) => ({
      at: s.at ?? i / (m.states.length - 1),
      ambient: s.ambient ?? p.ambient,
      temperature: s.temperature ?? p.temperature,
      lights: lights.map((l, j) => ({ ...hnlClone(l), ...(s.changes?.[j] || {}) })),
    }));
  if (m.mode === 'loop') frames[frames.length - 1] = { ...hnlClone(frames[0]), at: 1 };
  return { mode: m.mode, duration: m.duration, easing: m.easing || 'smooth', loopTransition: 0, frames };
}
function HnlNumericField(p) {
  const h = React.createElement,
    [text, setText] = React.useState(String(p.value)),
    editing = React.useRef(false),
    lo = p.hardMin ?? p.min,
    hi = p.hardMax ?? p.max,
    outside = p.value < p.min || p.value > p.max,
    hint = '滑杆推荐 ' + p.min + '～' + p.max + '；数值可输入 ' + lo + '～' + hi;
  React.useEffect(() => {
    if (!editing.current) setText(String(p.value));
  }, [p.value]);
  const finish = () => {
    editing.current = false;
    const n = text.trim() === '' ? p.value : Number(text);
    if (Number.isFinite(n)) {
      const v = Math.max(lo, Math.min(hi, n));
      setText(String(v));
      p.update(v);
      if (p.commitOnBlur) p.commit();
    } else setText(String(p.value));
  };
  return h(
    'label',
    { className: 'hnl-field hnl-number' },
    h('span', null, p.label, outside && h('small', { className: 'hnl-extended-badge', title: hint }, '扩展值')),
    h(
      'div',
      null,
      h('input', {
        type: 'range',
        min: p.min,
        max: p.max,
        step: p.step,
        value: Math.max(p.min, Math.min(p.max, p.value)),
        title: hint,
        'aria-label': p.label + '滑杆',
        onChange: (e) => p.update(e.target.value),
        onPointerDown: () => p.begin?.(),
        onKeyDown: (e) => {
          if (
            !e.repeat &&
            ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.key)
          )
            p.begin?.();
        },
        onPointerCancel: () => p.end?.(),
        onPointerUp: () => {
          p.end?.();
          if (p.commitOnBlur) p.commit();
        },
        onKeyUp: () => {
          p.end?.();
          if (p.commitOnBlur) p.commit();
        },
      }),
      h('input', {
        type: 'number',
        min: lo,
        max: hi,
        step: 'any',
        value: text,
        title: hint,
        'aria-description': hint,
        'aria-label': p.label,
        onFocus: () => {
          editing.current = true;
          p.begin?.();
        },
        onChange: (e) => {
          const v = e.target.value;
          setText(v);
          const n = Number(v);
          if (v !== '' && Number.isFinite(n) && n >= lo && n <= hi) p.update(n);
        },
        onBlur: () => {
          finish();
          p.end?.();
        },
        onKeyDown: (e) => {
          if (e.key === 'Enter') {
            finish();
            p.end?.();
          }
        },
      }),
    ),
  );
}
function HnlColorField(p) {
  const h = React.createElement,
    [text, setText] = React.useState(p.value),
    editing = React.useRef(false);
  React.useEffect(() => {
    if (!editing.current) setText(p.value);
  }, [p.value]);
  const finish = () => {
    editing.current = false;
    if (/^#[a-f\d]{6}$/i.test(text)) {
      p.update(text);
      if (p.commitOnBlur) p.commit();
    } else setText(p.value);
  };
  return h(
    'label',
    { className: 'hnl-field' },
    h('span', null, p.label || '光色'),
    h(
      'div',
      { className: 'hnl-color' },
      h('input', {
        type: 'color',
        value: p.value,
        'aria-label': p.label || '灯光颜色',
        onChange: (e) => {
          setText(e.target.value);
          p.update(e.target.value);
        },
        onBlur: () => {
          if (p.commitOnBlur) p.commit();
        },
      }),
      h('input', {
        type: 'text',
        value: text,
        'aria-label': p.label ? p.label + '色值' : '灯光色值',
        maxLength: 7,
        onFocus: () => {
          editing.current = true;
        },
        onChange: (e) => {
          setText(e.target.value);
          if (/^#[a-f\d]{6}$/i.test(e.target.value)) p.update(e.target.value);
        },
        onBlur: finish,
        onKeyDown: (e) => {
          if (e.key === 'Enter') finish();
        },
      }),
    ),
  );
}
function HnlTextField(p) {
  const h = React.createElement,
    [text, setText] = React.useState(p.value),
    editing = React.useRef(false);
  React.useEffect(() => {
    editing.current = false;
    setText(p.value);
  }, [p.resetKey]);
  React.useEffect(() => {
    if (!editing.current) setText(p.value);
  }, [p.value]);
  const finish = () => {
    editing.current = false;
    const value = p.normalize(text);
    setText(value);
    p.update(value);
    p.commit?.();
  };
  return h('input', {
    type: 'text',
    value: text,
    'aria-label': p.label,
    placeholder: p.placeholder,
    maxLength: p.maxLength,
    onFocus: () => {
      editing.current = true;
    },
    onChange: (e) => setText(e.target.value),
    onBlur: finish,
    onKeyDown: (e) => {
      if (e.key === 'Enter') e.currentTarget.blur();
    },
  });
}
function HermesLightingCard(props) {
  const h = React.createElement,
    initial = () => {
      try {
        return hnlDecode(props.sentence.content);
      } catch (_) {
        return hnlClone(HNL_DEFAULT);
      }
    };
  const [config, setConfig] = React.useState(initial),
    [open, setOpen] = React.useState(false),
    [selectedIndex, setSelected] = React.useState(0),
    [error, setError] = React.useState(''),
    [actors, setActors] = React.useState([]),
    [notice, setNotice] = React.useState(''),
    [preset, setPreset] = React.useState(''),
    [next, setNext] = React.useState(getArgByKey(props.sentence, 'next') === true),
    [keep, setKeep] = React.useState(getArgByKey(props.sentence, 'keep') === true),
    [parallel, setParallel] = React.useState(getArgByKey(props.sentence, 'parallel') === true);
  const isDark = useEditorStore.use.isDarkMode(),
    theme = isDark ? 'dark' : 'light';
  const [frame, setFrame] = React.useState(0),
    [playing, setPlaying] = React.useState(false),
    [scrub, setScrub] = React.useState(0),
    [scrubbed, setScrubbed] = React.useState(false),
    [compare, setCompare] = React.useState(false);
  const [presetCategory, setPresetCategory] = React.useState('全部'),
    [toolTab, setToolTab] = React.useState('light'),
    [editHint, setEditHint] = React.useState(''),
    [canUndo, setCanUndo] = React.useState(false),
    [diagnostic, setDiagnostic] = React.useState('off'),
    [opticsInfo, setOpticsInfo] = React.useState(null);
  const undoStep = React.useRef(null),
    editInfo = React.useRef(''),
    gesture = React.useRef(null),
    mapDrag = React.useRef(null);
  const beginGesture = () => {
    gesture.current = { token: createId() };
  };
  const endGesture = () => {
    gesture.current = null;
    mapDrag.current = null;
  };
  const cRef = React.useRef(config),
    sentenceRef = React.useRef(props.sentence),
    canvasRef = React.useRef(null),
    owner = React.useRef(createId()),
    timer = React.useRef(null),
    pendingPreview = React.useRef(null),
    playStart = React.useRef(0),
    frameRef = React.useRef(frame),
    compareRef = React.useRef(compare);
  frameRef.current = frame;
  compareRef.current = compare;
  const animation = config.animation || {
      mode: 'off',
      duration: 6000,
      easing: 'smooth',
      loopTransition: 0,
      frames: [],
    },
    animated = animation.mode !== 'off',
    previewDuration = animation.duration + (animation.mode === 'loop' ? animation.loopTransition || 0 : 0),
    view =
      animated && (playing || scrubbed)
        ? hnlSamplePose(config, scrub, playing)
        : animated && animation.frames[frame]
        ? { ...config, ...animation.frames[frame] }
        : config,
    selected = Math.min(selectedIndex, Math.max(0, view.lights.length - 1)),
    current = view.lights[selected] || HNL_DEFAULT.lights[0];
  const poseOf = (c) =>
    c.animation?.mode !== 'off' && c.animation?.frames[frameRef.current]
      ? { ...c, ...c.animation.frames[frameRef.current], animation: { mode: 'off' } }
      : { ...c, animation: { mode: 'off' } };
  const clear = () => {
    clearTimeout(timer.current);
    timer.current = null;
    pendingPreview.current = null;
    if (window.__HNL_PREVIEW_OWNER === owner.current) {
      hnlRuntime()?.setDiagnosticView?.('off');
      hnlRuntime()?.clearPreview();
      delete window.__HNL_PREVIEW_OWNER;
    }
  };
  React.useEffect(() => () => clear(), []);
  React.useEffect(() => {
    if (!open) return;
    let target;
    try {
      target = document.getElementById('gamePreviewIframe')?.contentWindow;
    } catch (_) {}
    const sync = (event) => {
      const info = event?.detail?.optics || hnlRuntime()?.status()?.optics;
      if (info) {
        setOpticsInfo(info);
        setDiagnostic(info.view || 'off');
      }
    };
    sync();
    target?.addEventListener?.('hermes-lighting-status', sync);
    return () => target?.removeEventListener?.('hermes-lighting-status', sync);
  }, [open]);
  React.useEffect(() => {
    sentenceRef.current = props.sentence;
    setNext(getArgByKey(props.sentence, 'next') === true);
    setKeep(getArgByKey(props.sentence, 'keep') === true);
    setParallel(getArgByKey(props.sentence, 'parallel') === true);
  }, [props.sentence]);
  React.useEffect(() => {
    clear();
    try {
      const c = hnlDecode(props.sentence.content);
      undoStep.current = null;
      setCanUndo(false);
      setEditHint('');
      setDiagnostic('off');
      cRef.current = c;
      setConfig(c);
      setSelected((i) => Math.min(i, Math.max(0, c.lights.length - 1)));
      setFrame(0);
      frameRef.current = 0;
      setScrub(0);
      setPlaying(false);
      setScrubbed(false);
      setCompare(false);
      compareRef.current = false;
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }, [props.sentence.content]);
  React.useEffect(() => {
    let cancelled = false;
    fetch(props.targetPath, { cache: 'no-store' })
      .then((r) => r.text())
      .then((text) => {
        if (cancelled) return;
        const found = new Map();
        for (const s of parseScene(text).sentenceList) {
          if (s.command !== commandType.changeFigure || !s.content || s.content === 'none') continue;
          const id = getArgByKey(s, 'id'),
            position =
              ['left', 'right', 'left13', 'right13', 'left14', 'right14'].find((k) => getArgByKey(s, k) === true) ||
              'center',
            key = typeof id === 'string' && id.trim() ? id.trim() : 'fig-' + position;
          found.set(key, { id: key, name: s.content.split('/')[0] || s.content });
        }
        try {
          for (const o of document.getElementById('gamePreviewIframe')?.contentWindow?.PIXIapp?.figureObjects || []) {
            if (o.isExiting) continue;
            found.set(o.key, { id: o.key, name: o.sourceUrl.split('/figure/')[1]?.split('/')[0] || o.key });
          }
        } catch (_) {}
        setActors([...found.values()]);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [props.targetPath, open]);
  const settlePreview = (action, message) => {
    try {
      Promise.resolve(action()).then(
        () => setNotice(message),
        (e) => setNotice(e?.message || String(e)),
      );
    } catch (e) {
      setNotice(e?.message || String(e));
    }
  };
  const preview = (c, phase = false, time = null) => {
    pendingPreview.current = { c, phase, time };
    if (timer.current !== null) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      const request = pendingPreview.current;
      pendingPreview.current = null;
      if (!request) return;
      const { c, phase, time } = request,
        api = hnlRuntime();
      if (!api?.status().ready) {
        setNotice('载入原生游戏预览后即可实时调光。');
        return;
      }
      if (compareRef.current) return;
      if (!hnlVersionReady(api)) {
        setNotice('当前预览仍是旧版灯光；保存后刷新编辑器和游戏预览，以使用动态与投影修复。');
        return;
      }
      window.__HNL_PREVIEW_OWNER = owner.current;
      const pose = time === null ? poseOf(c) : hnlSamplePose(c, time);
      settlePreview(
        () => (phase ? api.apply(pose, { persist: false }) : api.preview(pose)),
        '当前时刻已同步到游戏预览',
      );
    }, 35);
  };
  const safePhase = (enabled) => {
    setPlaying(false);
    setScrubbed(false);
    setCompare(false);
    compareRef.current = false;
    clearTimeout(timer.current);
    timer.current = null;
    pendingPreview.current = null;
    const api = hnlRuntime();
    if (!api?.status().ready) {
      setNotice('载入原生游戏预览后即可播放入场与退场。');
      return;
    }
    window.__HNL_PREVIEW_OWNER = owner.current;
    const c = { ...hnlClone(poseOf(cRef.current)), enabled },
      setting = enabled ? c.enter : c.exit;
    settlePreview(
      () => api.apply(c, { persist: false, restart: true, transition: setting.enabled ? setting.duration : 0 }),
      enabled ? '正在预览所选时刻的入场设置' : '正在预览独立退场设置',
    );
  };
  const change = (value, save = false, previewTime = null, historyKey = '', lightId = current.id) => {
    const c = hnlNormalize(value),
      phase = c.enabled !== cRef.current.enabled;
    if (JSON.stringify(c) === JSON.stringify(cRef.current)) {
      if (save) {
        props.onSubmit(hnlCommand(c, sentenceRef.current));
        setNotice('灯光参数已写入当前句子');
      }
      return;
    }
    if (open && historyKey !== '__undo') {
      const now = performance.now(),
        last = undoStep.current,
        key = gesture.current?.token || historyKey;
      if (!last || !key || last.key !== key || (!gesture.current && now - last.at > 500))
        undoStep.current = {
          config: hnlClone(cRef.current),
          time: animated
            ? playing || scrubbed
              ? scrub
              : (animation.frames[frameRef.current]?.at || 0) * animation.duration
            : null,
          selected,
          key,
          at: now,
        };
      else last.at = now;
      setCanUndo(true);
    }
    setEditHint(editInfo.current);
    editInfo.current = '';
    cRef.current = c;
    setConfig(c);
    const lights =
        c.animation.mode !== 'off'
          ? previewTime !== null
            ? hnlSamplePose(c, previewTime).lights
            : c.animation.frames[frameRef.current]?.lights || c.lights
          : c.lights,
      index = lights.findIndex((l) => l.id === lightId);
    setSelected(index >= 0 ? index : Math.min(selected, Math.max(0, lights.length - 1)));
    setPreset('');
    setPlaying(false);
    setScrubbed(previewTime !== null && c.animation?.mode !== 'off');
    if (previewTime !== null) setScrub(previewTime);
    setCompare(false);
    compareRef.current = false;
    preview(c, phase, previewTime);
    if (save) {
      props.onSubmit(hnlCommand(c, sentenceRef.current));
      setNotice('灯光参数已写入当前句子');
    }
  };
  const undoEdit = () => {
    const saved = undoStep.current;
    if (!saved) return;
    undoStep.current = null;
    setCanUndo(false);
    const frames = saved.config.animation.frames;
    let i = 0;
    if (saved.time !== null && frames.length)
      i = frames.reduce(
        (best, f, j) =>
          Math.abs(f.at * saved.config.animation.duration - saved.time) <
          Math.abs(frames[best].at * saved.config.animation.duration - saved.time)
            ? j
            : best,
        0,
      );
    frameRef.current = i;
    setFrame(i);
    const lights = saved.time !== null ? hnlSamplePose(saved.config, saved.time).lights : saved.config.lights;
    setSelected(Math.min(saved.selected, Math.max(0, lights.length - 1)));
    editInfo.current = '已撤销上次参数手势及其自动创建的关键帧';
    change(
      saved.config,
      false,
      saved.time,
      '__undo',
      lights[Math.min(saved.selected, Math.max(0, lights.length - 1))]?.id,
    );
  };
  const save = () => {
    if (!error) {
      props.onSubmit(hnlCommand(cRef.current, sentenceRef.current));
      setNotice('灯光参数已写入当前句子');
    }
  };
  const changeArg = (key, value, setValue) => {
    const sentence = { ...sentenceRef.current, args: sentenceRef.current.args.filter((a) => a.key !== key) };
    if (value) sentence.args.push({ key, value: true });
    sentenceRef.current = sentence;
    setValue(value);
    props.onSubmit(hnlCommand(cRef.current, sentence));
  };
  const editPose = (c, edit) => {
    if (animated && (playing || scrubbed)) {
      const at = Math.max(0, Math.min(1, scrub / c.animation.duration)),
        a = c.animation;
      let created = false;
      let i = a.frames.findIndex((f) => Math.abs(f.at - at) < 0.00001);
      if (i < 0 && a.frames.length < 64) {
        const pose = hnlSamplePose(c, scrub);
        if (pose.lights.length > 32) {
          setNotice('此时刻淡化中的光源超过单帧32盏上限，未保存修改；请先调整两端光源集合。');
          return false;
        }
        i = a.frames.findIndex((f) => f.at > at);
        if (i < 0) i = a.frames.length;
        a.frames.splice(i, 0, {
          at,
          ambient: pose.ambient,
          temperature: pose.temperature,
          lights: hnlClone(pose.lights),
        });
        created = true;
      }
      if (i < 0)
        i = a.frames.reduce((best, f, j) => (Math.abs(f.at - at) < Math.abs(a.frames[best].at - at) ? j : best), 0);
      editInfo.current = created
        ? '已在 ' +
          ((a.frames[i].at * a.duration) / 1000).toFixed(2) +
          ' 秒新建关键帧（' +
          a.frames.length +
          ' / 64）；可撤销上次修改'
        : a.frames.length >= 64 && Math.abs(a.frames[i].at - at) > 0.00001
        ? '已满 64 帧，正在修改最近的 ' + ((a.frames[i].at * a.duration) / 1000).toFixed(2) + ' 秒关键帧'
        : '正在修改 ' + ((a.frames[i].at * a.duration) / 1000).toFixed(2) + ' 秒关键帧';
      frameRef.current = i;
      setFrame(i);
      const slot = a.frames[i].lights.findIndex((l) => l.id === current.id);
      setSelected(slot >= 0 ? slot : 0);
      setScrub(a.frames[i].at * a.duration);
    }
    const p =
      c.animation?.mode !== 'off' && c.animation?.frames[frameRef.current] ? c.animation.frames[frameRef.current] : c;
    edit(p);
    if (p !== c && frameRef.current === 0) {
      c.ambient = p.ambient;
      c.temperature = p.temperature;
      c.lights = hnlClone(p.lights);
    }
    return c;
  };
  const global = (key, value, commit = !open) => {
    const c = hnlClone(cRef.current),
      poseField = ['ambient', 'temperature'].includes(key);
    if (poseField)
      editPose(c, (p) => {
        p[key] = value;
      });
    else c[key] = value;
    change(c, commit, !poseField && animated && (playing || scrubbed) ? scrub : null, 'global:' + key);
  };
  const selectedLamp = (p) => p.lights.find((l) => l.id === current.id);
  const eachLamp = (c, fn) => {
    for (const p of [c, ...c.animation.frames]) {
      const l = selectedLamp(p);
      if (l) fn(l, p);
    }
  };
  const light = (key, value, commit = !open) => {
    const c = hnlClone(cRef.current);
    if (['type', 'backlight', 'enabled', 'shadowMode', 'shadowProjection', 'rayMode'].includes(key)) {
      for (const p of [c, ...c.animation.frames]) {
        const l = selectedLamp(p);
        if (l) {
          l[key] = value;
          if (key === 'shadowMode') l.shadowLink = value === 'follow';
        }
      }
    } else
      editPose(c, (p) => {
        const l = selectedLamp(p);
        if (l) {
          if (key === 'gobo' && l.gobo === 'none' && value !== 'none' && l.goboStrength === 0) l.goboStrength = 0.85;
          l[key] = value;
        }
      });
    if (['type', 'backlight', 'enabled', 'shadowMode', 'shadowProjection', 'rayMode'].includes(key) && animated)
      editInfo.current = '此结构设置已同步到本灯所有关键帧';
    change(
      c,
      commit,
      ['type', 'backlight', 'enabled', 'shadowMode', 'shadowProjection', 'rayMode'].includes(key) &&
        animated &&
        (playing || scrubbed)
        ? scrub
        : null,
      'light:' + current.id + ':' + key,
    );
  };
  const target = (key, value, commit = !open) => {
    const c = hnlClone(cRef.current);
    eachLamp(c, (l) => {
      const t = (l.targets = hnlClone(l.targets || c.targets));
      t[key] = value;
      if (key === 'background' && !value) t.shadowOnBackground = false;
      if (Array.isArray(t.figures) && t.figures.length === 0) t.shadowOnBackground = false;
    });
    change(c, commit, animated && (playing || scrubbed) ? scrub : null, 'target:' + key);
  };
  const targetMode = (value) => {
    const c = hnlClone(cRef.current);
    eachLamp(c, (l) => {
      if (value === 'inherit') delete l.targets;
      else {
        const previous = l.targets || c.targets;
        l.targets = {
          figures:
            value === 'background' || value === 'none'
              ? []
              : previous.figures === 'all' || previous.figures.length
              ? hnlClone(previous.figures)
              : 'all',
          background: value === 'background' || value === 'both',
          shadowOnBackground: value === 'both' && previous.background && previous.shadowOnBackground,
        };
      }
    });
    change(c, !open, animated && (playing || scrubbed) ? scrub : null);
  };
  const linkShadow = (value) => {
    const c = hnlClone(cRef.current);
    if (!editPose(c, () => {})) return;
    for (const p of [c, ...c.animation.frames]) {
      const l = selectedLamp(p);
      if (!l) continue;
      if (!value && l.shadowMode !== 'manual' && l.shadowProjection !== 'ground') {
        const stage = hnlRuntime()?.status()?.stageSize || { width: 16, height: 9 },
          d = l.depth / Math.max(0.35, Math.abs(l.z));
        let dx, dy;
        if (l.type === 'directional') {
          const rad = ((l.direction + (l.angle < 0 ? 180 : 0)) * Math.PI) / 180,
            tilt = Math.abs(Math.tan((l.angle * Math.PI) / 180));
          dx = Math.cos(rad) * d * tilt * 0.22;
          dy = Math.sin(rad) * d * tilt * 0.22;
          l.shadowScale = 1;
        } else {
          dx = (0.5 - l.x) * d;
          dy = (((0.55 - l.y) * stage.height) / stage.width) * d;
          l.shadowScale = Math.max(0.1, 1 + d);
        }
        l.shadowDirection = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
        l.shadowDistance = Math.min(3, Math.hypot(dx, dy));
      }
      l.shadowMode = value ? 'follow' : 'manual';
      l.shadowLink = value;
      const t = l.targets || c.targets;
      l.targets = {
        ...hnlClone(t),
        figures: t.figures === 'all' || t.figures.length ? t.figures : 'all',
        background: true,
        shadowOnBackground: true,
      };
      if (l.shadow === 0) l.shadow = 0.55;
    }
    change(c, false);
    setNotice(value ? '投影跟随光源；浓度独立于光强。' : '手动投影；移动光源不会移动影子。');
  };
  const enableShadow = (value) => {
    const c = hnlClone(cRef.current);
    for (const p of [c, ...c.animation.frames]) {
      const l = selectedLamp(p);
      if (!l) continue;
      const t = l.targets || c.targets;
      l.targets = {
        ...hnlClone(t),
        figures: t.figures === 'all' || t.figures.length ? t.figures : 'all',
        background: value || t.background,
        shadowOnBackground: value,
      };
      if (value && l.shadow === 0) l.shadow = 0.55;
      if (value && l.shadowMode === 'off') l.shadowMode = 'follow';
    }
    change(c, false, animated && (playing || scrubbed) ? scrub : null);
  };
  const phase = (key, field, value, commit = !open) => {
    const c = hnlClone(cRef.current);
    c[key][field] = value;
    if (key === 'enter' && field === 'duration') c.transition = value;
    change(c, commit, animated && (playing || scrubbed) ? scrub : null, 'phase:' + key + ':' + field);
  };
  const cancel = () => {
    setDiagnostic('off');
    setCanUndo(false);
    undoStep.current = null;
    try {
      const c = hnlDecode(props.sentence.content);
      cRef.current = c;
      setConfig(c);
      setSelected((i) => Math.min(i, Math.max(0, c.lights.length - 1)));
    } catch (_) {}
    clear();
    setPreset('');
    setPlaying(false);
    setScrubbed(false);
    setCompare(false);
    compareRef.current = false;
    setFrame(0);
    frameRef.current = 0;
    setScrub(0);
    setOpen(false);
  };
  const apply = () => {
    setDiagnostic('off');
    setCanUndo(false);
    undoStep.current = null;
    save();
    clear();
    setSelected((i) => Math.min(i, Math.max(0, cRef.current.lights.length - 1)));
    setPlaying(false);
    setScrubbed(false);
    setCompare(false);
    compareRef.current = false;
    setFrame(0);
    frameRef.current = 0;
    setScrub(0);
    setOpen(false);
  };
  const sync = () => {
    setPlaying(false);
    setScrubbed(false);
    setCompare(false);
    compareRef.current = false;
    clearTimeout(timer.current);
    timer.current = null;
    pendingPreview.current = null;
    if (window.__HNL_PREVIEW_OWNER === owner.current) {
      hnlRuntime()?.clearPreview();
      delete window.__HNL_PREVIEW_OWNER;
    }
    EditorPreviewClient.sendSyncScene({
      scenePath: props.targetPath,
      lineNumber: props.sentence.endLine + 1,
      lineCommandString: hnlCommand(cRef.current, sentenceRef.current),
      force: true,
      settleMode: 'immediate',
    });
    setNotice('已载入本句，按脚本的入场设置播放灯光');
  };
  React.useEffect(() => {
    if (!open) return;
    let raf = 0,
      last = 0;
    const draw = (now) => {
      raf = requestAnimationFrame(draw);
      if (now - last < 40) return;
      last = now;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      try {
        const src = document.getElementById('gamePreviewIframe')?.contentDocument?.getElementById('pixiCanvas');
        if (src?.width) {
          ctx.clearRect(0, 0, 960, 540);
          ctx.drawImage(src, 0, 0, 960, 540);
          return;
        }
      } catch (_) {}
      ctx.fillStyle = '#17191e';
      ctx.fillRect(0, 0, 960, 540);
      ctx.fillStyle = '#aaa';
      ctx.font = '18px Microsoft YaHei';
      ctx.textAlign = 'center';
      ctx.fillText('点击“载入本句画面”开始调光', 480, 270);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [open]);
  const toggle = (label, value, onChange, disabled = false) =>
    h(
      'label',
      { className: 'hnl-check' },
      h('input', { type: 'checkbox', checked: !!value, disabled, onChange: (e) => onChange(e.target.checked) }),
      h('span', null, label),
    );
  const select = (label, value, options, onChange) =>
    h(
      'label',
      { className: 'hnl-field' },
      h('span', null, label),
      h(
        'select',
        { value, 'aria-label': label, onChange: (e) => onChange(e.target.value) },
        options.map(([v, t]) => h('option', { key: v, value: v }, t)),
      ),
    );
  const number = (label, key, min, max, step = 1, mult = 1, isGlobal = false) => {
    const value = (isGlobal ? view[key] : current[key] ?? (key === 'wrap' ? 0.65 : 0)) * mult,
      update = (v) => {
        if (!Number.isFinite(Number(v))) return;
        const bounds = HNL_LIMITS[key] || [min / mult, max / mult],
          n = Math.max(bounds[0], Math.min(bounds[1], Number(v) / mult));
        if (isGlobal) global(key, n, false);
        else light(key, n, false);
      };
    return h(HnlNumericField, {
      label,
      min,
      max,
      hardMin: (HNL_LIMITS[key]?.[0] ?? min / mult) * mult,
      hardMax: (HNL_LIMITS[key]?.[1] ?? max / mult) * mult,
      step,
      value: Number(value.toFixed(3)),
      update,
      begin: beginGesture,
      end: endGesture,
      commit: save,
      commitOnBlur: !open,
    });
  };
  const pickPreset = (index) => {
    const scrollers = open
      ? [...(document.querySelectorAll?.('.hnl-dialog,.hnl-dialog *') || [])]
          .filter((el) => el.scrollHeight > el.clientHeight)
          .map((el) => [el, el.scrollTop, el.scrollLeft])
      : [];
    if (index === '') {
      setPreset('');
      return;
    }
    const p = HNL_PRESETS[Number(index)],
      old = cRef.current,
      c = hnlClone(HNL_DEFAULT);
    c.id = old.id;
    c.enabled = old.enabled;
    c.strength = p.strength ?? 1;
    c.quality = p.quality || HNL_DEFAULT.quality;
    c.targets = {
      ...hnlClone(old.targets),
      background: p.background === true,
      shadowOnBackground: p.projection === true,
    };
    c.enter = hnlClone(old.enter);
    c.exit = hnlClone(old.exit);
    c.transition = old.transition;
    c.ambient = p.ambient;
    c.temperature = p.temperature;
    c.lights = p.lights.map((v, i) => {
      const l = Object.assign(hnlClone(HNL_DEFAULT.lights[0]), v, { id: v.id || 'key-' + i });
      return l;
    });
    c.animation = hnlPresetAnimation(p, c.lights);
    setSelected(
      Number(index) >= 22 && Number(index) < hnlPortraitStart
        ? Math.max(
            0,
            c.lights.findIndex((l) => l.rays > 0 && l.rayMode !== 'legacy'),
          )
        : 0,
    );
    setFrame(0);
    frameRef.current = 0;
    setScrub(0);
    change(c, !open);
    setPreset(index);
    if (scrollers.length)
      requestAnimationFrame(() => {
        for (const [el, top, left] of scrollers) {
          el.scrollTop = top;
          el.scrollLeft = left;
        }
      });
  };
  const presetChoices = HNL_PRESETS.map((p, i) => ({ p, i })).filter(
    ({ p }) => !open || presetCategory === '全部' || p.category === presetCategory,
  );
  const presets = h(
    'div',
    {
      className: 'hnl-preset-columns',
      style: {
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit,minmax(min(145px,100%),1fr))',
        gap: '10px',
        width: '100%',
        maxWidth: '100%',
      },
    },
    ['原版', '增强体积光'].map((label, group) => {
      const section = (i) => (i >= 22 && i < hnlPortraitStart ? 1 : 0),
        choices = presetChoices.filter(({ i }) => section(i) === group),
        value = preset !== '' && section(Number(preset)) === group ? preset : '',
        selected = value !== '' ? HNL_PRESETS[Number(value)] : null;
      return select(
        label,
        value,
        [
          ['', '自定义 / 选择预设'],
          ...(selected && !choices.some(({ i }) => String(i) === value) ? [[value, '当前 · ' + selected.name]] : []),
          ...choices.map(({ p, i }) => [String(i), p.name]),
        ],
        pickPreset,
      );
    }),
  );
  const presetFilters = h(
    'div',
    { className: 'hnl-preset-tools' },
    h(
      'div',
      { className: 'hnl-preset-categories' },
      ['全部', '万能 · 无影纯光', '万能 · 仿真地面影', '静态', '动态'].map((category) =>
        h(
          'button',
          {
            type: 'button',
            key: category,
            'aria-pressed': presetCategory === category,
            onClick: () => setPresetCategory(category),
          },
          category,
        ),
      ),
    ),
    h(
      'p',
      { className: 'hnl-note' },
      '预设已融合人物立体光。在「布光」选中面光，展开「体积光束与轮廓」调整立体塑形（%）。双人镜头可试「暖阳 · 校园侧逆光」。',
    ),
  );
  const chooseFrame = (i) => {
    setFrame(i);
    frameRef.current = i;
    const lights = cRef.current.animation.frames[i]?.lights || [],
      found = lights.findIndex((l) => l.id === current.id);
    setSelected(found >= 0 ? found : 0);
    setScrub(cRef.current.animation.frames[i].at * cRef.current.animation.duration);
    setPlaying(false);
    setScrubbed(false);
    preview(cRef.current);
  };
  const setAnimation = (key, value) => {
    const c = hnlClone(cRef.current),
      previous = c.animation || { mode: 'off', duration: 6000, easing: 'smooth', loopTransition: 0, frames: [] },
      time =
        previous.mode !== 'off'
          ? playing || scrubbed
            ? scrub
            : (previous.frames[frameRef.current]?.at || 0) * previous.duration
          : 0,
      pose = previous.mode !== 'off' ? hnlSamplePose(c, time) : c;
    c.animation = previous;
    if (key === 'mode' && value === 'off') {
      if (pose.lights.length > 32) {
        setNotice('此时刻淡化中的光源超过单帧32盏上限，未关闭动画；请选择端点或先调整光源集合。');
        return;
      }
      c.ambient = pose.ambient;
      c.temperature = pose.temperature;
      c.lights = hnlClone(pose.lights);
    }
    c.animation[key] = value;
    if (key === 'mode' && value !== 'off' && c.animation.frames.length < 2) {
      const p = { ambient: c.ambient, temperature: c.temperature, lights: hnlClone(c.lights) };
      c.animation.frames = [
        { at: 0, ...p },
        { at: 1, ...hnlClone(p) },
      ];
    }
    if (key === 'mode') {
      setFrame(0);
      frameRef.current = 0;
      setScrub(0);
      change(c, false);
    } else {
      const scaledTime =
          key === 'duration'
            ? time > animation.duration
              ? Number(value) + time - animation.duration
              : (time * Number(value)) / animation.duration
            : time,
        nextTime = Math.max(
          0,
          Math.min(
            scaledTime,
            c.animation.duration + (c.animation.mode === 'loop' ? c.animation.loopTransition || 0 : 0),
          ),
        );
      setScrub(nextTime);
      change(c, false, animated && (playing || scrubbed) ? nextTime : null);
    }
  };
  const seek = (time) => {
    clearTimeout(timer.current);
    timer.current = null;
    pendingPreview.current = null;
    setPlaying(false);
    setScrub(time);
    setScrubbed(true);
    setCompare(false);
    compareRef.current = false;
    const api = hnlRuntime();
    if (!api?.sampleAnimation || !hnlVersionReady(api)) {
      setNotice('动态预览需要新版灯光引擎，请重新打开已保存的预览页。');
      return;
    }
    window.__HNL_PREVIEW_OWNER = owner.current;
    settlePreview(
      () => api.preview(hnlSamplePose(cRef.current, time)),
      '预览时间 ' + (time / 1000).toFixed(2) + ' 秒；调光会编辑这个时刻',
    );
  };
  const play = async () => {
    const api = hnlRuntime();
    if (!cRef.current.enabled) {
      setNotice('本句是关灯语句；先启用本组灯光再播放。');
      return;
    }
    if (playing) {
      seek(scrub);
      return;
    }
    if (!api?.sampleAnimation || !hnlVersionReady(api)) {
      setNotice('保存后刷新新版游戏预览，即可播放动画。');
      return;
    }
    clearTimeout(timer.current);
    timer.current = null;
    pendingPreview.current = null;
    setCompare(false);
    compareRef.current = false;
    window.__HNL_PREVIEW_OWNER = owner.current;
    try {
      await api.apply(cRef.current, { persist: false, transition: 0, restart: true });
      playStart.current = performance.now();
      setScrub(0);
      setScrubbed(false);
      setPlaying(true);
      setNotice('正在播放灯光动画');
    } catch (e) {
      setPlaying(false);
      setNotice(e?.message || String(e));
    }
  };
  React.useEffect(() => {
    if (!open || !playing) return;
    const clock = setInterval(() => {
      const c = cRef.current,
        a = c.animation,
        elapsed = performance.now() - playStart.current,
        cycle = elapsed / a.duration,
        p = a.mode === 'once' ? Math.min(1, cycle) : 1 - Math.abs(1 - (cycle % 2));
      setScrub(a.mode === 'loop' ? elapsed % (a.duration + (a.loopTransition || 0)) : p * a.duration);
      if (a.mode === 'once' && elapsed >= a.duration) {
        setPlaying(false);
        setScrubbed(true);
      }
    }, 80);
    return () => clearInterval(clock);
  }, [open, playing]);
  const distributeFrames = () => {
    const c = hnlClone(cRef.current),
      a = c.animation;
    a.frames.forEach((f, i) => {
      f.at = i / (a.frames.length - 1);
    });
    setScrub(a.frames[frameRef.current].at * a.duration);
    change(c, false);
    setNotice('已将 ' + a.frames.length + ' 个时刻均分；轨迹总时长保持 ' + a.duration / 1000 + ' 秒。');
  };
  const addFrame = () => {
    const c = hnlClone(cRef.current),
      a = c.animation;
    if (a.frames.length >= 64) return;
    let index = Math.min(frameRef.current, a.frames.length - 2),
      at = (a.frames[index].at + a.frames[index + 1].at) / 2;
    if (!(at > a.frames[index].at && at < a.frames[index + 1].at)) {
      index = a.frames
        .slice(0, -1)
        .reduce(
          (best, f, i) => (a.frames[i + 1].at - f.at > a.frames[best + 1].at - a.frames[best].at ? i : best),
          0,
        );
      at = (a.frames[index].at + a.frames[index + 1].at) / 2;
    }
    const sampled = hnlSamplePose(c, at * a.duration);
    if (sampled.lights.length > 32) {
      setNotice('此时刻淡化中的光源超过单帧32盏上限，未创建关键帧；请先调整两端光源集合。');
      return;
    }
    a.frames.splice(index + 1, 0, {
      at,
      ambient: sampled.ambient,
      temperature: sampled.temperature,
      lights: hnlClone(sampled.lights),
    });
    setFrame(index + 1);
    frameRef.current = index + 1;
    setScrub(at * a.duration);
    change(c, false);
  };
  const toggleCompare = () => {
    setDiagnostic('off');
    hnlRuntime()?.setDiagnosticView?.('off');
    const next = !compare,
      time = animated
        ? playing || scrubbed
          ? scrub
          : (animation.frames[frameRef.current]?.at || 0) * animation.duration
        : null;
    clearTimeout(timer.current);
    timer.current = null;
    pendingPreview.current = null;
    setCompare(next);
    compareRef.current = next;
    setPlaying(false);
    setScrubbed(time !== null);
    if (time !== null) setScrub(time);
    const api = hnlRuntime();
    if (!api) return;
    window.__HNL_PREVIEW_OWNER = owner.current;
    const pose = time !== null ? hnlSamplePose(cRef.current, time) : poseOf(cRef.current);
    settlePreview(
      () =>
        api.preview(
          next
            ? {
                ...pose,
                enabled: false,
                enter: { enabled: false, duration: 0 },
                exit: { enabled: false, duration: 0 },
              }
            : pose,
        ),
      next ? '当前 ID 已暂时关闭；其它灯光 ID 保持。' : '已恢复对比前的灯光时刻',
    );
  };
  const motion = h(
    'section',
    { className: 'hnl-panel hnl-motion' },
    h('h3', null, '灯光动画'),
    select(
      '播放方式',
      animation.mode,
      [
        ['off', '静态布光'],
        ['once', '播放一次 · 停在终点'],
        ['loop', '循环播放 · 持续到关闭'],
        ['pingpong', '往返播放 · 持续到关闭'],
      ],
      (v) => setAnimation('mode', v),
    ),
    animated &&
      h(
        'div',
        null,
        h(
          'div',
          { className: 'hnl-fields' },
          h(HnlNumericField, {
            begin: beginGesture,
            end: endGesture,
            label: animation.mode === 'pingpong' ? '单程轨迹时长（秒）' : '关键帧轨迹时长（秒）',
            min: 0.1,
            max: 60,
            hardMin: 0.1,
            hardMax: 3600,
            step: 0.1,
            value: animation.duration / 1000,
            update: (v) => setAnimation('duration', Number(v) * 1000),
          }),
          select(
            '变动曲线',
            animation.easing,
            [
              ['smooth', '柔和加减速'],
              ['linear', '匀速'],
            ],
            (v) => setAnimation('easing', v),
          ),
        ),
        animation.mode === 'loop' &&
          h(
            'div',
            null,
            toggle('首尾过渡', animation.loopTransition > 0, (v) => setAnimation('loopTransition', v ? 1000 : 0)),
            animation.loopTransition > 0 &&
              h(HnlNumericField, {
                begin: beginGesture,
                end: endGesture,
                label: '终点回到起点（秒）',
                min: 0.1,
                max: 60,
                hardMin: 0.001,
                hardMax: 3600,
                step: 0.1,
                value: animation.loopTransition / 1000,
                update: (v) => setAnimation('loopTransition', Number(v) * 1000),
              }),
            h(
              'p',
              { className: 'hnl-note' },
              '完整循环 = 轨迹 ' +
                animation.duration / 1000 +
                ' 秒 + 首尾过渡 ' +
                (animation.loopTransition || 0) / 1000 +
                ' 秒 = ' +
                previewDuration / 1000 +
                ' 秒。过渡不会修改已有关键帧。',
            ),
          ),
        h(
          'div',
          { className: 'hnl-frame-list' },
          animation.frames.map((f, i) =>
            h(
              'button',
              {
                key: i,
                type: 'button',
                className: i === frame ? 'hnl-frame hnl-active' : 'hnl-frame',
                'aria-pressed': i === frame,
                onClick: () => chooseFrame(i),
              },
              h('span', null, i === 0 ? '起点' : i === animation.frames.length - 1 ? '终点' : '时刻 ' + i),
              h('small', null, ((f.at * animation.duration) / 1000).toFixed(1) + 's'),
            ),
          ),
        ),
        frame > 0 &&
          frame < animation.frames.length - 1 &&
          h(HnlNumericField, {
            begin: beginGesture,
            end: endGesture,
            label: '当前时刻（秒）',
            min: Number(((animation.frames[frame - 1].at * animation.duration) / 1000 + 0.000001).toFixed(6)),
            max: Number(((animation.frames[frame + 1].at * animation.duration) / 1000 - 0.000001).toFixed(6)),
            step: 0.000001,
            value: Number(((animation.frames[frame].at * animation.duration) / 1000).toFixed(6)),
            update: (v) => {
              const c = hnlClone(cRef.current);
              c.animation.frames[frame].at = (Number(v) * 1000) / c.animation.duration;
              setScrub(Number(v) * 1000);
              change(c, false);
            },
          }),
        h(
          'div',
          { className: 'hnl-preview-actions' },
          h(Button, { size: 'small', disabled: animation.frames.length >= 64, onClick: addFrame }, '＋ 中间时刻'),
          h(Button, { size: 'small', onClick: distributeFrames }, '均分时刻'),
          h(
            Button,
            {
              size: 'small',
              disabled: frame === 0 || frame === animation.frames.length - 1,
              onClick: () => {
                const c = hnlClone(cRef.current);
                c.animation.frames.splice(frame, 1);
                setFrame(frame - 1);
                frameRef.current = frame - 1;
                change(c, false);
              },
            },
            '移除此时刻',
          ),
          animation.mode === 'loop' &&
            h(
              Button,
              {
                size: 'small',
                onClick: () => {
                  const c = hnlClone(cRef.current),
                    a = c.animation;
                  a.frames[a.frames.length - 1] = { ...hnlClone(a.frames[0]), at: 1 };
                  change(c, false);
                  setNotice('终点已与起点一致，循环接缝已闭合。');
                },
              },
              '终点复制起点',
            ),
        ),
        h(
          'label',
          { className: 'hnl-field hnl-scrub' },
          h(
            'span',
            null,
            '预览时间 ' +
              (scrub / 1000).toFixed(1) +
              ' / ' +
              (previewDuration / 1000).toFixed(1) +
              ' 秒' +
              (scrub > animation.duration ? ' · 首尾过渡中' : ''),
          ),
          h('input', {
            type: 'range',
            min: 0,
            max: previewDuration,
            step: 10,
            value: scrub,
            'aria-label': '灯光动画预览时间',
            onChange: (e) => seek(Number(e.target.value)),
          }),
        ),
        h(
          'p',
          { className: 'hnl-note' },
          '颜色、光强、投影参数修改当前时刻；灯型与投影模式对整段生效。' +
            animation.frames.length +
            ' / 64 个时刻（含起点与终点）；可制作 10、16、20 帧等轨迹。均分时刻保留总时长；满帧或首尾过渡中编辑最近关键帧。',
        ),
      ),
    !animated && h('p', { className: 'hnl-note' }, '切换播放方式即可在一条语句内实现夕照变化、舞台换色与光位移动。'),
  );
  const p = preset === '' ? null : HNL_PRESETS[Number(preset)],
    presetInfo = h(
      'div',
      { className: 'hnl-preset-info' },
      h(
        'div',
        { className: 'hnl-palette' },
        (p?.lights || view.lights).slice(0, 5).map((l, i) => h('i', { key: i, style: { background: l.color } })),
      ),
      h('strong', null, p?.name || '自定义布光'),
      h(
        'p',
        { className: 'hnl-note' },
        p?.description || '先选预设，再拖动光位；用效果力度统一控制明显程度。选择作用对象后再微调光影。',
      ),
    );
  const lightLabel = (l, i) =>
    '光源 ' +
    (i + 1) +
    ' · ' +
    (l.backlight
      ? '背光'
      : {
          point: '点光',
          directional: '方向光',
          spot: '聚光灯',
          area: '柔光箱',
          disk: '圆盘柔光',
          tube: '条形灯',
          window: '窗格投射光',
          ambient: '半球环境光',
        }[l.type] || '点光') +
    (l.intensity < 0 ? ' · 减光' : '');
  const addLight = (kind) => {
    const c = hnlClone(cRef.current);
    if (c.lights.length >= 32) return;
    const index = c.lights.length,
      l = Object.assign(hnlClone(HNL_DEFAULT.lights[0]), {
        id: 'light-' + createId(),
        x: index % 2 ? 0.75 : 0.25,
        y: 0.18,
        type: kind === 'backlight' ? 'point' : kind,
        intensity: 0.175,
        color: '#c9dcff',
        shadowLink: true,
        shadowMode: 'follow',
        shadow: 0.55,
      });
    if (kind === 'directional') Object.assign(l, { angle: 48, direction: 35, radius: 1.1 });
    if (kind === 'spot') Object.assign(l, { cone: 65, radius: 1.5, direction: 35 });
    if (kind === 'area') Object.assign(l, { radius: 1.2, areaAspect: 1.8, direction: 25 });
    if (kind === 'backlight')
      Object.assign(l, { z: -1, backlight: true, color: '#ffe1aa', intensity: 0.175, radius: 1.15, rim: 0.34 });
    c.lights.push(l);
    for (const f of c.animation.frames) f.lights.push(hnlClone(l));
    change(c, false, animated && (playing || scrubbed) ? scrub : null, '', l.id);
  };
  const tabs = h(
    'div',
    { className: 'hnl-lights' },
    view.lights.length > 0 &&
      select(
        '编辑光源',
        String(selected),
        view.lights.map((l, i) => [String(i), lightLabel(l, i)]),
        (v) => setSelected(Number(v)),
      ),
    h(
      Menu,
      null,
      h(
        MenuTrigger,
        { disableButtonEnhancement: true },
        h(
          Button,
          { disabled: Math.max(config.lights.length, ...animation.frames.map((f) => f.lights.length)) >= 32 },
          '＋ 光源',
        ),
      ),
      h(
        MenuPopover,
        null,
        h(
          MenuList,
          null,
          [
            ['point', '点光源'],
            ['directional', '方向光'],
            ['spot', '聚光灯'],
            ['area', '柔光箱 · 矩形面光'],
            ['disk', '圆盘 · 椭圆柔光'],
            ['tube', '条形灯 · 灯管'],
            ['window', '窗格投射光'],
            ['ambient', '半球环境光 · 仿真'],
            ['backlight', '背光 · 轮廓光'],
          ].map(([kind, label]) => h(MenuItem, { key: kind, onClick: () => addLight(kind) }, label)),
        ),
      ),
    ),
    view.lights.length > 0 &&
      h(
        Button,
        {
          size: 'small',
          disabled: Math.max(config.lights.length, ...animation.frames.map((f) => f.lights.length)) >= 32,
          onClick: () => {
            const c = hnlClone(cRef.current),
              id = 'light-' + createId(),
              clone = (lights) => {
                const l = lights.find((l) => l.id === current.id);
                if (l) lights.push({ ...hnlClone(l), id, x: Math.min(1, l.x + 0.05) });
              };
            clone(c.lights);
            c.animation.frames.forEach((f) => clone(f.lights));
            change(c, false, animated && (playing || scrubbed) ? scrub : null, '', id);
          },
        },
        '复制',
      ),
    view.lights.length > 0 &&
      h(
        Button,
        {
          size: 'small',
          onClick: () => {
            const c = hnlClone(cRef.current),
              remove = (lights) => lights.filter((l) => l.id !== current.id);
            c.lights = remove(c.lights);
            c.animation.frames.forEach((f) => {
              f.lights = remove(f.lights);
            });
            change(
              c,
              false,
              animated && (playing || scrubbed) ? scrub : null,
              '',
              view.lights[Math.max(0, selected - 1)]?.id,
            );
          },
        },
        '移除',
      ),
    h('span', { className: 'hnl-light-count' }, view.lights.length + ' / 32'),
  );
  const hasLights = view.lights.length > 0,
    emptyLights = h(
      'p',
      { className: 'hnl-empty' },
      config.enabled
        ? '当前时刻尚未添加光源。点击“＋ 光源”开始布光。'
        : '本句关闭当前 ID 的灯光，使用独立退场设置。无需添加光源。',
    );
  const inherited = !current.targets,
    effectiveTargets = current.targets || config.targets,
    mode = effectiveTargets.figures === 'all' ? 'all' : effectiveTargets.figures.length ? 'custom' : 'none',
    hasFigures = effectiveTargets.figures === 'all' || effectiveTargets.figures.length > 0;
  const scope = inherited
    ? 'inherit'
    : effectiveTargets.background
    ? hasFigures
      ? 'both'
      : 'background'
    : hasFigures
    ? 'figures'
    : 'none';
  const targets = h(
    'div',
    { className: 'hnl-targets' },
    select(
      '当前光源作用对象',
      scope,
      [
        ['inherit', '继承默认对象'],
        ['figures', '只照立绘'],
        ['background', '只照背景'],
        ['both', '照亮立绘与背景'],
        ['none', '暂不作用于任何对象'],
      ],
      targetMode,
    ),
    h(
      'div',
      { className: 'hnl-target-detail' },
      h(
        'span',
        { className: 'hnl-target-caption' },
        inherited ? '继承默认对象 · 修改细项将只作用于本灯' : '光源 ' + (selected + 1) + ' · 整段独立作用对象',
      ),
      select(
        '作用立绘',
        mode,
        [
          ['all', '全部立绘'],
          ['custom', '指定立绘 ID'],
          ['none', '不作用于立绘'],
        ],
        (v) =>
          target(
            'figures',
            v === 'all' ? 'all' : v === 'none' ? [] : actors.length ? [actors[0].id] : ['fig-center'],
          ),
      ),
      toggle('背景受光', effectiveTargets.background, (v) => target('background', v)),
      toggle('向背景投影', effectiveTargets.shadowOnBackground, (v) => target('shadowOnBackground', v), !hasFigures),
      mode === 'custom' &&
        h(
          'div',
          { className: 'hnl-actor-choice' },
          actors.map((a) =>
            toggle(a.name + ' · ' + a.id, effectiveTargets.figures.includes(a.id), (v) => {
              const active = selectedLamp(poseOf(cRef.current))?.targets || cRef.current.targets,
                ids = new Set(active.figures);
              if (v) ids.add(a.id);
              else ids.delete(a.id);
              target('figures', [...ids]);
            }),
          ),
          h(
            'label',
            { className: 'hnl-field' },
            h('span', null, '立绘 ID（逗号分隔）'),
            h(HnlTextField, {
              label: '指定立绘ID',
              value: effectiveTargets.figures.join(', '),
              resetKey: props.sentence.content + '|' + current.id + '|' + frame + '|' + open,
              normalize: (v) =>
                v
                  .split(/[,，]/)
                  .map((s) => s.trim())
                  .filter(Boolean)
                  .join(', '),
              update: (v) => target('figures', v.split(', ').filter(Boolean), false),
              commit: () => {
                if (!open) save();
              },
            }),
          ),
        ),
    ),
    h(
      'p',
      { className: 'hnl-note' },
      !effectiveTargets.background
        ? '本灯不照背景；启用人物投影会自动打开本灯背景互动。'
        : !hasFigures
        ? '本灯只照背景，不产生人物投影。'
        : '本灯投影只来自选中的立绘。',
    ),
  );
  const setType = (value) => {
    const c = hnlClone(cRef.current);
    for (const p of [c, ...c.animation.frames]) {
      const l = selectedLamp(p);
      if (!l) continue;
      l.type = value === 'backlight' ? 'point' : value;
      if (value === 'backlight') {
        l.backlight = true;
        l.z = -Math.max(0.35, Math.abs(l.z));
      }
      if (value === 'disk') l.areaAspect = 1;
      else if (value === 'tube') l.areaAspect = 6;
      else if (value === 'window') {
        l.areaAspect = 1.5;
        l.windowBars = 3;
        l.windowOpen = 0.65;
      }
    }
    if (animated) editInfo.current = '光源形状已同步到本灯所有关键帧；前后关系保留';
    change(c, false, animated && (playing || scrubbed) ? scrub : null);
  };
  const setBeam = (value) => {
    const c = hnlClone(cRef.current);
    eachLamp(c, (l) => {
      l.rayMode = value;
      if (value !== 'legacy') {
        if (l.rays === 0) l.rays = 1.2;
        if (l.type === 'ambient') l.type = 'point';
        if (l.intensity === 0) l.intensity = 0.8;
      }
    });
    change(c, false, animated && (playing || scrubbed) ? scrub : null);
  };
  const behind = current.backlight || current.z < 0,
    lightType = current.type,
    castable = !behind && lightType !== 'ambient',
    projecting = castable && current.shadowMode !== 'off' && effectiveTargets.shadowOnBackground && hasFigures;
  const typeNote = {
    point: '点光：光位决定照亮区域；跟随投影时，影子朝光点的反方向。',
    directional: '方向光：方向改变亮侧和影子朝向，倾角改变影长；拖动光点也可设置方向。',
    spot: '聚光灯：光位、传播方向、开角共同决定光束；可一键对准人物。',
    area: '柔光箱：矩形柔光；旋转与宽高比改变照射区域，适合人像。',
    disk: '圆盘／椭圆面光：柔和圆形照射，可调旋转及长短轴比。',
    tube: '条形灯：沿有限长度灯管扩散，宽长比和旋转可调，适合窗边与轮廓塑形。',
    window: '窗格投射：程序遮片把面光分成条带，可调格数、透光比例、角度。',
    ambient: '半球环境光：大范围方向渐变补光，不产生人物影子；是二维仿真，不是 HDRI 环境采样。',
    backlight: '背光：人物挡住光源，发丝与轮廓受光；提高遮挡光束可见光从边缘和间隙向外延伸。',
  }[lightType];
  const basic = h(
    'div',
    null,
    h(
      'div',
      { className: 'hnl-fields' },
      select(
        '光源形状 · 整段',
        lightType,
        [
          ['point', '点光源'],
          ['directional', '方向光'],
          ['spot', '聚光灯'],
          ['area', '柔光箱 · 矩形面光'],
          ['disk', '圆盘 · 椭圆柔光'],
          ['tube', '条形灯 · 灯管'],
          ['window', '窗格投射光'],
          ['ambient', '半球环境光 · 仿真'],
        ],
        setType,
      ),
      h(HnlColorField, {
        value: current.color,
        update: (v) => light('color', v, false),
        commit: save,
        commitOnBlur: !open,
      }),
      number('光强（%）', 'intensity', 0, 800, 1, 100),
      current.rayMode === 'legacy' &&
        !['directional', 'ambient'].includes(lightType) &&
        number('基准照射范围（%）', 'radius', 5, 800, 1, 100),
    ),
    h(
      'p',
      { className: 'hnl-note' },
      typeNote +
        (behind && lightType !== 'ambient'
          ? ' 当前光源在人物后方，形状切换保留这个关系。'
          : lightType === 'ambient'
          ? ' 环境光忽略前后关系，切回原形状时关系保留。'
          : '') +
        ' 位置、角度与开度维持有效范围；效果参数滑杆上限已扩大四倍。光强超过 200% 后外缘会逐渐扩大；超过滑杆的数值继续增强，负值用于减光。亮部已饱和时，可观察光束边缘、暗部或降低环境亮度。',
    ),
  );
  const transitionFields = h(
    'div',
    { className: 'hnl-transitions' },
    ['enter', 'exit'].map((key) =>
      h(
        'div',
        { key, className: 'hnl-transition' },
        toggle(key === 'enter' ? '入场淡入' : '退场淡出', config[key].enabled, (v) => phase(key, 'enabled', v)),
        h(HnlNumericField, {
          begin: beginGesture,
          end: endGesture,
          label: key === 'enter' ? '入场时长（秒）' : '退场时长（秒）',
          min: 0,
          max: 10,
          hardMin: 0,
          hardMax: 600,
          step: 0.05,
          value: Number((config[key].duration / 1000).toFixed(3)),
          update: (v) => phase(key, 'duration', Number(v) * 1000, false),
          commit: save,
          commitOnBlur: !open,
        }),
      ),
    ),
  );
  const fold = (title, body, expanded = false) =>
    h('details', { className: 'hnl-fold', open: expanded }, h('summary', null, title), body);
  const setLightSide = (value) => {
    const c = hnlClone(cRef.current);
    for (const pose of [c, ...c.animation.frames]) {
      const l = selectedLamp(pose);
      if (l) {
        l.backlight = value === 'back';
        l.z = (value === 'back' ? -1 : 1) * Math.max(0.35, Math.abs(l.z));
      }
    }
    if (animated) editInfo.current = '前后关系已同步到本灯所有关键帧';
    change(c, false, animated && (playing || scrubbed) ? scrub : null);
  };
  const position = h(
    'div',
    null,
    h(
      'div',
      { className: 'hnl-fields' },
      lightType !== 'ambient' &&
        select(
          '光源前后关系 · 整段',
          behind ? 'back' : 'front',
          [
            ['front', '人物前方 · 照亮表面'],
            ['back', '人物后方 · 遮挡透射'],
          ],
          setLightSide,
        ),
      (lightType !== 'directional' || current.rayMode !== 'legacy') && number('光源 X（%）', 'x', 0, 100, 0.1, 100),
      (lightType !== 'directional' || current.rayMode !== 'legacy') && number('光源 Y（%）', 'y', 0, 100, 0.1, 100),
      (['directional', 'spot', 'ambient'].includes(lightType) ||
        ['parallel', 'spot', 'projector', 'street', 'soft'].includes(current.rayMode)) &&
        number('传播方向（°）', 'direction', 0, 360),
      lightType === 'directional' && number('倾角（°）', 'angle', 0, 85),
      (lightType === 'spot' || ['sun', 'spot'].includes(current.rayMode)) && number('聚光开角（°）', 'cone', 5, 170),
      ['area', 'disk', 'tube', 'window'].includes(lightType) && number('光形旋转（°）', 'direction', 0, 360),
      ['area', 'disk', 'tube', 'window'].includes(lightType) && number('光形长宽比', 'areaAspect', 0.5, 32, 0.1),
      castable && lightType !== 'directional' && number('光源高度（%）', 'z', 10, 300, 1, 100),
      behind && lightType !== 'ambient' && number('背光深度（%）', 'z', -500, -10, 1, 100),
      lightType === 'window' && number('窗格数量', 'windowBars', 1, 48),
      lightType === 'window' && number('窗格透光比例（%）', 'windowOpen', 10, 95, 1, 100),
    ),
    lightType === 'spot' &&
      h(
        Button,
        {
          size: 'small',
          onClick: () => {
            const api = hnlRuntime(),
              stage = api?.status()?.stageSize || { width: 16, height: 9 };
            light(
              'direction',
              ((Math.atan2((0.55 - current.y) * stage.height, (0.5 - current.x) * stage.width) * 180) / Math.PI +
                360) %
                360,
            );
          },
        },
        '对准人物',
      ),
  );
  const groundShadow = current.shadowProjection === 'ground';
  const shaping = h(
    'section',
    { className: 'hnl-panel hnl-shadow-panel' },
    h('h3', null, '人物投影'),
    castable
      ? h(
          'div',
          null,
          toggle('启用人物投影', projecting, enableShadow),
          projecting &&
            h(
              'div',
              null,
              select(
                '投影方式',
                current.shadowProjection,
                [
                  ['wall', '带影直投 · 原有投影'],
                  ['ground', '仿真地面影 · 可见底部投影'],
                ],
                (v) => light('shadowProjection', v, false),
              ),
              select(
                '投影控制',
                current.shadowMode === 'manual' ? 'manual' : 'follow',
                [
                  ['follow', '跟随光源'],
                  ['manual', '手动投影 · 独立位置'],
                ],
                (v) => linkShadow(v === 'follow'),
              ),
              h(
                'p',
                { className: 'hnl-note' },
                groundShadow
                  ? current.shadowMode === 'manual'
                    ? '将立绘轮廓投到地面，从画面内可见的最下沿起算；放大后不再等待画外脚部。手动方向与长度不随光源变化。0°向右、90°向下、270°向上。'
                    : '地面影从立绘可见的最下沿起算，放大裁切时仍投出立绘轮廓。跟随光源：点／面光按各人物与光位的相对位置，方向光按传播方向和倾角；提高光源会缩短影子。长度参数是倍率，光强不改变浓度。影子朝画外时请调整站位或切手动。'
                  : current.shadowMode === 'manual'
                  ? '移动光源不会改变投影；方向、距离、大小独立调整。'
                  : '投影跟随光位或照射方向；浓度独立于光强。',
              ),
              h(
                'div',
                { className: 'hnl-fields' },
                number('影子浓度（%）', 'shadow', 0, 400, 1, 100),
                number('影子柔和度', 'softness', 0, 240),
                groundShadow
                  ? number('地面影长度（立绘高度倍数）', 'shadowGroundLength', 0.1, 8, 0.01)
                  : current.shadowMode === 'manual'
                  ? number('投影距离（%）', 'shadowDistance', 0, 240, 0.1, 100)
                  : number('投影距离（%）', 'depth', 0, 280, 1, 100),
                groundShadow && number('地面影扁平度（%）', 'shadowGroundFlatten', 5, 100, 1, 100),
                groundShadow &&
                  current.shadowMode === 'manual' &&
                  number('地面影方向（°）', 'shadowGroundDirection', 0, 360),
                !groundShadow &&
                  current.shadowMode === 'manual' &&
                  number('投影方向（°）', 'shadowDirection', 0, 360),
                (groundShadow || current.shadowMode === 'manual') &&
                  number(groundShadow ? '地面影宽度（%）' : '投影大小（%）', 'shadowScale', 50, 720, 1, 100),
                h(HnlColorField, {
                  label: '影子颜色',
                  value: current.shadowColor,
                  update: (v) => light('shadowColor', v, false),
                  commit: save,
                  commitOnBlur: !open,
                }),
              ),
            ),
        )
      : h(
          'p',
          { className: 'hnl-note' },
          '背光和半球环境光不产生人物投影。请在布光中将前后关系改为人物前方；半球环境光请先切换成点光、聚光或面光。',
        ),
  );
  const rimFields =
    lightType === 'ambient'
      ? h('p', { className: 'hnl-note' }, '环境光不额外描边，适合柔和补光。')
      : h(
          'div',
          { className: 'hnl-fields' },
          number('轮廓包裹光（%）', 'rim', 0, 400, 1, 100),
          number('自然包裹（%）', 'wrap', 0, 400, 1, 100),
          current.rayMode === 'legacy' && number('遮挡光束（%）', 'rays', 0, 600, 1, 100),
          current.rayMode === 'legacy' &&
            ['point', 'spot'].includes(lightType) &&
            number('光束光口直径（%短边）', 'rayAperture', 0.5, 200, 0.5, 100),
          select('光线遮片', current.gobo || 'none', HNL_GOBO_CHOICES, (v) => light('gobo', v)),
          current.gobo && current.gobo !== 'none' && number('遮片尺度（%）', 'goboScale', 25, 400, 1, 100),
          current.gobo && current.gobo !== 'none' && number('遮片遮光（%）', 'goboStrength', 0, 100, 1, 100),
          behind && lightType !== 'ambient' && number('柔晕柔和度', 'softness', 0, 400),
          h(
            'p',
            { className: 'hnl-note' },
            '自然包裹控制局部柔晕，原画不参与模糊。光束是场景空气层，不受“背景受光”开关限制；所有可见人物都会遮挡它。光源在人物后方时，光会从轮廓与间隙穿出；前方光以表面照明和空气散射为主。启用光束会增加开销，启用后继续提高同一盏灯的强度不会增加采样次数。点光／聚光的光口直径以舞台短边为基准，独立控制光束粗细；大光口能通过更多光，亮度另用光强调节。光口不改变影子柔软度，旧数据按原范围推导初值。遮片可选树冠、百叶窗、窗格、菱格与圆孔，尺度和遮光程度可独立调节。',
          ),
        );
  const goboThumbs = hnlRuntime()?.goboThumbnails?.() || {},
    goboGallery = h(
      'div',
      { style: { display: 'flex', flexWrap: 'wrap', gap: 6 } },
      HNL_GOBO_CHOICES.filter(([key]) => goboThumbs[key]).map(([key, name]) =>
        h(
          'button',
          {
            type: 'button',
            title: name,
            'aria-label': '投影预设 ' + name,
            'aria-pressed': current.gobo === key,
            onClick: () => light('gobo', key),
            style: {
              width: 80,
              padding: 3,
              border: current.gobo === key ? '2px solid var(--colorBrandForeground1)' : '1px solid #777',
              background: 'transparent',
              color: 'inherit',
              borderRadius: 5,
            },
          },
          h('img', { src: goboThumbs[key], alt: '', width: 70, height: 60, style: { objectFit: 'cover' } }),
          h('span', { style: { fontSize: 11 } }, name),
        ),
      ),
    );
  const volume = h(
    'div',
    null,
    h(
      'div',
      { className: 'hnl-fields' },
      number('光束显示层级（Z index）', 'rayZIndex', 0, 20, 0.1),
      number('立体塑形（%）', 'portrait', 0, 200, 1, 100),
      number('倒角亮边亮度（%）', 'chamferGlow', 0, 400, 1, 100),
      number('倒角宽度', 'chamferWidth', 0, 64, 0.5),
      number('倒角模糊', 'chamferBlur', 0, 8, 0.1),
    ),
    h('p', { className: 'hnl-note' }, '立绘整体位于 2 层；大于 2 时光束覆盖立绘。默认 1.8 保留原有遮挡。'),
    select('光束模式 · 整段', current.rayMode, HNL_BEAM_MODES, setBeam),
    current.rayMode !== 'legacy' &&
      h(
        'div',
        null,
        h(
          'div',
          { className: 'hnl-fields' },
          HNL_BEAM_FIELDS.slice(0, 7)
            .filter((args) => !['rayParallel', 'rayAimX', 'rayAimY'].includes(args[1]) || current.rayMode === 'sun')
            .map((args) => number(...args)),
        ),
        ['sun', 'spot'].includes(current.rayMode) &&
          h(
            Button,
            {
              size: 'small',
              onClick: () => {
                const c = hnlClone(cRef.current),
                  stageView = document.getElementById('gamePreviewIframe')?.contentWindow?.PIXIapp,
                  actor = stageView?.figureObjects?.find(
                    (a) => effectiveTargets.figures === 'all' || effectiveTargets.figures.includes(a.key),
                  ),
                  bounds = actor?.pixiContainer?.getBounds(),
                  center =
                    bounds &&
                    stageView.mainStageContainer.toLocal({
                      x: bounds.x + bounds.width * 0.5,
                      y: bounds.y + bounds.height * 0.4,
                    }),
                  o = center ? { x: center.x / stageView.stageWidth, y: center.y / stageView.stageHeight } : null;
                editPose(c, (p) => {
                  const l = selectedLamp(p);
                  if (l) {
                    l.rayAimX = o?.x ?? 0.5;
                    l.rayAimY = o?.y ?? 0.55;
                    const stage = hnlRuntime()?.status()?.stageSize || { width: 16, height: 9 };
                    l.direction =
                      ((Math.atan2((l.rayAimY - l.y) * stage.height, (l.rayAimX - l.x) * stage.width) * 180) /
                        Math.PI +
                        360) %
                      360;
                  }
                });
                change(c, false);
              },
            },
            '对准所选人物',
          ),
        fold(
          '高级散射与图案变换',
          h(
            'div',
            { className: 'hnl-fields' },
            HNL_BEAM_FIELDS.slice(7)
              .filter(
                (args) =>
                  !args[1].startsWith('gobo') ||
                  ['canopyFine', 'bamboo', 'windowFine', 'blindsFine', 'cloud'].includes(current.gobo),
              )
              .map((args) => number(...args)),
          ),
        ),
      ),
    h(
      'p',
      { className: 'hnl-note' },
      '模式对整段生效，数值可设关键帧。斜射阳光由光位与照向点决定方向；平行光、聚光和投影灯使用传播方向。树冠、竹叶、高窗、百叶、云隙可在下方选择。属于二维分层近似，背景树木需要独立遮挡层。',
    ),
    goboGallery,
    rimFields,
  );
  const atmosphere = h(
    'div',
    { className: 'hnl-fields' },
    number('环境亮度（%）', 'ambient', 5, 600, 1, 100, true),
    number('环境色温', 'temperature', -1, 4, 0.01, 1, true),
    select(
      '渲染精度',
      config.quality,
      [
        ['high', '精细'],
        ['balanced', '均衡'],
        ['low', '流畅'],
      ],
      (v) => global('quality', v),
    ),
  );
  const moveLight = (i, x, y) => {
    const c = hnlClone(cRef.current);
    editPose(c, (p) => {
      const l = p.lights.find((l) => l.id === view.lights[i]?.id);
      if (l) {
        l.x = Math.max(HNL_LIMITS.x[0], Math.min(HNL_LIMITS.x[1], x));
        l.y = Math.max(HNL_LIMITS.y[0], Math.min(HNL_LIMITS.y[1], y));
        if (l.type === 'directional') {
          const stage = hnlRuntime()?.status()?.stageSize || { width: 16, height: 9 };
          l.direction =
            ((Math.atan2((0.55 - l.y) * stage.height, (0.5 - l.x) * stage.width) * 180) / Math.PI + 360) % 360;
        }
      }
    });
    change(c, false);
  };
  const mapLights = view.lights,
    mapCurrent = mapLights[selected] || current;
  const map = h(
    'div',
    { className: 'hnl-map' },
    h('canvas', { ref: canvasRef, width: 960, height: 540, 'aria-label': '原生游戏灯光预览' }),
    h(
      'svg',
      { className: 'hnl-map-guide', viewBox: '0 0 960 540', 'aria-hidden': true },
      hasLights &&
        (mapCurrent.shadowMode === 'follow' || mapCurrent.rayMode === 'sun') &&
        h('line', {
          x1: mapCurrent.x * 960,
          y1: mapCurrent.y * 540,
          x2: (mapCurrent.rayMode === 'sun' ? mapCurrent.rayAimX : 0.5) * 960,
          y2: (mapCurrent.rayMode === 'sun' ? mapCurrent.rayAimY : 0.55) * 540,
          stroke: mapCurrent.color,
          strokeDasharray: '8 8',
        }),
    ),
    hasLights &&
      mapCurrent.rayMode === 'sun' &&
      h(
        'button',
        {
          type: 'button',
          'aria-label': '拖动阳光照向点',
          title: '拖动照向点',
          className: 'hnl-map-light',
          style: {
            left: Math.max(0.025, Math.min(0.975, mapCurrent.rayAimX)) * 100 + '%',
            top: Math.max(0.025, Math.min(0.975, mapCurrent.rayAimY)) * 100 + '%',
            borderColor: mapCurrent.color,
          },
          onPointerDown: (e) => {
            e.preventDefault();
            beginGesture();
            e.currentTarget.setPointerCapture(e.pointerId);
          },
          onPointerMove: (e) => {
            if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
            const r = e.currentTarget.parentElement.getBoundingClientRect(),
              c = hnlClone(cRef.current);
            editPose(c, (p) => {
              const l = selectedLamp(p);
              l.rayAimX = Math.max(-4, Math.min(5, (e.clientX - r.left) / r.width));
              l.rayAimY = Math.max(-4, Math.min(5, (e.clientY - r.top) / r.height));
            });
            change(c, false);
          },
          onPointerUp: (e) => {
            e.currentTarget.releasePointerCapture(e.pointerId);
            endGesture();
          },
          onPointerCancel: endGesture,
          onLostPointerCapture: endGesture,
        },
        '⊕',
      ),
    mapLights.map((l, i) =>
      h(
        'button',
        {
          key: l.id,
          type: 'button',
          disabled: compare,
          'aria-label': '拖动光源' + (i + 1),
          'aria-pressed': i === selected,
          title:
            '光源 ' +
            (i + 1) +
            ' · X ' +
            (l.x * 100).toFixed(1) +
            '% / Y ' +
            (l.y * 100).toFixed(1) +
            '%' +
            (l.x < 0 || l.x > 1 || l.y < 0 || l.y > 1 ? '（画面外）' : ''),
          className: 'hnl-map-light' + (i === selected ? ' hnl-selected' : '') + (l.enabled ? '' : ' hnl-disabled'),
          style: {
            left: Math.max(0.025, Math.min(0.975, l.x)) * 100 + '%',
            top: Math.max(0.025, Math.min(0.975, l.y)) * 100 + '%',
            color: l.color,
            borderColor: l.color,
          },
          onPointerDown: (e) => {
            e.preventDefault();
            setSelected(i);
            beginGesture();
            mapDrag.current = { id: l.id, x: l.x, y: l.y, clientX: e.clientX, clientY: e.clientY };
            e.currentTarget.setPointerCapture(e.pointerId);
          },
          onPointerMove: (e) => {
            if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
            const r = e.currentTarget.parentElement.getBoundingClientRect(),
              start = mapDrag.current;
            if (!start || start.id !== l.id) return;
            moveLight(
              i,
              start.x + (e.clientX - start.clientX) / r.width,
              start.y + (e.clientY - start.clientY) / r.height,
            );
          },
          onPointerUp: (e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
            endGesture();
          },
          onPointerCancel: endGesture,
          onLostPointerCapture: endGesture,
          onKeyDown: (e) => {
            const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
            if (!d) return;
            e.preventDefault();
            setSelected(i);
            const p = view.lights[i],
              step = e.shiftKey ? 0.001 : 0.01;
            moveLight(i, p.x + d[0] * step, p.y + d[1] * step);
          },
        },
        String(i + 1),
      ),
    ),
  );

  const toolTabs = h(
    'div',
    { className: 'hnl-work-tabs', role: 'tablist', 'aria-label': '调光工具' },
    [
      ['presets', '预设'],
      ['light', '布光'],
      ['shadow', '投影'],
      ['motion', '灯光动画'],
    ].map(([key, label]) =>
      h(
        'button',
        { key, type: 'button', role: 'tab', 'aria-selected': toolTab === key, onClick: () => setToolTab(key) },
        label,
      ),
    ),
  );
  const presetPanel = h(
    'section',
    { className: 'hnl-panel' },
    h('h3', null, HNL_PRESETS.length + ' 套精选方案'),
    presetFilters,
    presets,
    presetInfo,
  );
  const sourcePanel = h(
    'section',
    { className: 'hnl-panel' },
    h(
      'h3',
      null,
      '当前光源',
      toolTab === 'light' &&
        h(
          'small',
          { style: { fontSize: '11px', fontWeight: 400, marginLeft: '8px', opacity: 0.75 } },
          '（提示：体积光束与轮廓选项里可以显著加强灯光效果）',
        ),
    ),
    tabs,
    hasLights && toggle('启用当前光源', current.enabled, (v) => light('enabled', v)),
    hasLights && !current.enabled && h('p', { className: 'hnl-note' }, '本灯已禁用；参数保留，启用后生效。'),
  );
  const lightPanel = hasLights
    ? h(
        'section',
        { className: 'hnl-panel' },
        basic,
        fold('光位与照射方向', position, true),
        h(
          Button,
          { size: 'small', onClick: () => setToolTab('shadow') },
          projecting ? '投影已启用 · 编辑影子' : '设置人物投影',
        ),
        fold('体积光束与轮廓', volume, current.rayMode !== 'legacy' || (behind && lightType !== 'ambient')),
        fold('作用对象与背景互动', targets),
        fold('环境与入退场', h('div', null, atmosphere, transitionFields)),
        fold(
          '画面加载与入退场预览',
          h(
            'div',
            { className: 'hnl-preview-actions' },
            h(Button, { size: 'small', onClick: sync }, '载入本句画面'),
            h(Button, { size: 'small', onClick: () => safePhase(true) }, '预览入场'),
            h(Button, { size: 'small', onClick: () => safePhase(false) }, '预览退场'),
          ),
        ),
      )
    : emptyLights;
  const shadowPanel = hasLights ? h('div', null, shaping, fold('选择投影角色与背景互动', targets)) : emptyLights;
  const settings = h(
    'section',
    { className: 'hnl-settings-column' },
    toolTabs,
    toolTab === 'presets'
      ? presetPanel
      : h('div', null, sourcePanel, toolTab === 'light' ? lightPanel : toolTab === 'shadow' ? shadowPanel : motion),
  );
  const chooseDiagnostic = (value) => {
    if (compare) {
      setNotice('请先返回灯光再查看诊断');
      return;
    }
    const api = hnlRuntime();
    if (!api?.setDiagnosticView?.(value)) {
      setDiagnostic('off');
      setNotice('请先开启至少一盏正光强的遮挡光束，再查看诊断。');
      return;
    }
    window.__HNL_PREVIEW_OWNER = owner.current;
    setDiagnostic(value);
    setNotice(
      value === 'off'
        ? '已恢复正常画面；诊断不写入剧本'
        : '诊断视图：黑底便于检查光束和遮挡，最终效果仍以正常画面为准。',
    );
  };
  const previewActions = h(
    'div',
    { className: 'hnl-preview-actions' },
    h(
      Button,
      { size: 'small', onClick: toggleCompare, 'aria-pressed': compare },
      compare ? '返回灯光' : '对比本组关灯',
    ),
    h(
      Button,
      { size: 'small', disabled: !canUndo, onClick: undoEdit, title: '撤销上次参数手势，包含自动新增的关键帧' },
      '撤销上次修改',
    ),
    select(
      '透光诊断',
      diagnostic,
      [
        ['off', '正常画面'],
        ['rays', '仅看光束 · 诊断'],
        ['occlusion', '人物遮挡 · 诊断'],
      ],
      chooseDiagnostic,
    ),
    h(Button, { size: 'small', onClick: () => setToolTab('shadow') }, '编辑投影'),
    animated && h(Button, { size: 'small', onClick: play }, playing ? '暂停动画' : '从头播放动画'),
  );
  const caption =
    '灯光 ID：' +
    (config.id || '默认组') +
    (animated
      ? ' · 正在编辑 ' + (frame === 0 ? '起点' : frame === animation.frames.length - 1 ? '终点' : '时刻 ' + frame)
      : ' · 静态布光');
  const look = h(
    'section',
    { className: 'hnl-panel' },
    !config.enabled &&
      h(
        'div',
        null,
        h('p', { className: 'hnl-note' }, '本句正在关闭灯光；参数会保留。'),
        h(Button, { size: 'small', onClick: () => global('enabled', true, false) }, '开启本组灯光'),
      ),
    number('效果力度（%）', 'strength', 0, 800, 1, 100, true),
  );
  const modal = h(
    Dialog,
    {
      open,
      onOpenChange: (_e, d) => {
        if (!d.open) cancel();
      },
    },
    h(
      DialogSurface,
      {
        className: 'hnl-dialog',
        'data-hnl-theme': theme,
        style: { maxWidth: '1100px', width: 'calc(100vw - 40px)' },
      },
      h(
        DialogBody,
        null,
        h(DialogTitle, null, '灯光 · 布光与动态演出'),
        h(
          DialogContent,
          null,
          h(
            'div',
            { className: 'hnl-editor' },
            h(
              'section',
              { className: 'hnl-preview-column' },
              h(
                'div',
                { className: 'hnl-preview-fixed' },
                h('p', { className: 'hnl-group-caption' }, caption),
                map,
                previewActions,
                editHint && h('p', { className: 'hnl-note', role: 'status' }, editHint),
                opticsInfo &&
                  h(
                    'details',
                    { className: 'hnl-fold' },
                    h('summary', null, '光束负担详情'),
                    h(
                      'p',
                      { className: 'hnl-note' },
                      opticsInfo.active
                        ? '全场景 ' +
                            opticsInfo.lights +
                            ' 盏光束灯 · ' +
                            opticsInfo.occluders +
                            ' 个遮挡人物 · ' +
                            opticsInfo.samples +
                            ' 次采样 · 光束缓冲 ' +
                            (opticsInfo.buffer || []).join(' × ')
                        : '未启用空气光束；原有轮廓与柔晕保持独立。',
                    ),
                  ),
              ),
              look,
              h('div', { className: 'hnl-status', role: 'status' }, notice),
            ),
            settings,
          ),
        ),
        h(
          DialogActions,
          null,
          h(Button, { size: 'small', onClick: cancel }, '取消'),
          h(Button, { size: 'small', appearance: 'primary', onClick: apply, disabled: !!error }, '应用到当前句子'),
        ),
      ),
    ),
  );

  if (error)
    return h(
      'div',
      { className: 'hnl-native-card', 'data-hnl-theme': theme },
      h('p', { className: 'hnl-error' }, '灯光 JSON 无效：' + error),
      h('p', { className: 'hnl-note' }, '请在脚本编辑器修正，或明确恢复默认配置。'),
      h(
        Button,
        {
          onClick: () => {
            setError('');
            change(hnlClone(HNL_DEFAULT), true);
          },
        },
        '恢复默认灯光',
      ),
      props.extraOptions,
    );
  return h(
    'div',
    { className: 'hnl-native-card', 'data-hnl-theme': theme },
    h(
      'div',
      { className: 'hnl-inline-row' },
      h(
        CommonOptions,
        { title: '关闭灯光' },
        h(TerreToggle, {
          isChecked: !config.enabled,
          onText: '关闭本句 ID 灯光，使用退场设置',
          offText: '显示本句 ID 灯光，使用入场设置',
          onChange: (v) => global('enabled', !v),
        }),
      ),
      h(
        CommonOptions,
        { title: '灯光 ID（可选）' },
        h(
          'label',
          { className: 'hnl-field hnl-id' },
          h(HnlTextField, {
            label: '灯光 ID',
            value: config.id || '',
            resetKey: props.sentence.content,
            placeholder: '默认组',
            maxLength: 100,
            normalize: (v) => v.trim(),
            update: (v) => global('id', v, false),
            commit: save,
          }),
        ),
      ),
      h(CommonOptions, { title: '快速预设' }, presets),
      h(
        CommonOptions,
        { title: '灯光设置' },
        h(
          Button,
          {
            onClick: () => {
              setOpen(true);
              preview(cRef.current);
            },
          },
          '打开灯光编辑器',
        ),
      ),
      h(
        'span',
        { className: 'hnl-state-note' },
        config.enabled
          ? config.lights.length +
              ' 个光源' +
              (animated
                ? ' · ' +
                  { once: '单次', loop: '循环', pingpong: '往返' }[animation.mode] +
                  ' ' +
                  animation.duration / 1000 +
                  ' 秒'
                : '') +
              ' · 入场 ' +
              (config.enter.enabled ? config.enter.duration / 1000 + ' 秒' : '立即') +
              ' · 退场 ' +
              (config.exit.enabled ? config.exit.duration / 1000 + ' 秒' : '立即')
          : '关闭 ' +
              (config.id || '默认组') +
              ' · 退场 ' +
              (config.exit.enabled ? config.exit.duration / 1000 + ' 秒' : '立即'),
      ),
    ),
    h(
      'div',
      { className: 'hnl-native-options' },
      h(
        CommonOptions,
        { title: t`跨语句动画` },
        h(TerreToggle, {
          isChecked: keep,
          onText: t`动画跨越后续语句继续播放`,
          offText: t`切换语句时结束本段动画`,
          onChange: (v) => changeArg('keep', v, setKeep),
        }),
      ),
      h(
        CommonOptions,
        { title: '并行执行' },
        h(TerreToggle, {
          isChecked: parallel,
          onText: '同时执行后续语句',
          offText: '依次执行语句',
          onChange: (v) => changeArg('parallel', v, setParallel),
        }),
      ),
      h(
        CommonOptions,
        { title: t`连续执行` },
        h(TerreToggle, {
          isChecked: next,
          onText: t`立即执行下一句`,
          offText: '留在本句',
          onChange: (v) => changeArg('next', v, setNext),
        }),
      ),
      props.extraOptions,
    ),
    modal,
  );
}
window.HermesNativeLightingEditor = {
  version: '2.12.1',
  defaults: () => hnlClone(HNL_DEFAULT),
  normalize: hnlNormalize,
  numericLimits: () => hnlClone(HNL_LIMITS),
  command: hnlCommand,
  parse: parseSetLightingSentence,
  parseScene,
  presets: () => hnlClone(HNL_PRESETS),
};

export default HermesLightingCard;
export const initialLightingSentence = () => hnlCommand(HNL_DEFAULT, { args: [{ key: 'next', value: true }] });
