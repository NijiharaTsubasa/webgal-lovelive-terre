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
import { EditorPreviewClient, normalizeSceneName } from '@/utils/editorPreviewClient';
import { eventBus } from '@/utils/eventBus';
import './setCamera.css';
function WebVideoFormatFigureReference(value, nameOnly = false) {
  const reference = WebVideoSharedReferenceParts(value);
  if (!reference) return value;
  const { source, parts } = reference,
    name = parts.at(-1),
    parents = parts.slice(0, -1);
  return nameOnly === true
    ? name
    : name +
        ' · 共享 ' +
        source.slice(0, 4) +
        '…' +
        source.slice(-4) +
        (parents.length ? ' / ' + parents.join(' / ') : '');
}
function WebVideoSharedReferenceParts(value) {
  if (typeof value !== 'string') return;
  try {
    let source, path;
    const legacy = /^(?:(?:figure|background|bgm|vocal|video)\/)?__shared\/([a-f0-9]+)\/(.+)$/i.exec(value);
    if (legacy) {
      source = legacy[1];
      path = legacy[2];
    } else {
      if (!value.includes(':')) return;
      const url = new URL(value);
      if (!['http:', 'https:'].includes(url.protocol) || !['127.0.0.1', 'localhost'].includes(url.hostname)) return;
      const match = /^\/webvideo-shared\/([a-f0-9]{32})\/([a-f0-9]{32})\/(.+)$/i.exec(url.pathname);
      if (!match) return;
      source = match[2];
      path = match[3];
    }
    return {
      source,
      parts: path.split('/').map((part) => {
        try {
          return decodeURIComponent(part);
        } catch {
          return part;
        }
      }),
    };
  } catch {
    return;
  }
}
function cameraClone(value) {
  return JSON.parse(JSON.stringify(value));
}
function cameraAdjustment(value = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('独立对象参数无效');
  const a = {
    ...(value.rotation !== undefined ? { rotation: value.rotation } : {}),
    offsetX: value.offsetX ?? 0,
    offsetY: value.offsetY ?? 0,
    scaleX: value.scaleX ?? 1,
    scaleY: value.scaleY ?? 1,
  };
  if (
    !Object.values(a).every((v) => typeof v === 'number' && Number.isFinite(v)) ||
    Math.abs(a.rotation ?? 0) > 7200000 ||
    Math.abs(a.offsetX) > 1000000 ||
    Math.abs(a.offsetY) > 1000000 ||
    a.scaleX < 0.01 ||
    a.scaleX > 100 ||
    a.scaleY < 0.01 ||
    a.scaleY > 100
  )
    throw Error('独立对象移动、旋转或缩放超出范围');
  return a;
}
function cameraPointAdjustment(points, index, target) {
  for (let i = index; i >= 0; i--)
    if (Object.prototype.hasOwnProperty.call(points[i].objects || {}, target))
      return cameraAdjustment(points[i].objects[target]);
  return cameraAdjustment();
}
function cameraNormalize(value) {
  const c = typeof value === 'string' ? JSON.parse(value) : value;
  if (!c || typeof c !== 'object' || Array.isArray(c) || c.version !== 1) throw Error('运镜配置版本或格式无效');
  if (!['objects', 'stage'].includes(c.scope) || !['move', 'restore', 'capture'].includes(c.action))
    throw Error('运镜模式无效');
  if (!['linear', 'easeIn', 'easeOut', 'easeInOut'].includes(c.ease)) throw Error('运镜缓动无效');
  const t = c.scope === 'stage' && !c.targets ? { background: false, figures: [] } : c.targets;
  if (
    !t ||
    typeof t.background !== 'boolean' ||
    (t.figures !== 'all' &&
      (!Array.isArray(t.figures) ||
        t.figures.length > 64 ||
        t.figures.some((id) => typeof id !== 'string' || !id.trim() || id.length > 100)))
  )
    throw Error('运镜对象无效');
  if (!Array.isArray(c.points) || c.points.length < 1 || c.points.length > 8) throw Error('运镜路径需要 1～8 段');
  const points = c.points.map((p) => {
    if (c.scope === 'stage' && p && typeof p === 'object') p = { height: 0.3, focus: 'point', target: '', ...p };
    if (!p || typeof p !== 'object') throw Error('运镜路径无效');
    for (const [k, lo, hi] of [
      ['zoom', 0.1, 10],
      ['x', -2, 3],
      ['y', -2, 3],
      ['duration', 0, 600000],
      ['height', 0, 1],
    ])
      if (typeof p[k] !== 'number' || !Number.isFinite(p[k]) || p[k] < lo || p[k] > hi)
        throw Error('运镜参数超出范围：' + k);
    if (
      !['point', 'figure'].includes(p.focus) ||
      typeof p.target !== 'string' ||
      p.target.length > 100 ||
      (p.focus === 'figure' && !p.target.trim())
    )
      throw Error('请选择取景人物');
    const zoomX = p.zoomX ?? p.zoom,
      zoomY = p.zoomY ?? p.zoom,
      offsetX = p.offsetX ?? 0,
      offsetY = p.offsetY ?? 0;
    if (
      ![zoomX, zoomY, offsetX, offsetY].every((v) => typeof v === 'number' && Number.isFinite(v)) ||
      zoomX < 0.1 ||
      zoomX > 10 ||
      zoomY < 0.1 ||
      zoomY > 10 ||
      Math.abs(offsetX) > 100000 ||
      Math.abs(offsetY) > 100000
    )
      throw Error('X／Y 移动或缩放超出范围');
    const point = {
      zoom: p.zoom,
      zoomX,
      zoomY,
      offsetX,
      offsetY,
      x: p.x,
      y: p.y,
      duration: Math.round(p.duration),
      focus: p.focus,
      target: p.target,
      height: p.height,
    };
    if (p.rotation !== undefined) {
      if (!Number.isFinite(p.rotation) || Math.abs(p.rotation) > 3600000) throw Error('旋转角度超出范围');
      point.rotation = p.rotation;
    }
    if (p.depth && typeof p.depth.id === 'string' && Number.isFinite(p.depth.bg) && Number.isFinite(p.depth.others))
      point.depth = {
        id: p.depth.id,
        bg: Math.min(30, Math.max(0, p.depth.bg)),
        others: Math.min(30, Math.max(0, p.depth.others)),
        ...(p.depth.all === true
          ? { all: true }
          : Array.isArray(p.depth.blurIds)
          ? { blurIds: p.depth.blurIds }
          : Array.isArray(p.depth.focusIds)
          ? { focusIds: p.depth.focusIds }
          : {}),
      };
    if (p.objects !== undefined) {
      if (
        !p.objects ||
        typeof p.objects !== 'object' ||
        Array.isArray(p.objects) ||
        Object.keys(p.objects).length > 128
      )
        throw Error('独立运镜对象无效');
      point.objects = Object.fromEntries(
        Object.entries(p.objects).map(([id, a]) => {
          if (!id.trim() || id.length > 100 || id === 'stage-main') throw Error('独立对象 ID 无效');
          return [id, cameraAdjustment(a)];
        }),
      );
    }
    return point;
  });
  if (
    c.scope === 'objects' &&
    !t.background &&
    Array.isArray(t.figures) &&
    !t.figures.length &&
    !points.some((p) => Object.keys(p.objects || {}).length) &&
    c.independent !== true
  )
    throw Error('请至少选择一个运镜对象');
  if (points.reduce((n, p) => n + p.duration, 0) > 3600000) throw Error('整段运镜最长 3600 秒');
  return {
    version: 1,
    scope: c.scope,
    action: c.action,
    restoreAll: c.restoreAll === true,
    ease: c.ease,
    targets: { background: t.background, figures: t.figures === 'all' ? 'all' : [...new Set(t.figures)] },
    points,
    ...(c.independent === true ? { independent: true } : {}),
  };
}
function cameraPoseGeometry(base, anchor, pose, size) {
  const zx = pose.zoomX ?? pose.zoom,
    zy = pose.zoomY ?? pose.zoom;
  return {
    ...(base.rotation != null || pose.rotation
      ? { rotation: (base.rotation || 0) + ((pose.rotation || 0) * Math.PI) / 180 }
      : {}),
    position: {
      x: zx * (anchor.x + base.position.x - pose.x * size.width) + size.width / 2 - anchor.x + (pose.offsetX || 0),
      y: zy * (anchor.y + base.position.y - pose.y * size.height) + size.height / 2 - anchor.y + (pose.offsetY || 0),
    },
    scale: { x: base.scale.x * zx, y: base.scale.y * zy },
  };
}
function cameraObjectPose(base, anchor, pose, adjustment, size) {
  const a = cameraAdjustment(adjustment),
    zx = pose.zoomX ?? pose.zoom,
    zy = pose.zoomY ?? pose.zoom,
    zoomX = zx * a.scaleX,
    zoomY = zy * a.scaleY;
  return {
    ...pose,
    ...(a.rotation != null ? { rotation: (pose.rotation || 0) + a.rotation } : {}),
    zoom: Math.sqrt(zoomX * zoomY),
    zoomX,
    zoomY,
    offsetX:
      (pose.offsetX || 0) + zx * a.offsetX + zx * (1 - a.scaleX) * (anchor.x + base.position.x - pose.x * size.width),
    offsetY:
      (pose.offsetY || 0) +
      zy * a.offsetY +
      zy * (1 - a.scaleY) * (anchor.y + base.position.y - pose.y * size.height),
  };
}
function cameraAdjustmentForGeometry(base, anchor, pose, current, size) {
  const zx = pose.zoomX ?? pose.zoom,
    zy = pose.zoomY ?? pose.zoom;
  return cameraAdjustment({
    offsetX:
      pose.x * size.width +
      (anchor.x + current.position.x - size.width / 2 - (pose.offsetX || 0)) / zx -
      anchor.x -
      base.position.x,
    offsetY:
      pose.y * size.height +
      (anchor.y + current.position.y - size.height / 2 - (pose.offsetY || 0)) / zy -
      anchor.y -
      base.position.y,
    ...(pose.rotation || (current.rotation || 0) !== (base.rotation || 0)
      ? { rotation: (((current.rotation || 0) - (base.rotation || 0)) * 180) / Math.PI - (pose.rotation || 0) }
      : {}),
    scaleX: current.scale.x / (base.scale.x * zx),
    scaleY: current.scale.y / (base.scale.y * zy),
  });
}
const HCM_POINT = { zoom: 1, x: 0.5, y: 0.5, duration: 1200, focus: 'point', target: '', height: 0.3 };
const HCM_DEFAULT = {
  version: 1,
  scope: 'objects',
  action: 'move',
  restoreAll: false,
  ease: 'easeInOut',
  independent: true,
  targets: { background: false, figures: [] },
  points: [HCM_POINT],
};
const hcmPresets = () => [
  ['push', t`缓慢推近`],
  ['pull', t`缓慢拉远`],
  ['left', t`向左取景`],
  ['right', t`向右取景`],
  ['up', t`向上取景`],
  ['down', t`向下取景`],
  ['actor', t`人物特写`],
  ['cross', t`从左移向右`],
  ['restore', t`恢复全部运镜`],
  ['capture', t`记录当前构图`],
];
function hcmCommand(config, sentence = {}, mode) {
  const c = cameraNormalize(config),
    args = (sentence.args || []).filter((a) => !['next', 'continue', 'keep'].includes(a.key));
  const flags =
    typeof mode === 'object'
      ? mode
      : mode === 'parallel'
      ? { keep: true, next: true, autoContinue: false }
      : mode === 'auto'
      ? { keep: false, next: false, autoContinue: true }
      : mode === 'click'
      ? { keep: false, next: false, autoContinue: false }
      : hcmFlags(sentence);
  if (c.action === 'capture') args.push({ key: 'next', value: true });
  else {
    if (flags.keep) args.push({ key: 'keep', value: true });
    if (flags.next) args.push({ key: 'next', value: true });
    else if (flags.autoContinue) args.push({ key: 'continue', value: true });
  }
  const suffix = args
    .map((a) => (a.value === true ? ' -' + a.key : a.value === false ? '' : ' -' + a.key + '=' + String(a.value)))
    .join('');
  return (
    'setCamera:' + JSON.stringify(c) + suffix + ';' + (sentence.inlineComment ? ' ' + sentence.inlineComment : '')
  );
}
function hcmFlags(sentence) {
  return {
    keep: getArgByKey(sentence, 'keep') === true,
    next: getArgByKey(sentence, 'next') === true,
    autoContinue: getArgByKey(sentence, 'continue') === true,
  };
}
function hcmMovePoint(config, index, dx, dy, lockX = false, lockY = false) {
  const c = cameraClone(config),
    p = c.points[index];
  if (!lockX) p.offsetX = Math.max(-100000, Math.min(100000, (p.offsetX || 0) + dx));
  if (!lockY) p.offsetY = Math.max(-100000, Math.min(100000, (p.offsetY || 0) + dy));
  return c;
}
function hcmScalePoint(config, index, factor, x, y, size) {
  const c = cameraClone(config),
    p = c.points[index],
    oldX = p.zoomX ?? p.zoom,
    oldY = p.zoomY ?? p.zoom,
    zx = Math.max(0.1, Math.min(10, oldX * factor)),
    zy = Math.max(0.1, Math.min(10, oldY * factor)),
    rx = zx / oldX,
    ry = zy / oldY;
  p.offsetX = Math.max(-100000, Math.min(100000, (x - size.width / 2) * (1 - rx) + (p.offsetX || 0) * rx));
  p.offsetY = Math.max(-100000, Math.min(100000, (y - size.height / 2) * (1 - ry) + (p.offsetY || 0) * ry));
  p.zoomX = zx;
  p.zoomY = zy;
  p.zoom = Math.sqrt(zx * zy);
  return c;
}
function hcmViewWheel(view, factor, x, y) {
  const zoom = Math.max(0.25, Math.min(4, view.zoom * factor)),
    ratio = zoom / view.zoom;
  return { zoom, x: x - ratio * (x - view.x), y: y - ratio * (y - view.y) };
}
function hcmParticipates(config, id) {
  return id === 'bg-main'
    ? config.targets.background
    : config.targets.figures === 'all' || config.targets.figures.includes(id);
}
function hcmPointObject(config, index, id) {
  const p = config.points[index],
    a = cameraPointAdjustment(config.points, index, id),
    zx = p.zoomX ?? p.zoom,
    zy = p.zoomY ?? p.zoom;
  return {
    ...p,
    rotation: (p.rotation || 0) + (a.rotation || 0),
    zoom: Math.sqrt(zx * zy * a.scaleX * a.scaleY),
    zoomX: zx * a.scaleX,
    zoomY: zy * a.scaleY,
    offsetX: (p.offsetX || 0) + zx * a.offsetX,
    offsetY: (p.offsetY || 0) + zy * a.offsetY,
  };
}
function hcmStoreObject(config, index, id, adjustment) {
  const p = config.points[index];
  p.objects = { ...p.objects, [id]: cameraAdjustment(adjustment) };
}
function hcmPrepareObjects(config, ids, context) {
  const c = cameraNormalize(config);
  for (const id of ids) {
    if (hcmParticipates(c, id) || c.points.some((p) => Object.prototype.hasOwnProperty.call(p.objects || {}, id)))
      continue;
    const object = context?.objects.find((o) => o.id === id),
      track = context?.plan.tracks.find((t) => t.target === id);
    if (object && track)
      c.points.forEach((p, i) =>
        hcmStoreObject(
          c,
          i,
          id,
          cameraAdjustmentForGeometry(
            track.base,
            track.anchor,
            context.plan.poses[i],
            object.transform,
            context.size,
          ),
        ),
      );
  }
  return c;
}
function hcmWholeConfig(config, context) {
  const c = hcmPrepareObjects(config, context?.objects.map((o) => o.id) || [], context);
  c.targets = { background: true, figures: 'all' };
  return c;
}
function hcmEditObjects(config, index, ids, key, value, linked, context) {
  const c = hcmPrepareObjects(config, ids, context),
    p = c.points[index],
    zx = p.zoomX ?? p.zoom,
    zy = p.zoomY ?? p.zoom;
  for (const id of ids) {
    const a = cameraPointAdjustment(c.points, index, id);
    if (key === 'zoom') {
      a.scaleX = value / zx;
      a.scaleY = value / zy;
    }
    if (key === 'zoomX' || key === 'zoomY') {
      a[key === 'zoomX' ? 'scaleX' : 'scaleY'] = value / (key === 'zoomX' ? zx : zy);
      if (linked) a[key === 'zoomX' ? 'scaleY' : 'scaleX'] = value / (key === 'zoomX' ? zy : zx);
    }
    if (key === 'rotation') a.rotation = value - (p.rotation || 0);
    if (key === 'offsetX') a.offsetX = (value - (p.offsetX || 0)) / zx;
    if (key === 'offsetY') a.offsetY = (value - (p.offsetY || 0)) / zy;
    hcmStoreObject(c, index, id, a);
  }
  return c;
}
function hcmMoveObjects(config, index, ids, dx, dy, lockX, lockY, context) {
  const c = hcmPrepareObjects(config, ids, context),
    p = c.points[index];
  for (const id of ids) {
    const a = cameraPointAdjustment(c.points, index, id);
    if (!lockX) a.offsetX += dx / (p.zoomX ?? p.zoom);
    if (!lockY) a.offsetY += dy / (p.zoomY ?? p.zoom);
    hcmStoreObject(c, index, id, a);
  }
  return c;
}
function hcmScaleObjects(config, index, ids, factor, x, y, context) {
  const c = hcmPrepareObjects(config, ids, context),
    p = c.points[index];
  if (!context) throw Error('请先载入画面再用鼠标缩放对象');
  for (const id of ids) {
    const a = cameraPointAdjustment(c.points, index, id),
      track = context.plan.tracks.find((t) => t.target === id);
    if (!track) continue;
    const g = cameraPoseGeometry(
        track.base,
        track.anchor,
        cameraObjectPose(track.base, track.anchor, context.plan.poses[index], a, context.size),
        context.size,
      ),
      oldX = (p.zoomX ?? p.zoom) * a.scaleX,
      oldY = (p.zoomY ?? p.zoom) * a.scaleY,
      rx = Math.max(0.1, Math.min(10, oldX * factor)) / oldX,
      ry = Math.max(0.1, Math.min(10, oldY * factor)) / oldY;
    a.scaleX *= rx;
    a.scaleY *= ry;
    a.offsetX += ((track.anchor.x + g.position.x - x) * (rx - 1)) / (p.zoomX ?? p.zoom);
    a.offsetY += ((track.anchor.y + g.position.y - y) * (ry - 1)) / (p.zoomY ?? p.zoom);
    hcmStoreObject(c, index, id, a);
  }
  return c;
}
function hcmChooseObjects(selection, id, additive) {
  return {
    mode: 'selection',
    ids: additive
      ? selection.ids.includes(id)
        ? selection.ids.filter((v) => v !== id)
        : [...selection.ids, id]
      : [id],
  };
}
function hcmRuntime() {
  try {
    return document.getElementById('gamePreviewIframe')?.contentWindow?.WebGALCamera;
  } catch (_) {
    return null;
  }
}
function hcmBlankFigure(parameters) {
  return (
    'changeFigure: -transform=' +
    JSON.stringify(parameters.transform) +
    (parameters.position === 'center' ? '' : ' -' + parameters.position) +
    ';'
  );
}
function hcmPreset(key, current, actors) {
  const c = cameraClone(current),
    objects = cameraClone(c.points[0].objects || {});
  c.action = 'move';
  c.restoreAll = false;
  c.points = [{ ...HCM_POINT }];
  const p = c.points[0];
  if (key === 'push') {
    p.zoom = 1.3;
    p.duration = 1800;
  } else if (key === 'pull') {
    p.zoom = 0.85;
    p.duration = 1800;
  } else if (key === 'left') {
    p.zoom = 1.2;
    p.x = 0.35;
  } else if (key === 'right') {
    p.zoom = 1.2;
    p.x = 0.65;
  } else if (key === 'up') {
    p.zoom = 1.2;
    p.y = 0.35;
  } else if (key === 'down') {
    p.zoom = 1.2;
    p.y = 0.65;
  } else if (key === 'actor') {
    p.zoom = 1.6;
    p.focus = actors.length ? 'figure' : 'point';
    p.target = actors[0]?.id || '';
  } else if (key === 'cross') {
    c.points = [
      { ...HCM_POINT, zoom: 1.2, x: 0.35, duration: 800 },
      { ...HCM_POINT, zoom: 1.2, x: 0.65, duration: 2200 },
    ];
  } else if (key === 'restore') {
    c.action = 'restore';
    c.restoreAll = true;
    p.zoom = 1;
    p.duration = 1000;
  } else if (key === 'capture') {
    c.action = 'capture';
    p.zoom = 1;
    p.duration = 0;
  }
  c.points = c.points.map((p) => ({
    ...p,
    zoomX: p.zoom,
    zoomY: p.zoom,
    offsetX: 0,
    offsetY: 0,
    ...(Object.keys(objects).length ? { objects: cameraClone(objects) } : {}),
  }));
  return c;
}
function CameraNumber(props) {
  const format = (value) => String(Number(Number(value).toFixed(3)));
  const h = React.createElement,
    [text, setText] = React.useState(format(props.value)),
    editing = React.useRef(false);
  React.useEffect(() => {
    if (!editing.current) setText(format(props.value));
  }, [props.value]);
  const commit = () => {
    editing.current = false;
    const value = Number(text);
    if (text.trim() && Number.isFinite(value)) {
      const v = Math.max(props.min, Math.min(props.max, value));
      props.onChange(v);
      setText(String(v));
    } else setText(String(props.value));
  };
  return h('input', {
    type: 'number',
    value: text,
    'aria-label': props.label,
    min: props.min,
    max: props.max,
    step: props.step || 1,
    disabled: props.disabled,
    onFocus: () => {
      editing.current = true;
    },
    onChange: (e) => setText(e.target.value),
    onBlur: commit,
    onKeyDown: (e) => {
      if (e.key === 'Enter') e.currentTarget.blur();
    },
    title: props.min + '～' + props.max,
  });
}
function CameraCard(props) {
  const h = React.createElement,
    initial = () => {
      try {
        return cameraNormalize(props.sentence.content);
      } catch (_) {
        return cameraClone(HCM_DEFAULT);
      }
    };
  const [config, setConfig] = React.useState(initial),
    [open, setOpen] = React.useState(false),
    [selected, setSelected] = React.useState(0),
    [actors, setActors] = React.useState([]),
    [preset, setPreset] = React.useState(''),
    [error, setError] = React.useState(''),
    [notice, setNotice] = React.useState(''),
    [time, setTime] = React.useState(0),
    [playing, setPlaying] = React.useState(false),
    [loading, setLoading] = React.useState(false),
    [flags, setFlags] = React.useState(() => hcmFlags(props.sentence));
  const [lockX, setLockX] = React.useState(false),
    [lockY, setLockY] = React.useState(false),
    [linkedScale, setLinkedScale] = React.useState(true),
    [tool, setTool] = React.useState('select'),
    [view, setView] = React.useState({ zoom: 1, x: 0, y: 0 }),
    [boxes, setBoxes] = React.useState([]),
    [guides, setGuides] = React.useState(true),
    [stageSize, setStageSize] = React.useState({ width: 1920, height: 1080 }),
    [selection, setSelection] = React.useState({ mode: 'selection', ids: [] });
  const [fitted, setFitted] = React.useState({ width: 480, height: 270 }),
    previewReady = React.useRef(false);
  const [referenceId, setReferenceId] = React.useState(''),
    [creating, setCreating] = React.useState(false),
    calculation = React.useRef({}),
    creatingRef = React.useRef(false);
  const theme = useEditorStore.use.isDarkMode() ? 'dark' : 'light',
    ref = React.useRef(config),
    sentenceRef = React.useRef(props.sentence),
    canvasRef = React.useRef(null),
    raf = React.useRef(0),
    loadTimer = React.useRef(0),
    loadToken = React.useRef(0),
    owner = React.useRef(createId()),
    flagsRef = React.useRef(flags),
    viewerRef = React.useRef(null),
    pointer = React.useRef(null),
    viewRef = React.useRef(view),
    spaceHeld = React.useRef(false),
    selectionRef = React.useRef(selection);
  const point = config.points[Math.min(selected, config.points.length - 1)],
    duration =
      config.action === 'capture'
        ? 0
        : config.action === 'restore'
        ? config.points[0].duration
        : config.points.reduce((n, p) => n + p.duration, 0);
  const setEditing = (next) => {
    selectionRef.current = next;
    setSelection(next);
    const id = next.ids.filter((id) => id !== 'bg-main').at(-1);
    if (id) setReferenceId(id);
  };
  const contextFor = (c) => {
    try {
      const api = hcmRuntime(),
        data = api?.objects();
      if (!data) return null;
      return { ...data, plan: api.plan({ ...cameraClone(c), targets: { background: true, figures: 'all' } }) };
    } catch (_) {
      return null;
    }
  };
  const whole = config.scope === 'stage' || selection.mode === 'all',
    editingEnabled = whole || selection.ids.length > 0,
    displayConfig =
      whole || !selection.ids.length ? config : hcmPrepareObjects(config, selection.ids, contextFor(config)),
    displayPoint =
      whole || !selection.ids.length
        ? point
        : hcmPointObject(displayConfig, Math.min(selected, config.points.length - 1), selection.ids[0]);
  const stop = () => {
    cancelAnimationFrame(raf.current);
    raf.current = 0;
    setPlaying(false);
  };
  const clear = () => {
    stop();
    clearTimeout(loadTimer.current);
    loadToken.current++;
    if (window.__HCM_PREVIEW_OWNER === owner.current) {
      hcmRuntime()?.clearPreview();
      delete window.__HCM_PREVIEW_OWNER;
    }
  };
  React.useEffect(
    () => () => {
      cancelAnimationFrame(raf.current);
      clearTimeout(loadTimer.current);
      loadToken.current++;
      if (window.__HCM_PREVIEW_OWNER === owner.current) {
        hcmRuntime()?.clearPreview();
        delete window.__HCM_PREVIEW_OWNER;
      }
    },
    [],
  );
  React.useEffect(() => {
    sentenceRef.current = props.sentence;
    if (!open) {
      flagsRef.current = hcmFlags(props.sentence);
      setFlags(flagsRef.current);
    }
  }, [props.sentence, open]);
  React.useEffect(() => {
    try {
      const c = cameraNormalize(props.sentence.content);
      ref.current = c;
      setConfig(c);
      setError('');
      setSelected((i) => Math.min(i, c.points.length - 1));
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
          if (s.startLine >= props.sentence.startLine) break;
          if (s.command !== commandType.changeFigure) continue;
          const id = getArgByKey(s, 'id'),
            position =
              ['left', 'right', 'left13', 'right13', 'left14', 'right14'].find((k) => getArgByKey(s, k) === true) ||
              'center',
            key =
              id !== undefined && id !== null && typeof id !== 'boolean' && String(id).trim()
                ? String(id)
                : 'fig-' + position;
          if (!s.content || s.content === 'none' || getArgByKey(s, 'clear') === true) found.delete(key);
          else {
            const label = WebVideoFormatFigureReference(s.content, true);
            found.set(key, { id: key, name: label === s.content ? s.content.split('/')[0] || s.content : label });
          }
        }
        for (const id of [
          ...(config.targets.figures === 'all' ? [] : config.targets.figures),
          ...new Set(config.points.flatMap((p) => Object.keys(p.objects || {})).filter((id) => id !== 'bg-main')),
        ])
          if (!found.has(id)) found.set(id, { id, name: t`指定对象` });
        setActors([...found.values()]);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [props.targetPath, props.sentence.startLine, open]);
  React.useEffect(() => {
    if (!open) return;
    let frame = 0,
      last = 0;
    const draw = (now) => {
      frame = requestAnimationFrame(draw);
      if (now - last < 60) return;
      last = now;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      try {
        const src = document.getElementById('gamePreviewIframe')?.contentDocument?.getElementById('pixiCanvas'),
          api = hcmRuntime();
        if (src?.width && previewReady.current) {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
          if (api?.objects && now % 250 < 70) {
            const data = api.objects();
            setBoxes(data.objects);
            setStageSize((old) =>
              old.width === data.size.width && old.height === data.size.height ? old : data.size,
            );
          }
          return;
        }
      } catch (_) {}
      ctx.fillStyle = '#181b20';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#aaa';
      ctx.textAlign = 'center';
      ctx.font = '20px Microsoft YaHei';
      ctx.fillText('载入本句运镜前画面后可以拖动、缩放', canvas.width / 2, canvas.height / 2);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [open]);
  const show = (c, at) => {
    if (!previewReady.current) return null;
    try {
      const api = hcmRuntime();
      if (api?.version !== '1.2.1') throw Error(t`请刷新游戏预览以载入新版便捷运镜`);
      window.__HCM_PREVIEW_OWNER = owner.current;
      const result = api.preview(c, at);
      setTime(at);
      setNotice(
        result.targets.length
          ? '完整构图预览：' + result.targets.length + ' 个对象；切换选择保留其他对象的调整'
          : c.points.some((p) => p.depth)
          ? t`正在预览局部景深，无需选择运镜对象`
          : t`尚未调整对象，当前构图保持原样；请选择对象或开启整体联动`,
      );
      return result;
    } catch (e) {
      setNotice(e.message);
      return null;
    }
  };
  const endTime = (c, index) =>
    c.action === 'capture'
      ? 0
      : c.action === 'restore'
      ? c.points[0].duration
      : c.points.slice(0, index + 1).reduce((n, p) => n + p.duration, 0);
  const change = (c, index = selected, commit = !open, forcePreview = false) => {
    stop();
    ref.current = c;
    setConfig(c);
    setPreset('');
    setSelected(Math.min(index, c.points.length - 1));
    try {
      cameraNormalize(c);
      setError('');
      if (commit) props.onSubmit(hcmCommand(c, sentenceRef.current, flagsRef.current));
      else if (forcePreview || hcmRuntime()?.status().preview) show(c, endTime(c, index));
    } catch (e) {
      setError(e.message);
      if (!commit) hcmRuntime()?.clearPreview();
    }
  };
  const edit = (key, value) => {
    try {
      const geometryKeys = ['zoom', 'zoomX', 'zoomY', 'offsetX', 'offsetY', 'rotation'],
        s = selectionRef.current;
      if (geometryKeys.includes(key) && ref.current.scope === 'objects' && s.mode !== 'all') {
        if (!s.ids.length) {
          setNotice('请先选择背景或立绘，或者明确开启整体联动');
          return;
        }
        change(
          hcmEditObjects(ref.current, selected, s.ids, key, value, linkedScale, contextFor(ref.current)),
          selected,
          false,
          true,
        );
        return;
      }
      const c =
          ref.current.scope === 'objects' && s.mode === 'all' && key !== 'duration' && key !== 'depth'
            ? hcmWholeConfig(ref.current, contextFor(ref.current))
            : cameraClone(ref.current),
        p = c.points[selected];
      p[key] = value;
      if (key === 'zoom') {
        p.zoomX = value;
        p.zoomY = value;
      }
      if (key === 'zoomX' || key === 'zoomY') {
        if (linkedScale) p[key === 'zoomX' ? 'zoomY' : 'zoomX'] = value;
        p.zoom = Math.sqrt((p.zoomX ?? p.zoom) * (p.zoomY ?? p.zoom));
      }
      change(c, selected, false, true);
    } catch (e) {
      setError(e.message);
    }
  };
  const global = (key, value) => change({ ...cameraClone(ref.current), [key]: value }, selected, false);
  const pick = (key) => {
    if (!key) return;
    if (key === 'restore' && !clearing) priorCamera.current = ref.current;
    const c = hcmPreset(key, hcmWholeConfig(ref.current, contextFor(ref.current)), actors);
    setEditing({ ...selectionRef.current, mode: 'all' });
    setTool('move');
    change(c, 0, !open);
    setPreset(key);
  };
  const cancel = () => {
    clear();
    setLoading(false);
    try {
      const c = cameraNormalize(sentenceRef.current.content);
      ref.current = c;
      setConfig(c);
      setSelected((i) => Math.min(i, c.points.length - 1));
      setPreset('');
      setError('');
    } catch (_) {}
    setOpen(false);
    setTime(0);
  };
  const save = () => {
    try {
      const c = cameraNormalize(ref.current);
      clear();
      props.onSubmit(hcmCommand(c, sentenceRef.current, flagsRef.current));
      setOpen(false);
      setTime(0);
      setNotice('运镜已写入当前句子');
    } catch (e) {
      setError(e.message);
    }
  };
  const load = () => {
    clear();
    previewReady.current = false;
    pointer.current = null;
    setLoading(true);
    setTime(0);
    setBoxes([]);
    setNotice('正在载入这条运镜之前的画面…');
    const token = ++loadToken.current,
      previous = EditorPreviewClient.getLastStageSnapshot(),
      line = props.sentence.startLine,
      scene = normalizeSceneName(props.targetPath);
    if (
      !EditorPreviewClient.sendSyncScene({
        scenePath: props.targetPath,
        lineNumber: line + 1,
        lineCommandString: 'wait:0;',
        force: true,
        settleMode: 'immediate',
        stopBeforeTarget: true,
      })
    ) {
      setLoading(false);
      setNotice('游戏预览尚未连接，请开启预览窗口后重新载入');
      return;
    }
    const started = Date.now();
    const poll = () => {
      if (token !== loadToken.current) return;
      const status = hcmRuntime()?.status(),
        snapshot = EditorPreviewClient.getLastStageSnapshot();
      if (snapshot !== previous && snapshot?.sceneName === scene && snapshot.sentenceId === line && status?.ready) {
        previewReady.current = true;
        setLoading(false);
        setActors(status.actors);
        setStageSize(status.size);
        show(ref.current, 0);
        return;
      }
      if (Date.now() - started > 15000) {
        setLoading(false);
        setNotice('尚未载入本句之前的画面，请确认预览加载完成后重试');
        return;
      }
      loadTimer.current = setTimeout(poll, 100);
    };
    loadTimer.current = setTimeout(poll, 150);
  };
  React.useEffect(() => {
    if (open) load();
  }, [open, props.targetPath, props.sentence.startLine]);
  React.useEffect(() => {
    if (!open || !loading) return;
    const token = loadToken.current,
      onReady = ({ ready }) => {
        if (ready && token === loadToken.current && !previewReady.current) load();
      };
    eventBus.on('editor-preview:ready', onReady);
    return () => eventBus.off('editor-preview:ready', onReady);
  }, [open, loading, props.targetPath, props.sentence.startLine]);
  const play = () => {
    stop();
    const c = cameraClone(ref.current);
    if (!show(c, 0)) return;
    const total = endTime(c, c.points.length - 1),
      start = performance.now();
    setPlaying(true);
    const tick = (now) => {
      const at = Math.min(total, now - start);
      if (!show(c, at)) {
        stop();
        return;
      }
      if (at >= total) {
        setPlaying(false);
        raf.current = 0;
        return;
      }
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
  };
  const field = (label, control) => h('label', { className: 'hcm-field' }, h('span', null, label), control);
  const select = (label, value, options, onChange, disabled = false) =>
    field(
      label,
      h(
        'select',
        { 'aria-label': label, value, disabled, onChange: (e) => onChange(e.target.value) },
        options.map(([v, text]) => h('option', { key: v, value: v }, text)),
      ),
    );
  const number = (label, key, min, max, mult = 1, step = 1, rangeMin = min, rangeMax = max) => {
    const isGeometry = ['zoom', 'zoomX', 'zoomY', 'offsetX', 'offsetY', 'rotation'].includes(key),
      value = (isGeometry ? displayPoint : point)[key] ?? 0,
      disabled = isGeometry && !editingEnabled,
      mixed =
        isGeometry &&
        !whole &&
        selection.ids.some((id) => Math.abs(hcmPointObject(displayConfig, selected, id)[key] - value) > 0.00001);
    return field(
      label,
      h(
        'div',
        null,
        mixed && h('small', { className: 'hcm-mixed' }, t`所选对象值不同；修改将统一本项`),
        h(
          'div',
          { className: 'hcm-number-slider' },
          h('input', {
            type: 'range',
            'aria-label': label + '滑块',
            min: rangeMin,
            max: rangeMax,
            step,
            disabled,
            value: Math.max(rangeMin, Math.min(rangeMax, value * mult)),
            onChange: (e) => edit(key, Number(e.target.value) / mult),
          }),
          h(CameraNumber, {
            label,
            value: value * mult,
            min,
            max,
            step,
            disabled,
            onChange: (v) => edit(key, v / mult),
          }),
        ),
      ),
    );
  };
  const clearing = config.action === 'restore' && config.restoreAll,
    priorCamera = React.useRef(null);
  const toggleClear = (on) => {
    if (on) {
      priorCamera.current = ref.current;
      const c = hcmPreset('restore', HCM_DEFAULT, actors);
      c.ease = ref.current.ease;
      c.points[0].duration = 0;
      change(c, 0);
    } else {
      change(priorCamera.current || cameraClone(HCM_DEFAULT), 0);
      priorCamera.current = null;
    }
  };
  const quick = select(t`整体运镜方案`, clearing ? 'restore' : preset, [['', t`自定义路径`], ...hcmPresets()], pick);
  const flag = (key, value) => {
    const next = { ...flagsRef.current, [key]: value };
    if (key === 'next' && value) next.autoContinue = false;
    if (key === 'autoContinue' && value) next.next = false;
    flagsRef.current = next;
    setFlags(next);
    if (!open)
      try {
        props.onSubmit(hcmCommand(ref.current, sentenceRef.current, next));
      } catch (e) {
        setError(e.message);
      }
  };
  const execution = h(
    'div',
    { className: 'hcm-execution' },
    h(
      'label',
      { className: 'hcm-check' },
      h('input', { type: 'checkbox', checked: flags.keep, onChange: (e) => flag('keep', e.target.checked) }),
      t`跨语句动画`,
    ),
    h(
      'label',
      { className: 'hcm-check' },
      h('input', { type: 'checkbox', checked: flags.next, onChange: (e) => flag('next', e.target.checked) }),
      t`连续执行`,
    ),
    h(
      'label',
      { className: 'hcm-check' },
      h('input', {
        type: 'checkbox',
        checked: flags.autoContinue,
        disabled: flags.next,
        onChange: (e) => flag('autoContinue', e.target.checked),
      }),
      t`结束后自动继续`,
    ),
    flags.next && !flags.keep && h('p', { className: 'hcm-help' }, t`需要镜头在下一句继续运动时，请开启跨语句动画。`),
  );
  const setObservation = (value) => {
    viewRef.current = value;
    setView(value);
  };
  const selectedObject = (object) => whole || selection.ids.includes(object.id);
  const hitAt = (clientX, clientY) => {
    if (ref.current.scope !== 'objects' || ref.current.action !== 'move') return;
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = ((clientX - rect.left) / rect.width) * stageSize.width,
      y = ((clientY - rect.top) / rect.height) * stageSize.height;
    return hcmRuntime()
      ?.objects?.()
      .objects.slice()
      .reverse()
      .find(
        (o) =>
          x >= o.bounds.x && x <= o.bounds.x + o.bounds.width && y >= o.bounds.y && y <= o.bounds.y + o.bounds.height,
      )?.id;
  };
  const pointerDown = (e) => {
    if (!previewReady.current) return;
    if (e.button !== 0 && e.button !== 1) return;
    e.preventDefault();
    e.currentTarget.focus();
    e.currentTarget.setPointerCapture(e.pointerId);
    const pan = e.button === 1 || spaceHeld.current;
    if (
      !pan &&
      ref.current.scope === 'objects' &&
      (e.shiftKey || (selectionRef.current.mode !== 'all' && (tool === 'select' || !selectionRef.current.ids.length)))
    ) {
      const hit = hitAt(e.clientX, e.clientY);
      if (hit) {
        setEditing(hcmChooseObjects(selectionRef.current, hit, e.shiftKey));
        if (tool === 'select' && !e.shiftKey) setTool('move');
      } else if (!e.shiftKey) setEditing({ mode: 'selection', ids: [] });
    }
    const rect = canvasRef.current?.getBoundingClientRect(),
      s = selectionRef.current,
      all = ref.current.scope === 'stage' || s.mode === 'all',
      context = contextFor(ref.current);
    pointer.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      pan,
      scale: tool === 'scale',
      view: { ...viewRef.current },
      config:
        all && ref.current.scope === 'objects' ? hcmWholeConfig(ref.current, context) : cameraClone(ref.current),
      rect,
      dragged: false,
      all,
      ids: [...s.ids],
      context,
      selectOnly: e.shiftKey,
    };
  };
  const pointerMove = (e) => {
    const p = pointer.current;
    if (!p || p.id !== e.pointerId) return;
    const dx = e.clientX - p.x,
      dy = e.clientY - p.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) p.dragged = true;
    if (p.pan) {
      setObservation({ ...p.view, x: p.view.x + dx, y: p.view.y + dy });
      return;
    }
    if (p.selectOnly || !p.dragged || ref.current.action !== 'move' || !p.rect) return;
    if (!p.all && !p.ids.length) {
      setNotice(t`请先选择对象；需要一起拖动时请开启整体联动`);
      return;
    }
    try {
      if (p.scale) {
        const factor = Math.exp(-dy * 0.005),
          x = ((p.x - p.rect.left) / p.rect.width) * stageSize.width,
          y = ((p.y - p.rect.top) / p.rect.height) * stageSize.height;
        change(
          p.all
            ? hcmScalePoint(p.config, selected, factor, x, y, stageSize)
            : hcmScaleObjects(p.config, selected, p.ids, factor, x, y, p.context),
          selected,
          false,
          true,
        );
        return;
      }
      const mx = (dx / p.rect.width) * stageSize.width,
        my = (dy / p.rect.height) * stageSize.height;
      change(
        p.all
          ? hcmMovePoint(p.config, selected, mx, my, lockX, lockY)
          : hcmMoveObjects(p.config, selected, p.ids, mx, my, lockX, lockY, p.context),
        selected,
        false,
        true,
      );
    } catch (error) {
      setNotice(error.message);
    }
  };
  const pointerUp = (e) => {
    const p = pointer.current;
    if (!p || p.id !== e.pointerId) return;
    pointer.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };
  const wheel = (e) => {
    e.preventDefault();
    if (!previewReady.current) return;
    const factor = Math.exp(-Math.max(-200, Math.min(200, e.deltaY)) * 0.002),
      rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    if ((e.ctrlKey || tool === 'scale') && ref.current.action === 'move') {
      const s = selectionRef.current,
        all = ref.current.scope === 'stage' || s.mode === 'all';
      if (!all && !s.ids.length) {
        setNotice(t`请先选择对象；需要一起缩放时请开启整体联动`);
        return;
      }
      const context = contextFor(ref.current),
        c = all && ref.current.scope === 'objects' ? hcmWholeConfig(ref.current, context) : ref.current,
        x = ((e.clientX - rect.left) / rect.width) * stageSize.width,
        y = ((e.clientY - rect.top) / rect.height) * stageSize.height;
      try {
        change(
          all
            ? hcmScalePoint(c, selected, factor, x, y, stageSize)
            : hcmScaleObjects(c, selected, s.ids, factor, x, y, context),
          selected,
          false,
          true,
        );
      } catch (error) {
        setNotice(error.message);
      }
      return;
    }
    const pane = viewerRef.current.getBoundingClientRect();
    setObservation(
      hcmViewWheel(
        viewRef.current,
        factor,
        e.clientX - pane.left - pane.width / 2,
        e.clientY - pane.top - pane.height / 2,
      ),
    );
  };
  React.useEffect(() => {
    const node = viewerRef.current;
    if (!open || !node) return;
    node.addEventListener('wheel', wheel, { passive: false });
    return () => node.removeEventListener('wheel', wheel);
  }, [open, selected, tool, stageSize.width, stageSize.height]);
  React.useEffect(() => {
    const node = viewerRef.current;
    if (!open || !node) return;
    const fit = () => {
      const width = Math.min(node.clientWidth, (node.clientHeight * stageSize.width) / stageSize.height);
      setFitted({ width, height: (width * stageSize.height) / stageSize.width });
    };
    const observer = new ResizeObserver(fit);
    observer.observe(node);
    fit();
    return () => observer.disconnect();
  }, [open, stageSize.width, stageSize.height]);
  const viewerHeight = (960 * stageSize.height) / stageSize.width;
  const tools = h(
    'div',
    { className: 'hcm-work-tools' },
    h(
      'button',
      {
        type: 'button',
        'aria-pressed': tool === 'select',
        disabled: config.scope === 'stage',
        onClick: () => {
          setTool('select');
          setEditing({ ...selectionRef.current, mode: 'selection' });
        },
      },
      t`选择对象`,
    ),
    h('button', { type: 'button', 'aria-pressed': tool === 'move', onClick: () => setTool('move') }, t`移动对象`),
    h('button', { type: 'button', 'aria-pressed': tool === 'scale', onClick: () => setTool('scale') }, t`缩放对象`),
    h(
      'label',
      { className: 'hcm-check' },
      h('input', { type: 'checkbox', checked: lockX, onChange: (e) => setLockX(e.target.checked) }),
      t`锁定 X`,
    ),
    h(
      'label',
      { className: 'hcm-check' },
      h('input', { type: 'checkbox', checked: lockY, onChange: (e) => setLockY(e.target.checked) }),
      t`锁定 Y`,
    ),
    h(
      'label',
      { className: 'hcm-check' },
      h('input', { type: 'checkbox', checked: guides, onChange: (e) => setGuides(e.target.checked) }),
      t`三分线`,
    ),
  );
  const viewer = h(
    'div',
    {
      ref: viewerRef,
      className: 'hcm-viewer',
      tabIndex: 0,
      'aria-label': t`运镜交互工作区`,
      style: { height: Math.min(360, Math.max(180, window.innerHeight - 560)) + 'px' },
      onPointerDown: pointerDown,
      onPointerMove: pointerMove,
      onPointerUp: pointerUp,
      onPointerCancel: () => {
        pointer.current = null;
      },
      onKeyDown: (e) => {
        if (e.code === 'Space') {
          e.preventDefault();
          spaceHeld.current = true;
        }
      },
      onKeyUp: (e) => {
        if (e.code === 'Space') spaceHeld.current = false;
      },
      onBlur: () => {
        spaceHeld.current = false;
      },
    },
    h(
      'div',
      {
        className: 'hcm-view-layer',
        style: {
          inset: 'auto',
          left: '50%',
          top: '50%',
          width: fitted.width + 'px',
          height: fitted.height + 'px',
          transform: 'translate(-50%,-50%) translate(' + view.x + 'px,' + view.y + 'px) scale(' + view.zoom + ')',
        },
      },
      h('canvas', { ref: canvasRef, width: 960, height: Math.round(viewerHeight), 'aria-label': t`运镜游戏预览` }),
      h(
        'svg',
        { className: 'hcm-box-layer', viewBox: '0 0 960 ' + viewerHeight, 'aria-hidden': true },
        guides &&
          [1, 2].map((i) =>
            h(
              'g',
              { key: 'guide-' + i },
              h('line', {
                x1: (960 * i) / 3,
                y1: 0,
                x2: (960 * i) / 3,
                y2: viewerHeight,
                stroke: '#ffffff80',
                strokeDasharray: '6 6',
              }),
              h('line', {
                x1: 0,
                y1: (viewerHeight * i) / 3,
                x2: 960,
                y2: (viewerHeight * i) / 3,
                stroke: '#ffffff80',
                strokeDasharray: '6 6',
              }),
            ),
          ),
        boxes
          .filter(selectedObject)
          .map((o) =>
            h(
              'g',
              { key: o.id },
              h('rect', {
                x: (o.bounds.x / stageSize.width) * 960,
                y: (o.bounds.y / stageSize.height) * viewerHeight,
                width: (o.bounds.width / stageSize.width) * 960,
                height: (o.bounds.height / stageSize.height) * viewerHeight,
                fill: 'none',
                stroke: '#55b9ff',
                strokeWidth: 2,
                vectorEffect: 'non-scaling-stroke',
              }),
              h(
                'text',
                {
                  x: Math.max(4, (o.bounds.x / stageSize.width) * 960 + 5),
                  y: Math.max(16, (o.bounds.y / stageSize.height) * viewerHeight + 18),
                  fill: '#bde5ff',
                  fontSize: 15,
                },
                o.kind === 'background' ? t`背景` : o.name + ' · ' + o.id,
              ),
            ),
          ),
      ),
    ),
  );
  const observation = h(
    'div',
    { className: 'hcm-observation' },
    h('span', null, '观察倍率 ' + Math.round(view.zoom * 100) + '%'),
    h('input', {
      type: 'range',
      'aria-label': t`观察倍率滑块`,
      min: 25,
      max: 400,
      step: 5,
      value: view.zoom * 100,
      onChange: (e) => setObservation({ ...viewRef.current, zoom: Number(e.target.value) / 100 }),
    }),
    h(Button, { size: 'small', onClick: () => setObservation({ zoom: 1, x: 0, y: 0 }) }, t`适应窗口`),
  );
  const objectOptions = [
      { id: 'bg-main', name: t`背景` },
      ...actors.map((a) => ({ id: a.id, name: a.name + ' · ' + a.id })),
    ],
    editingLabel = whole
      ? t`整个画面一起调整`
      : selection.ids.length
      ? selection.ids.map((id) => objectOptions.find((o) => o.id === id)?.name || id).join('、')
      : t`尚未选择对象`;
  const calculatorId = actors.some((a) => a.id === referenceId)
    ? referenceId
    : actors.length === 1
    ? actors[0].id
    : '';
  let parameters = null,
    calculationError = t`请先选择参考立绘`;
  if (open && previewReady.current && calculatorId) {
    if (
      calculation.current.config !== config ||
      calculation.current.index !== selected ||
      calculation.current.id !== calculatorId ||
      calculation.current.token !== loadToken.current
    ) {
      calculation.current = { config, index: selected, id: calculatorId, token: loadToken.current };
      try {
        const api = hcmRuntime();
        if (!api?.figureParameters) throw Error(t`请刷新游戏预览以载入参数计算器`);
        calculation.current.value = api.figureParameters(config, selected, calculatorId);
      } catch (e) {
        calculation.current.error = e.message;
      }
    }
    parameters = calculation.current.value;
    calculationError = calculation.current.error;
  }
  const createFigure = async () => {
    if (!parameters || creatingRef.current || !previewReady.current) return;
    creatingRef.current = true;
    setCreating(true);
    clear();
    previewReady.current = false;
    const token = loadToken.current;
    try {
      await props.onInsertAfter(hcmBlankFigure(parameters));
      if (token === loadToken.current) load();
    } catch (e) {
      setError(e.message);
    } finally {
      creatingRef.current = false;
      setCreating(false);
    }
  };
  const resultField = (label, value) =>
    field(label, h('input', { 'aria-label': label, readOnly: true, value: Number(value.toFixed(6)).toString() }));
  const calculator = h(
    'section',
    { className: 'hcm-panel hcm-calculator', 'aria-label': t`等效立绘参数` },
    h('h3', null, '等效立绘参数 · 第 ' + (selected + 1) + ' 段终点'),
    select(
      t`参考立绘`,
      calculatorId,
      [['', t`请选择立绘`], ...actors.map((a) => [a.id, a.name + ' · ' + a.id])],
      setReferenceId,
    ),
    parameters
      ? h(
          'div',
          { className: 'hcm-calculator-values' },
          ...['left', 'center', 'right'].map((slot, i) =>
            resultField([t`左侧 X（px）`, t`中间 X（px）`, t`右侧 X（px）`][i], parameters.x[slot]),
          ),
          resultField('Y（px）', parameters.transform.position.y),
          ...(Math.abs(parameters.transform.scale.x - parameters.transform.scale.y) < 1e-9
            ? [resultField(t`缩放（倍）`, parameters.transform.scale.x)]
            : [
                resultField(t`X 缩放（倍）`, parameters.transform.scale.x),
                resultField(t`Y 缩放（倍）`, parameters.transform.scale.y),
              ]),
        )
      : h('p', { className: 'hcm-help' }, !previewReady.current ? t`请先载入运镜前画面` : calculationError),
    h(
      Button,
      { size: 'small', disabled: !parameters || creating || !props.onInsertAfter, onClick: createFigure },
      creating ? t`正在创建…` : t`在当前语句下方添加位置缩放一致的空置立绘语句`,
    ),
    h('p', { className: 'hcm-help' }, t`只读；点击按钮才新增语句，素材和 ID 均留空。`),
  );
  const editBar =
    config.action === 'move' &&
    h(
      'div',
      { className: 'hcm-edit-scope' },
      h(
        'div',
        { className: 'hcm-work-tools' },
        h('strong', null, t`操作范围`),
        h(
          'button',
          {
            type: 'button',
            'aria-pressed': !whole,
            disabled: config.scope === 'stage',
            onClick: () => {
              setEditing({ ...selectionRef.current, mode: 'selection' });
              setTool(selectionRef.current.ids.length ? 'move' : 'select');
            },
          },
          t`单独／多选调整`,
        ),
        h(
          'button',
          {
            type: 'button',
            'aria-pressed': whole,
            onClick: () => {
              setEditing({ ...selectionRef.current, mode: 'all' });
              setTool('move');
            },
          },
          t`整体联动`,
        ),
        h('span', { className: 'hcm-editing-label', role: 'status' }, '当前编辑：' + editingLabel),
      ),
      config.scope === 'objects' &&
        h(
          'div',
          { className: 'hcm-object-choices' },
          objectOptions.map((o) =>
            h(
              'button',
              {
                key: o.id,
                type: 'button',
                'aria-label': '编辑对象 ' + o.name,
                'aria-pressed': !whole && selection.ids.includes(o.id),
                onClick: (e) => {
                  setEditing(hcmChooseObjects(selectionRef.current, o.id, e.shiftKey));
                  setTool('move');
                },
              },
              o.name,
            ),
          ),
          h('button', { type: 'button', onClick: () => setEditing({ mode: 'selection', ids: [] }) }, t`清除选择`),
        ),
    );
  const participants = h(
    'section',
    { className: 'hcm-panel' },
    select(
      t`变换方式`,
      config.scope,
      [
        ['objects', t`背景和立绘分别记录（默认）`],
        ['stage', t`整个舞台（可选）`],
      ],
      (v) =>
        change(
          { ...cameraClone(ref.current), scope: v, ...(v === 'objects' ? { independent: true } : {}) },
          selected,
          false,
        ),
    ),
    config.action === 'restore' &&
      h(
        'label',
        { className: 'hcm-check' },
        h('input', {
          type: 'checkbox',
          checked: config.restoreAll,
          onChange: (e) => global('restoreAll', e.target.checked),
        }),
        t`恢复全部运镜对象（包括舞台）`,
      ),
    h(
      'p',
      { className: 'hcm-help' },
      config.action === 'restore'
        ? t`恢复运镜前的位置、缩放和旋转，人物动作、表情和滤镜继续保留。`
        : config.scope === 'objects'
        ? t`选择只切换正在编辑的对象，各对象已做的调整持续保留。整体联动会在这些不同构图上一起移动、缩放或旋转。`
        : t`整体移动舞台里的对象；各对象自身的变换仍保留，可用恢复全部运镜还原。`,
    ),
  );
  const pathButtons = h(
    'div',
    { className: 'hcm-points' },
    h('span', null, t`当前构图 →`),
    config.points.map((p, i) =>
      h(
        'button',
        {
          type: 'button',
          key: i,
          'aria-label': '运镜第 ' + (i + 1) + ' 段',
          'aria-pressed': selected === i,
          onClick: () => {
            stop();
            setSelected(i);
            if (hcmRuntime()?.status().preview) show(ref.current, endTime(ref.current, i));
          },
        },
        i + 1 + ' · ' + p.duration / 1000 + '秒',
      ),
    ),
    config.action === 'move' &&
      h(
        'button',
        {
          type: 'button',
          disabled: config.points.length >= 8,
          onClick: () => {
            const c = cameraClone(ref.current);
            c.points.splice(selected + 1, 0, { ...c.points[selected], duration: 1200 });
            change(c, selected + 1, false);
          },
        },
        t`＋ 添加一段`,
      ),
  );
  const depth = point.depth,
    focused = depth?.id ? [depth.id] : depth?.focusIds,
    chosen = focused || depth?.blurIds;
  const setDepthIds = (ids, focus) =>
    edit('depth', { id: '', bg: depth?.bg ?? 0, others: depth?.others ?? 6, [focus ? 'focusIds' : 'blurIds']: ids });
  const depthPanel =
    config.action === 'move' &&
    h(
      'div',
      { className: 'hcm-focus-options' },
      select(
        t`局部景深`,
        depth ? (depth.all ? '@all' : chosen ? '@pick' : '@bg') : '',
        [
          ['', t`关闭`],
          ['@bg', t`仅虚化背景`],
          ['@all', t`虚化全部立绘（背景可调）`],
          ['@pick', t`对焦立绘`],
        ],
        (id) =>
          id === '@pick'
            ? setDepthIds([], false)
            : edit(
                'depth',
                id === '@all'
                  ? { id: '', all: true, bg: 0, others: (chosen && depth.others) || 6 }
                  : id
                  ? { id: '', bg: depth?.bg ?? 10, others: depth?.others ?? 6 }
                  : undefined,
              ),
      ),
      chosen &&
        h(
          'div',
          null,
          h(
            'div',
            { className: 'hcm-work-tools' },
            ...[false, true].map((focus) =>
              h(
                'button',
                {
                  key: String(focus),
                  type: 'button',
                  'aria-pressed': focus === !!focused,
                  onClick: () => setDepthIds(chosen, focus),
                },
                focus ? t`勾选对焦` : t`勾选虚化`,
              ),
            ),
            h('span', null, t`可多选`),
          ),
          h(
            'div',
            { className: 'hcm-actors' },
            ...actors.map((a) =>
              h(
                'label',
                { className: 'hcm-check', key: a.id },
                h('input', {
                  type: 'checkbox',
                  checked: chosen.includes(a.id),
                  onChange: (e) =>
                    setDepthIds(e.target.checked ? [...chosen, a.id] : chosen.filter((id) => id !== a.id), !!focused),
                }),
                a.id + ' · ' + a.name,
              ),
            ),
          ),
          h(
            'p',
            { className: 'hcm-help' },
            !actors.length
              ? t`请先载入有立绘的画面。`
              : focused && !chosen.length
              ? t`请选择要保持清晰的立绘。未勾选时不虚化立绘。`
              : focused
              ? t`勾选的立绘保持清晰，其余立绘虚化。`
              : t`只虚化勾选的立绘，其余立绘保持清晰。`,
          ),
        ),
      depth &&
        [
          ...(depth.all || chosen
            ? [
                [
                  'others',
                  focused
                    ? t`其他立绘虚化`
                    : chosen
                    ? t`选中立绘虚化`
                    : actors.length > 1
                    ? t`全部立绘虚化`
                    : t`立绘虚化`,
                ],
              ]
            : []),
          ['bg', t`背景虚化`],
        ].map(([key, label]) => {
          const set = (v) => edit('depth', { ...depth, [key]: v });
          return h(
            'div',
            { key },
            field(
              label,
              h(
                'div',
                { className: 'hcm-number-slider' },
                h('input', {
                  type: 'range',
                  'aria-label': label + '滑块',
                  min: 0,
                  max: 30,
                  step: 0.5,
                  value: depth[key],
                  onChange: (e) => set(+e.target.value),
                }),
                h(CameraNumber, { label, value: depth[key], min: 0, max: 30, step: 0.5, onChange: set }),
              ),
            ),
          );
        }),
    );
  const movement = h(
    'section',
    { className: 'hcm-panel' },
    h(
      'h3',
      null,
      config.action === 'restore'
        ? t`恢复构图`
        : config.action === 'capture'
        ? t`记录构图`
        : '第 ' + (selected + 1) + ' 段 · ' + editingLabel,
    ),
    config.action !== 'capture' && number(t`本段时长（秒）`, 'duration', 0, 600, 0.001, 0.1, 0, 10),
    config.action === 'move' &&
      h(
        'div',
        null,
        number(t`等比缩放（%）`, 'zoom', 10, 1000, 100, 1, 50, 300),
        number(t`X轴位移（px）`, 'offsetX', -100000, 100000, 1, 1, -stageSize.width / 2, stageSize.width / 2),
        number(t`Y轴位移（px）`, 'offsetY', -100000, 100000, 1, 1, -stageSize.height / 2, stageSize.height / 2),
        number(t`旋转角度（°）`, 'rotation', -3600000, 3600000, 1, 0.1, -180, 180),
        h(
          'label',
          { className: 'hcm-check' },
          h('input', { type: 'checkbox', checked: linkedScale, onChange: (e) => setLinkedScale(e.target.checked) }),
          t`联动 X／Y 缩放`,
        ),
        h(
          'div',
          { className: 'hcm-fields' },
          number(t`X轴缩放（%）`, 'zoomX', 10, 1000, 100, 1, 50, 300),
          number(t`Y轴缩放（%）`, 'zoomY', 10, 1000, 100, 1, 50, 300),
        ),
        whole &&
          h(
            'details',
            { className: 'hcm-focus-options', open: point.focus === 'figure' },
            h(
              'summary',
              null,
              point.focus === 'figure'
                ? t`整体对准人物取景`
                : '整体取景中心 ' + Math.round(point.x * 100) + '% / ' + Math.round(point.y * 100) + '%',
            ),
            select(
              t`取景中心`,
              point.focus,
              [
                ['point', t`画面坐标`],
                ['figure', t`对准人物`],
              ],
              (v) => {
                const c = hcmWholeConfig(ref.current, contextFor(ref.current));
                c.points[selected].focus = v;
                c.points[selected].target = v === 'figure' ? point.target || actors[0]?.id || '' : point.target;
                change(c, selected, false);
              },
            ),
            point.focus === 'figure'
              ? h(
                  'div',
                  null,
                  select(
                    t`取景人物`,
                    point.target,
                    [
                      ['', t`请选择人物`],
                      ...actors.map((a) => [a.id, a.name + ' · ' + a.id]),
                      ...(point.target && !actors.some((a) => a.id === point.target)
                        ? [[point.target, '当前指定 · ' + point.target]]
                        : []),
                    ],
                    (v) => edit('target', v),
                  ),
                  number(t`人物取景高度（%）`, 'height', 0, 100, 100, 1),
                )
              : h(
                  'div',
                  null,
                  number(t`取景中心 X（%）`, 'x', -200, 300, 100, 0.1, 0, 100),
                  number(t`取景中心 Y（%）`, 'y', -200, 300, 100, 0.1, 0, 100),
                ),
          ),
      ),
    depthPanel,
    select(
      t`运动缓动`,
      config.ease,
      [
        ['easeInOut', t`平滑起停`],
        ['linear', t`匀速`],
        ['easeIn', t`逐渐加速`],
        ['easeOut', t`逐渐减速`],
      ],
      (v) => global('ease', v),
    ),
    config.action === 'move' &&
      h(
        'div',
        { className: 'hcm-point-tools' },
        h(
          Button,
          {
            size: 'small',
            disabled: config.points.length <= 1,
            onClick: () => {
              const c = cameraClone(ref.current);
              c.points.splice(selected, 1);
              change(c, Math.max(0, selected - 1), false);
            },
          },
          t`删除本段`,
        ),
        h(
          Button,
          {
            size: 'small',
            disabled: selected === 0,
            onClick: () => {
              const c = cameraClone(ref.current);
              [c.points[selected - 1], c.points[selected]] = [c.points[selected], c.points[selected - 1]];
              change(c, selected - 1, false);
            },
          },
          t`前移本段`,
        ),
        h(
          Button,
          {
            size: 'small',
            disabled: selected === config.points.length - 1,
            onClick: () => {
              const c = cameraClone(ref.current);
              [c.points[selected + 1], c.points[selected]] = [c.points[selected], c.points[selected + 1]];
              change(c, selected + 1, false);
            },
          },
          t`后移本段`,
        ),
      ),
    h(
      'p',
      { className: 'hcm-help' },
      whole
        ? t`目前修改整体联动参数，各对象的独立大小和位置差异会保留。`
        : t`目前只修改所选对象，其他对象保持现有画面。切换选择不会还原画面。本段时长和缓动为所有对象共用。`,
    ),
  );
  const modal = h(
    Dialog,
    {
      open,
      onOpenChange: (_e, data) => {
        if (!data.open) cancel();
      },
    },
    h(
      DialogSurface,
      {
        className: 'hcm-dialog',
        'data-hcm-theme': theme,
        style: { maxWidth: '1100px', width: 'calc(100vw - 40px)', maxHeight: 'calc(100vh - 24px)' },
      },
      h(
        DialogBody,
        null,
        h(DialogTitle, null, t`便捷运镜 · 联动取景`),
        h(
          DialogContent,
          null,
          h('div', { className: 'hcm-header' }, h('div', null, pathButtons, editBar), calculator),
          h(
            'div',
            { className: 'hcm-editor' },
            h(
              'section',
              { className: 'hcm-preview-column' },
              tools,
              viewer,
              observation,
              h(
                'p',
                { className: 'hcm-gesture-help' },
                t`拖动／缩放当前操作范围 · 滚轮缩放观察界面 · Ctrl＋滚轮缩放对象 · 空格／中键移动观察界面 · Shift＋点击多选`,
              ),
              h(
                'div',
                { className: 'hcm-preview-actions' },
                h(
                  Button,
                  { size: 'small', onClick: load, disabled: loading },
                  loading ? t`载入中…` : t`载入运镜前画面`,
                ),
                h(
                  Button,
                  {
                    size: 'small',
                    onClick: () => {
                      stop();
                      show(ref.current, 0);
                    },
                    disabled: !previewReady.current,
                  },
                  t`查看起点`,
                ),
                h(
                  Button,
                  {
                    size: 'small',
                    onClick: () => {
                      stop();
                      show(ref.current, endTime(ref.current, selected));
                    },
                    disabled: !!error || !previewReady.current,
                  },
                  t`查看本段终点`,
                ),
                h(
                  Button,
                  { size: 'small', onClick: playing ? stop : play, disabled: !!error || !previewReady.current },
                  playing ? t`暂停运镜` : t`播放整段`,
                ),
                h(
                  Button,
                  {
                    size: 'small',
                    onClick: () => {
                      clear();
                      setTime(0);
                      setNotice(t`预览已还原，剧本参数未改动`);
                    },
                    disabled: !previewReady.current,
                  },
                  t`还原预览`,
                ),
              ),
              field(
                t`预览时间（秒）`,
                h('input', {
                  type: 'range',
                  'aria-label': t`运镜预览时间`,
                  min: 0,
                  max: duration,
                  step: 10,
                  disabled: !previewReady.current,
                  value: Math.min(time, duration),
                  onChange: (e) => {
                    stop();
                    show(ref.current, Number(e.target.value));
                  },
                }),
              ),
              h(
                'p',
                { className: 'hcm-help' },
                (time / 1000).toFixed(2) +
                  ' / ' +
                  (duration / 1000).toFixed(2) +
                  ' 秒 · ' +
                  stageSize.width +
                  ' × ' +
                  stageSize.height,
              ),
              h('p', { className: 'hcm-status', role: 'status' }, notice),
            ),
            h('section', { className: 'hcm-settings-column' }, quick, participants, movement, execution),
          ),
          error ? h('p', { className: 'hcm-error', role: 'alert' }, error) : null,
        ),
        h(
          DialogActions,
          null,
          h(Button, { onClick: cancel }, t`取消`),
          h(Button, { appearance: 'primary', onClick: save, disabled: !!error || creating }, t`应用到当前句子`),
        ),
      ),
    ),
  );
  return h(
    'div',
    { className: 'hcm-card', 'data-hcm-theme': theme },
    h(
      'div',
      { className: 'hcm-inline' },
      h(CommonOptions, { title: t`整体运镜方案` }, quick),
      h(
        CommonOptions,
        { title: t`运镜设置` },
        h(
          Button,
          {
            onClick: () => {
              setEditing({ mode: 'selection', ids: [] });
              setTool('select');
              setOpen(true);
              setNotice(t`先载入画面，再选择背景或立绘单独调整；需要一起拖动时开启整体联动。`);
            },
          },
          t`编辑运镜`,
        ),
      ),
      h(
        CommonOptions,
        { title: t`清理运镜状态` },
        h(TerreToggle, {
          isChecked: clearing,
          onText: t`恢复全部运镜，0 毫秒立即恢复`,
          offText: t`将本句切换为恢复全部运镜，可设置过渡用时`,
          onChange: toggleClear,
        }),
      ),
      clearing
        ? h(
            CommonOptions,
            { title: t`清理用时（毫秒）` },
            h(
              'div',
              { className: 'hcm-field', style: { width: 112 } },
              h(CameraNumber, {
                label: t`清理用时（毫秒）`,
                min: 0,
                max: 600000,
                value: duration,
                onChange: (v) => {
                  const c = cameraClone(ref.current);
                  c.points[0].duration = Math.round(v);
                  change(c, 0);
                },
              }),
            ),
          )
        : h(
            'span',
            { className: 'hcm-summary' },
            (config.action === 'restore'
              ? t`恢复构图`
              : config.action === 'capture'
              ? t`记录构图`
              : config.points.length + ' 段 · ' + duration / 1000 + ' 秒') +
              ' · ' +
              (config.scope === 'objects' ? t`背景／立绘独立构图` : t`舞台整体`),
          ),
      h(
        CommonOptions,
        { title: t`跨语句动画` },
        h(TerreToggle, {
          isChecked: flags.keep,
          onText: t`动画跨越后续语句继续播放`,
          offText: t`切换语句时结束本段动画`,
          onChange: (v) => flag('keep', v),
        }),
      ),
      h(
        CommonOptions,
        { title: t`连续执行` },
        h(TerreToggle, {
          isChecked: flags.next,
          onText: t`立即执行下一句`,
          offText: t`留在本句执行运镜`,
          onChange: (v) => flag('next', v),
        }),
      ),
      h(
        CommonOptions,
        { title: t`结束后自动继续` },
        h(TerreToggle, {
          isChecked: flags.autoContinue,
          onText: t`运镜完成后自动进入下一句`,
          offText: t`运镜后等待点击`,
          onChange: (v) => flag('autoContinue', v),
        }),
      ),
      props.extraOptions,
    ),
    error ? h('p', { className: 'hcm-error', role: 'alert' }, '运镜配置无效：' + error) : null,
    modal,
  );
}
window.WebGALCameraEditor = {
  version: '1.2.1',
  defaults: () => cameraClone(HCM_DEFAULT),
  normalize: cameraNormalize,
  command: hcmCommand,
  presets: hcmPresets,
  preset: hcmPreset,
  move: hcmMovePoint,
  scale: hcmScalePoint,
  observe: hcmViewWheel,
  choose: hcmChooseObjects,
  editObjects: hcmEditObjects,
  moveObjects: hcmMoveObjects,
  scaleObjects: hcmScaleObjects,
  objectPoint: hcmPointObject,
  whole: hcmWholeConfig,
};

export default CameraCard;
export const initialCameraSentence = () => hcmCommand(HCM_DEFAULT, { args: [{ key: 'continue', value: true }] });
