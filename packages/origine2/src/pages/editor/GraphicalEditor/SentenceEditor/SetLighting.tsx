import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  Button, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle,
  Menu, MenuItem, MenuList, MenuPopover, MenuTrigger,
} from '@fluentui/react-components';
import { commandType } from 'webgal-parser/src/interface/sceneInterface';
import type { ISentence } from 'webgal-parser/src/interface/sceneInterface';
import TerreToggle from '@/components/terreToggle/TerreToggle';
import { EditorPreviewClient } from '@/utils/editorPreviewClient';
import { createId } from '@/utils/createId';
import { lightingPayload } from '@webgal/editor-preview-protocol';
import type { ISentenceEditorProps } from './index';
import CommonOptions from '../components/CommonOption';
import {
  LightingCheck, LightingFold, LightingNumberField, LightingParameterPanel, LightingPresetPicker, LightingSelect, LightingText,
  type LightingActor,
} from '../components/LightingControls';
import { parseScene } from '../parser';
import { getArgByKey } from '../utils/getArgByKey';
import {
  applyLightingPreset, defaultLight, defaultLightingConfig, disabledAnimation, lightingPresets,
  lightingRuntime, lightingSentence, lightingWindow, lightShapes, limitNumber, normalizeLighting, numericLimits,
  readLighting, sampleLighting, supportsLightingPreview,
  type AnimationMode, type DiagnosticMode, type GlobalNumber, type Light, type LightingAnimation,
  type LightingConfig, type LightingOptics, type LightingPose, type LightingRuntime, type LightingTargets,
} from '../utils/lightingEditor';
import styles from './setLighting.module.scss';
import sentenceStyles from './sentenceEditor.module.scss';

const tabs = [['presets', '预设'], ['light', '布光'], ['shadow', '投影'], ['motion', '灯光动画']] as const;
const animationModes = [
  ['off', '静态布光'], ['once', '播放一次 · 停在终点'], ['loop', '循环播放 · 持续到关闭'], ['pingpong', '往返播放 · 持续到关闭'],
] as const;
const categories = ['全部', '万能 · 无影纯光', '万能 · 仿真地面影', '静态', '动态'];
const figureSlots = ['left', 'right', 'left13', 'right13', 'left14', 'right14'];
const structuralFields = new Set<keyof Light>(['type', 'backlight', 'enabled', 'shadowMode', 'shadowProjection', 'rayMode']);
const addLightOptions = [...lightShapes, ['backlight', '背光 · 轮廓光']] as const;
const executionOptions = [
  ['keep', '跨语句动画', '动画跨越后续语句继续播放', '切换语句时结束本段动画'],
  ['parallel', '并行执行', '同时执行后续语句', '依次执行语句'],
  ['next', '连续执行', '立即执行下一句', '留在本句'],
] as const;
let previewOwner: symbol | undefined;

declare global {
  interface Window {
    HermesNativeLightingEditor?: {
      version: string;
      defaults: () => LightingConfig;
      normalize: typeof normalizeLighting;
      numericLimits: () => typeof numericLimits;
      command: (config: LightingConfig, sentence?: Pick<ISentence, 'args' | 'inlineComment'>) => string;
      parse: (source: string) => ISentence | null;
      parseScene: typeof parseScene;
      presets: () => typeof lightingPresets;
    };
  }
}

window.HermesNativeLightingEditor = {
  version: '2.12.1',
  defaults: () => structuredClone(defaultLightingConfig),
  normalize: normalizeLighting,
  numericLimits: () => structuredClone(numericLimits),
  command: (config, sentence = { args: [], inlineComment: '' }) => lightingSentence(normalizeLighting(config), sentence),
  parse: source => lightingPayload(source) ? parseScene(source).sentenceList[0] ?? null : null,
  parseScene,
  presets: () => structuredClone(lightingPresets),
};

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function previewStageSize() {
  return lightingRuntime()?.status()?.stageSize ?? { width: 16, height: 9 };
}

function directionTo(light: Light, x: number, y: number, stage = previewStageSize()) {
  return (Math.atan2((y - light.y) * stage.height, (x - light.x) * stage.width) * 180 / Math.PI + 360) % 360;
}

function useLightingActors(targetPath: string, refresh: number) {
  const [actors, setActors] = useState<LightingActor[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    const found = new Map<string, LightingActor>();
    const fromStage = () => {
      try {
        for (const object of lightingWindow()?.PIXIapp?.figureObjects ?? []) {
          if (!object.isExiting) found.set(object.key, {
            id: object.key, name: object.sourceUrl.split('/figure/')[1]?.split('/')[0] ?? object.key,
          });
        }
      } catch { /* The script provides the available IDs if preview is unavailable. */ }
      if (!controller.signal.aborted) setActors([...found.values()]);
    };
    void fetch(targetPath, { cache: 'no-store', signal: controller.signal }).then(response => response.text()).then(text => {
      for (const sentence of parseScene(text).sentenceList) {
        if (sentence.command !== commandType.changeFigure || !sentence.content || sentence.content === 'none') continue;
        const givenId = getArgByKey(sentence, 'id');
        const slot = figureSlots.find(position => getArgByKey(sentence, position) === true) ?? 'center';
        const id = typeof givenId === 'string' && givenId.trim() ? givenId.trim() : `fig-${slot}`;
        found.set(id, { id, name: sentence.content.split('/')[0] || sentence.content });
      }
      fromStage();
    }).catch(fromStage);
    return () => controller.abort();
  }, [targetPath, refresh]);
  return actors;
}

function LightingDialog({ props, initial, initialPreset, onClose, onApply }: {
  props: ISentenceEditorProps; initial: LightingConfig; initialPreset: string;
  onClose: () => void; onApply: (config: LightingConfig) => void;
}) {
  const [config, setConfig] = useState(() => structuredClone(initial));
  const latest = useRef(config);
  const [tab, setTab] = useState<typeof tabs[number][0]>('light');
  const [preset, setPreset] = useState(initialPreset);
  const [category, setCategory] = useState('全部');
  const [selectedId, setSelectedId] = useState(initial.lights[0]?.id ?? '');
  const [frame, setFrame] = useState(0);
  const frameIndex = useRef(0);
  const [scrub, setScrub] = useState<number>();
  const [playing, setPlaying] = useState(false);
  const [compare, setCompare] = useState(false);
  const [diagnostic, setDiagnostic] = useState<DiagnosticMode>('off');
  const [optics, setOptics] = useState<LightingOptics>();
  const [notice, setNotice] = useState('');
  const [editHint, setEditHint] = useState('');
  const [canUndo, setCanUndo] = useState(false);
  const [refreshActors, setRefreshActors] = useState(0);
  const actors = useLightingActors(props.targetPath, refreshActors);
  const [thumbnails, setThumbnails] = useState<Record<string, string>>({});
  const owner = useRef(Symbol());
  const runtimeUsed = useRef<LightingRuntime>();
  const playStart = useRef(0);
  const previewTimer = useRef<number>();
  const pendingPreview = useRef<{ config: LightingConfig; phase: boolean; time?: number }>();
  const previewGeneration = useRef(0);
  const canvas = useRef<HTMLCanvasElement>(null);
  const gestureToken = useRef<symbol>();
  const lastEdit = useRef<{
    config: LightingConfig; frame: number; scrub?: number; selectedId: string; at: number; key: string | symbol;
  }>();
  const drag = useRef<{ id: string; x: number; y: number; clientX: number; clientY: number; rectangle: DOMRect }>();

  const { animation } = config;
  const animated = animation.mode !== 'off';
  const lastFrame = animation.frames.length - 1;
  const end = animation.duration + (animation.mode === 'loop' ? animation.loopTransition : 0);
  const selectedFrame = animation.frames[frame];
  const view = animated ? (scrub !== undefined ? sampleLighting(config, scrub, playing) : selectedFrame ?? config) : config;
  const current = view.lights.find(light => light.id === selectedId) ?? view.lights[0];
  const effectiveTime = scrub ?? (selectedFrame?.at ?? 0) * animation.duration;
  const currentPreset = preset === '' ? undefined : lightingPresets[Number(preset)];
  const maxLights = Math.max(config.lights.length, ...animation.frames.map(item => item.lights.length));

  function changeFrame(index: number) {
    frameIndex.current = index;
    setFrame(index);
  }

  function ownPreview(runtime: LightingRuntime) {
    previewOwner = owner.current;
    runtimeUsed.current = runtime;
  }

  function stopPendingPreview() {
    window.clearTimeout(previewTimer.current);
    previewTimer.current = undefined;
    pendingPreview.current = undefined;
    previewGeneration.current += 1;
  }

  function clearPreview() {
    stopPendingPreview();
    if (previewOwner !== owner.current) return;
    try { runtimeUsed.current?.clearPreview(); }
    finally {
      previewOwner = undefined;
      runtimeUsed.current = undefined;
    }
  }

  function previewRuntime(forAnimation = false) {
    const runtime = lightingRuntime();
    if (!runtime?.status()?.ready) {
      setNotice('载入原生游戏预览后即可实时调光。');
      return;
    }
    if (!supportsLightingPreview(runtime)) {
      setNotice(forAnimation ? '动态预览需要新版灯光引擎，请重新打开已保存的预览页。'
        : '当前预览仍是旧版灯光，请刷新游戏预览。');
      return;
    }
    ownPreview(runtime);
    return runtime;
  }

  function showResult(action: () => unknown, message: string) {
    const generation = ++previewGeneration.current;
    try {
      void Promise.resolve(action()).then(
        () => { if (generation === previewGeneration.current) setNotice(message); },
        error => { if (generation === previewGeneration.current) setNotice(errorMessage(error)); },
      );
    } catch (error) { setNotice(errorMessage(error)); }
  }

  function poseAt(candidate: LightingConfig, time?: number) {
    if (time !== undefined) return sampleLighting(candidate, time);
    const keyframe = candidate.animation.mode !== 'off' ? candidate.animation.frames[frameIndex.current] : undefined;
    if (!keyframe) return disabledAnimation(candidate);
    const { lights, ambient, temperature } = keyframe;
    return disabledAnimation({ ...candidate, lights, ambient, temperature });
  }

  function queuePreview(candidate: LightingConfig, phase = false, time?: number) {
    pendingPreview.current = { config: candidate, phase, time };
    if (previewTimer.current !== undefined) return;
    previewTimer.current = window.setTimeout(() => {
      previewTimer.current = undefined;
      const request = pendingPreview.current;
      pendingPreview.current = undefined;
      if (!request) return;
      const runtime = previewRuntime();
      if (!runtime) return;
      const pose = poseAt(request.config, request.time);
      showResult(() => request.phase ? runtime.apply(pose, { persist: false }) : runtime.preview(pose),
        '当前时刻已同步到游戏预览');
    }, 35);
  }

  useEffect(() => {
    queuePreview(latest.current);
    return clearPreview;
  }, []);

  useEffect(() => {
    const target = lightingWindow();
    if (!target) return;
    const sync = (event?: Event) => {
      try {
        const runtime = lightingRuntime();
        const data = (event as CustomEvent<{ optics?: LightingOptics }> | undefined)?.detail?.optics ?? runtime?.status()?.optics;
        if (data) {
          setOptics(data);
          setDiagnostic(data.view || 'off');
        }
        if (runtime?.goboThumbnails) setThumbnails(previous => Object.keys(previous).length ? previous : runtime.goboThumbnails!());
      } catch { /* Wait for the engine to initialize. */ }
    };
    sync();
    target.addEventListener('hermes-lighting-status', sync);
    return () => target.removeEventListener('hermes-lighting-status', sync);
  }, [refreshActors]);

  useEffect(() => {
    let request = 0;
    let lastDraw = 0;
    const draw = (now: number) => {
      request = requestAnimationFrame(draw);
      if (now - lastDraw < 40) return;
      lastDraw = now;
      const context = canvas.current?.getContext('2d');
      if (!context) return;
      const { width, height } = context.canvas;
      try {
        const frame = document.getElementById('gamePreviewIframe') as HTMLIFrameElement | null;
        const documentInFrame = frame?.contentDocument;
        const source = (documentInFrame?.getElementById('pixiCanvas') ?? documentInFrame?.querySelector('canvas')) as HTMLCanvasElement | null;
        if (source?.width) {
          context.clearRect(0, 0, width, height);
          context.drawImage(source, 0, 0, width, height);
          return;
        }
      } catch { /* A game canvas is available after preview loads. */ }
      context.fillStyle = '#17191e';
      context.fillRect(0, 0, width, height);
      context.fillStyle = '#ccc';
      context.font = '18px sans-serif';
      context.textAlign = 'center';
      context.fillText('点击“载入本句画面”开始调光', width / 2, height / 2);
    };
    request = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(request);
  }, []);

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      const { animation } = latest.current;
      const elapsed = performance.now() - playStart.current;
      const cycle = elapsed / animation.duration;
      const position = animation.mode === 'loop' ? elapsed % (animation.duration + animation.loopTransition)
        : (animation.mode === 'once' ? Math.min(1, cycle) : 1 - Math.abs(1 - cycle % 2)) * animation.duration;
      setScrub(position);
      if (animation.mode === 'once' && elapsed >= animation.duration) setPlaying(false);
    }, 80);
    return () => window.clearInterval(timer);
  }, [playing]);

  const gesture = {
    begin: () => { gestureToken.current = Symbol(); },
    end: () => { gestureToken.current = undefined; drag.current = undefined; },
  };

  function update(candidate: LightingConfig, options: {
    key?: string; time?: number; focus?: string; hint?: string; nextPreset?: string; nextFrame?: number;
  } = {}) {
    const following = normalizeLighting(candidate);
    if (JSON.stringify(following) === JSON.stringify(latest.current)) {
      if (options.nextPreset !== undefined) setPreset(options.nextPreset);
      return;
    }
    const now = performance.now();
    const key = gestureToken.current ?? options.key ?? Symbol();
    if (!lastEdit.current || lastEdit.current.key !== key || !gestureToken.current && now - lastEdit.current.at > 500) {
      lastEdit.current = { config: latest.current, frame: frameIndex.current, scrub, selectedId, key, at: now };
    } else lastEdit.current.at = now;
    setCanUndo(true);
    setEditHint(options.hint ?? '');
    setPreset(options.nextPreset ?? '');
    setPlaying(false);
    setCompare(false);
    setScrub(options.time);
    if (options.nextFrame !== undefined) changeFrame(options.nextFrame);
    const visible = poseAt(following, options.time).lights;
    const focus = options.focus ?? current?.id;
    setSelectedId(visible.some(light => light.id === focus) ? focus! : visible[0]?.id ?? '');
    const phase = latest.current.enabled !== following.enabled;
    latest.current = following;
    setConfig(following);
    queuePreview(following, phase, options.time);
  }

  function editPose(candidate: LightingConfig, edit: (pose: LightingPose) => void) {
    const animation = candidate.animation;
    let index = frameIndex.current;
    let hint = '';
    if (animation.mode === 'off') {
      edit(candidate);
      return {};
    }
    if (scrub !== undefined || playing) {
      const at = limitNumber(effectiveTime / animation.duration, 0, 1);
      index = animation.frames.findIndex(item => Math.abs(item.at - at) < .00001);
      if (index < 0 && animation.frames.length < 64) {
        const { lights, ambient, temperature } = sampleLighting(candidate, effectiveTime);
        if (lights.length > 32) {
          setNotice('此时刻淡化中的光源超过 32 盏，请先调整两端光源。');
          return undefined;
        }
        const next = animation.frames.findIndex(item => item.at > at);
        index = next < 0 ? animation.frames.length : next;
        animation.frames.splice(index, 0, { at, lights: structuredClone(lights), ambient, temperature });
        hint = `已在 ${(at * animation.duration / 1000).toFixed(2)} 秒新建关键帧（${animation.frames.length} / 64）`;
      }
      if (index < 0) {
        index = animation.frames.reduce((best, next, i) => Math.abs(next.at - at) < Math.abs(animation.frames[best].at - at) ? i : best, 0);
        hint = '已满 64 帧，正在修改最近的关键帧';
      }
    }
    const editing = animation.frames[index] ?? animation.frames[0];
    edit(editing);
    if (index === 0) {
      candidate.ambient = editing.ambient;
      candidate.temperature = editing.temperature;
      candidate.lights = structuredClone(editing.lights);
    }
    return { nextFrame: index, hint };
  }

  function editLamp(edit: (light: Light) => void, key?: string, id = current?.id) {
    const candidate = structuredClone(latest.current);
    const entry = editPose(candidate, pose => {
      const light = pose.lights.find(item => item.id === id);
      if (light) edit(light);
    });
    if (entry) update(candidate, { ...entry, key, focus: id });
  }

  function eachLamp(edit: (light: Light, candidate: LightingConfig) => void, key?: string, hint?: string) {
    const candidate = structuredClone(latest.current);
    for (const source of [candidate, ...candidate.animation.frames]) {
      const light = source.lights.find(item => item.id === current?.id);
      if (light) edit(light, candidate);
    }
    update(candidate, { key, hint, time: animated ? scrub : undefined });
  }

  function global<K extends keyof LightingConfig>(key: K, value: LightingConfig[K]) {
    const candidate = structuredClone(latest.current);
    if (key === 'ambient' || key === 'temperature') {
      const field: 'ambient' | 'temperature' = key;
      const edit = editPose(candidate, pose => { pose[field] = value as number; });
      if (edit) update(candidate, { ...edit, key: `global:${key}` });
      return;
    }
    candidate[key] = value;
    update(candidate, { key: `global:${key}`, time: scrub });
  }

  function setLight<K extends keyof Light>(key: K, value: Light[K]) {
    const edit = (light: Light) => {
      if (key === 'gobo' && light.gobo === 'none' && value !== 'none' && light.goboStrength === 0) light.goboStrength = .85;
      light[key] = value;
      if (key === 'shadowMode') light.shadowLink = value === 'follow';
    };
    const history = `light:${current?.id}:${key}`;
    if (structuralFields.has(key)) eachLamp(edit, history, animated ? '此结构设置已同步到本灯所有关键帧' : undefined);
    else editLamp(edit, history);
  }

  function changeTargets<K extends keyof LightingTargets>(key: K, value: LightingTargets[K]) {
    eachLamp((light, candidate) => {
      const targets = structuredClone(light.targets ?? candidate.targets);
      targets[key] = value;
      if (key === 'background' && !value || Array.isArray(targets.figures) && !targets.figures.length) targets.shadowOnBackground = false;
      light.targets = targets;
    }, `target:${key}`);
  }

  function setTargetScope(scope: 'inherit' | 'figures' | 'background' | 'both' | 'none') {
    eachLamp((light, candidate) => {
      if (scope === 'inherit') {
        delete light.targets;
        return;
      }
      const targets = light.targets ?? candidate.targets;
      light.targets = {
        figures: scope === 'background' || scope === 'none' ? [] : targets.figures === 'all' || targets.figures.length
          ? structuredClone(targets.figures) : 'all',
        background: scope === 'background' || scope === 'both',
        shadowOnBackground: scope === 'both' && targets.background && targets.shadowOnBackground,
      };
    });
  }

  function enableShadow(enabled: boolean) {
    eachLamp((light, candidate) => {
      const targets = light.targets ?? candidate.targets;
      light.targets = {
        ...structuredClone(targets), figures: targets.figures === 'all' || targets.figures.length ? targets.figures : 'all',
        background: enabled || targets.background, shadowOnBackground: enabled,
      };
      if (enabled && light.shadow === 0) light.shadow = .55;
      if (enabled && light.shadowMode === 'off') light.shadowMode = 'follow';
    });
  }

  function linkShadow(follow: boolean) {
    const stage = previewStageSize();
    eachLamp((light, candidate) => {
      if (!follow && light.shadowMode !== 'manual' && light.shadowProjection !== 'ground') {
        const distance = light.depth / Math.max(.35, Math.abs(light.z));
        const direction = (light.direction + (light.angle < 0 ? 180 : 0)) * Math.PI / 180;
        const tilt = Math.abs(Math.tan(light.angle * Math.PI / 180));
        const directional = light.type === 'directional';
        const x = directional ? Math.cos(direction) * distance * tilt * .22 : (.5 - light.x) * distance;
        const y = directional ? Math.sin(direction) * distance * tilt * .22 : (.55 - light.y) * stage.height / stage.width * distance;
        light.shadowScale = directional ? 1 : Math.max(.1, 1 + distance);
        light.shadowDirection = (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
        light.shadowDistance = Math.min(3, Math.hypot(x, y));
      }
      light.shadowMode = follow ? 'follow' : 'manual';
      light.shadowLink = follow;
      const targets = light.targets ?? candidate.targets;
      light.targets = { ...targets, figures: targets.figures === 'all' || targets.figures.length ? targets.figures : 'all',
        background: true, shadowOnBackground: true };
      if (light.shadow === 0) light.shadow = .55;
    });
  }

  function aim(beam: boolean) {
    let x = .5;
    let y = .55;
    if (beam) {
      try {
        const stage = lightingWindow()?.PIXIapp;
        const targets = current?.targets ?? config.targets;
        const actor = stage?.figureObjects?.find(item => !item.isExiting && (targets.figures === 'all' || targets.figures.includes(item.key)));
        const bounds = actor?.pixiContainer?.getBounds();
        if (bounds && stage?.mainStageContainer && stage.stageWidth && stage.stageHeight) {
          const point = stage.mainStageContainer.toLocal({ x: bounds.x + bounds.width * .5, y: bounds.y + bounds.height * .4 });
          x = point.x / stage.stageWidth;
          y = point.y / stage.stageHeight;
        }
      } catch { /* The canvas center remains available without actor bounds. */ }
    }
    editLamp(light => {
      light.direction = directionTo(light, x, y);
      if (beam) {
        light.rayAimX = x;
        light.rayAimY = y;
      }
    });
  }

  function setPhase<K extends 'enabled' | 'duration'>(phase: 'enter' | 'exit', key: K, value: LightingConfig['enter'][K]) {
    const candidate = structuredClone(latest.current);
    candidate[phase][key] = value;
    if (phase === 'enter') candidate.transition = candidate.enter.duration;
    update(candidate, { key: `${phase}:${key}`, time: scrub });
  }

  function selectPreset(value: string) {
    if (!value) {
      setPreset('');
      return;
    }
    const item = lightingPresets[Number(value)];
    const candidate = applyLightingPreset(item, latest.current);
    const focus = item.enhanced ? candidate.lights.find(light => light.rays > 0 && light.rayMode !== 'legacy')?.id : undefined;
    update(candidate, { focus: focus ?? candidate.lights[0]?.id, nextFrame: 0, nextPreset: value });
  }

  function addLight(kind: typeof addLightOptions[number][0]) {
    const candidate = structuredClone(latest.current);
    const light: Light = {
      ...defaultLight, id: `light-${createId()}`, x: candidate.lights.length % 2 ? .75 : .25,
      y: .18, type: kind === 'backlight' ? 'point' : kind, intensity: .175, color: '#c9dcff',
    };
    if (kind === 'directional') Object.assign(light, { angle: 48, direction: 35, radius: 1.1 });
    if (kind === 'spot') Object.assign(light, { cone: 65, radius: 1.5, direction: 35 });
    if (kind === 'area') Object.assign(light, { radius: 1.2, areaAspect: 1.8, direction: 25 });
    if (kind === 'backlight') Object.assign(light, { z: -1, backlight: true, color: '#ffe1aa', radius: 1.15, rim: .34 });
    for (const pose of [candidate, ...candidate.animation.frames]) pose.lights.push(structuredClone(light));
    update(candidate, { focus: light.id, time: scrub });
  }

  function duplicateLight() {
    const candidate = structuredClone(latest.current);
    const id = `light-${createId()}`;
    for (const pose of [candidate, ...candidate.animation.frames]) {
      const light = pose.lights.find(item => item.id === current?.id);
      if (light) pose.lights.push({ ...structuredClone(light), id, x: Math.min(1, light.x + .05) });
    }
    update(candidate, { focus: id, time: scrub });
  }

  function removeLight() {
    const candidate = structuredClone(latest.current);
    for (const pose of [candidate, ...candidate.animation.frames]) pose.lights = pose.lights.filter(item => item.id !== current?.id);
    const index = view.lights.findIndex(light => light.id === current?.id);
    update(candidate, { focus: view.lights[Math.max(0, index - 1)]?.id, time: scrub });
  }

  function changeAnimation<K extends keyof LightingAnimation>(key: K, value: LightingAnimation[K]) {
    const candidate = structuredClone(latest.current);
    const previous = candidate.animation;
    if (key === 'mode' && value === 'off' && previous.mode !== 'off') {
      const pose = sampleLighting(candidate, effectiveTime);
      if (pose.lights.length > 32) {
        setNotice('此时刻淡化中的光源超过 32 盏。请选择端点或调整光源集合。');
        return;
      }
      candidate.ambient = pose.ambient;
      candidate.temperature = pose.temperature;
      candidate.lights = structuredClone(pose.lights);
    }
    previous[key] = value;
    if (key === 'mode') {
      if (value !== 'off' && previous.frames.length < 2) {
        const pose = { ambient: candidate.ambient, temperature: candidate.temperature, lights: structuredClone(candidate.lights) };
        previous.frames = [{ at: 0, ...pose }, { at: 1, ...structuredClone(pose) }];
      }
      update(candidate, { nextFrame: 0, key: 'animation:mode' });
      return;
    }
    const duration = previous.duration;
    const scaledTime = key === 'duration' ? effectiveTime > animation.duration
      ? duration + effectiveTime - animation.duration : effectiveTime * duration / animation.duration : effectiveTime;
    const full = duration + (previous.mode === 'loop' ? previous.loopTransition : 0);
    update(candidate, { key: `animation:${key}`, time: scrub === undefined ? undefined : limitNumber(scaledTime, 0, full) });
  }

  function chooseFrame(index: number) {
    changeFrame(index);
    setPlaying(false);
    setCompare(false);
    setScrub(undefined);
    queuePreview(latest.current);
  }

  function addFrame() {
    const candidate = structuredClone(latest.current);
    const { frames, duration } = candidate.animation;
    let index = Math.min(frameIndex.current, frames.length - 2);
    let at = (frames[index].at + frames[index + 1].at) / 2;
    if (!(at > frames[index].at && at < frames[index + 1].at)) {
      index = frames.slice(0, -1).reduce((best, item, i) => frames[i + 1].at - item.at > frames[best + 1].at - frames[best].at ? i : best, 0);
      at = (frames[index].at + frames[index + 1].at) / 2;
    }
    const { lights, ambient, temperature } = sampleLighting(candidate, at * duration);
    if (lights.length > 32) {
      setNotice('此时刻淡化中的光源超过 32 盏，请先调整两端光源。');
      return;
    }
    frames.splice(index + 1, 0, { at, lights: structuredClone(lights), ambient, temperature });
    update(candidate, { nextFrame: index + 1 });
  }

  function undo() {
    const restore = lastEdit.current;
    if (!restore) return;
    lastEdit.current = undefined;
    latest.current = restore.config;
    setConfig(restore.config);
    setPlaying(false);
    setCompare(false);
    setSelectedId(restore.selectedId);
    setScrub(restore.scrub);
    setCanUndo(false);
    setEditHint('已撤销上次参数修改及其自动创建的关键帧');
    changeFrame(restore.frame);
    queuePreview(restore.config, false, restore.scrub);
  }

  function loadScene() {
    setPlaying(false);
    setScrub(undefined);
    setCompare(false);
    clearPreview();
    const connected = EditorPreviewClient.sendSyncScene({
      scenePath: props.targetPath, lineNumber: props.sentence.endLine + 1,
      lineCommandString: lightingSentence(latest.current, props.sentence), force: true, settleMode: 'immediate',
    });
    if (connected) setRefreshActors(previous => previous + 1);
    setNotice(connected ? '已载入本句，按脚本的入场设置播放灯光' : '请先打开游戏预览。');
  }

  function showPhase(enabled: boolean) {
    setPlaying(false);
    setScrub(undefined);
    setCompare(false);
    stopPendingPreview();
    const runtime = previewRuntime();
    if (!runtime) return;
    const candidate = { ...poseAt(latest.current, scrub), enabled };
    const phase = enabled ? candidate.enter : candidate.exit;
    showResult(() => runtime.apply(candidate, { persist: false, restart: true, transition: phase.enabled ? phase.duration : 0 }),
      enabled ? '正在预览所选时刻的入场设置' : '正在预览独立退场设置');
  }

  function seek(time: number) {
    stopPendingPreview();
    setPlaying(false);
    setScrub(time);
    setCompare(false);
    const runtime = previewRuntime(true);
    if (runtime) showResult(() => runtime.preview(poseAt(latest.current, time)),
      `预览时间 ${(time / 1000).toFixed(2)} 秒，可在此时刻调光`);
  }

  function play() {
    if (!latest.current.enabled) {
      setNotice('本句关闭本组灯光，请先启用再播放。');
      return;
    }
    if (playing) {
      seek(effectiveTime);
      return;
    }
    stopPendingPreview();
    const runtime = previewRuntime(true);
    if (!runtime) return;
    const generation = ++previewGeneration.current;
    setCompare(false);
    void Promise.resolve().then(() => {
      if (generation !== previewGeneration.current) return false;
      return Promise.resolve(runtime.apply(latest.current, { persist: false, transition: 0, restart: true })).then(() => true);
    }).then(started => {
      if (!started || generation !== previewGeneration.current) return;
      playStart.current = performance.now();
      setScrub(0);
      setPlaying(true);
      setNotice('正在播放灯光动画');
    }).catch(error => { if (generation === previewGeneration.current) setNotice(errorMessage(error)); });
  }

  function changeCompare() {
    stopPendingPreview();
    setPlaying(false);
    const runtime = previewRuntime();
    if (!runtime) return;
    runtime.setDiagnosticView('off');
    setDiagnostic('off');
    const next = !compare;
    setCompare(next);
    const time = animated ? effectiveTime : undefined;
    setScrub(time);
    const candidate = poseAt(latest.current, time);
    showResult(() => runtime.preview(next ? {
      ...candidate, enabled: false, enter: { enabled: false, duration: 0 }, exit: { enabled: false, duration: 0 },
    } : candidate), next ? '当前 ID 已暂时关闭' : '已恢复对比前的灯光时刻');
  }

  function chooseDiagnostic(value: DiagnosticMode) {
    if (compare) {
      setNotice('请先返回灯光再查看诊断。');
      return;
    }
    const runtime = previewRuntime();
    if (!runtime) return;
    const accepted = runtime.setDiagnosticView(value);
    setDiagnostic(accepted ? value : 'off');
    setNotice(value === 'off' ? '已恢复正常画面' : accepted
      ? '诊断视图：可检查光束与人物遮挡' : '请先开启至少一盏正光强的遮挡光束。');
  }

  function moveLight(id: string, x: number, y: number, aimPoint = false) {
    editLamp(light => {
      x = limitNumber(x, -4, 5);
      y = limitNumber(y, -4, 5);
      if (aimPoint) {
        light.rayAimX = x;
        light.rayAimY = y;
      } else {
        light.x = x;
        light.y = y;
        if (light.type === 'directional') light.direction = directionTo(light, .5, .55);
      }
    }, aimPoint ? 'map:aim' : 'map:light', id);
  }

  function mapStart(event: ReactPointerEvent<HTMLButtonElement>, id: string, x: number, y: number) {
    const rectangle = event.currentTarget.parentElement?.getBoundingClientRect();
    if (!rectangle || rectangle.width === 0 || rectangle.height === 0) return;
    event.preventDefault();
    setSelectedId(id);
    gesture.begin();
    drag.current = { id, x, y, clientX: event.clientX, clientY: event.clientY, rectangle };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function mapMove(event: ReactPointerEvent<HTMLButtonElement>, id: string, aimPoint = false) {
    const start = drag.current;
    if (!start || start.id !== id || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    moveLight(id, start.x + (event.clientX - start.clientX) / start.rectangle.width,
      start.y + (event.clientY - start.clientY) / start.rectangle.height, aimPoint);
  }

  function mapEnd(event: ReactPointerEvent<HTMLButtonElement>) {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    gesture.end();
  }

  function markerPosition(x: number, y: number, color: string) {
    return { left: `${limitNumber(x, .025, .975) * 100}%`, top: `${limitNumber(y, .025, .975) * 100}%`, borderColor: color };
  }

  function globalNumber(label: string, key: GlobalNumber, min: number, max: number, step: number, multiplier = 1) {
    const [lo, hi] = numericLimits[key];
    const value = key === 'strength' ? config.strength : view[key];
    return <LightingNumberField label={label} value={value * multiplier} min={min} max={max} step={step}
      hardMin={lo * multiplier} hardMax={hi * multiplier} gesture={gesture} onChange={value => global(key, value / multiplier)} />;
  }

  const environment = <>
    <div className={styles.fields}>
      {globalNumber('环境亮度（%）', 'ambient', 5, 600, 1, 100)}
      {globalNumber('环境色温', 'temperature', -1, 4, .01)}
      <LightingSelect label="渲染精度" value={config.quality} choices={[
        ['high', '精细'], ['balanced', '均衡'], ['low', '流畅'],
      ]} onChange={value => global('quality', value)} />
    </div>
    <div className={styles.fields}>{(['enter', 'exit'] as const).map(phase => <div key={phase}>
      <LightingCheck label={phase === 'enter' ? '入场淡入' : '退场淡出'} value={config[phase].enabled}
        onChange={enabled => setPhase(phase, 'enabled', enabled)} />
      <LightingNumberField label={phase === 'enter' ? '入场时长（秒）' : '退场时长（秒）'} min={0} max={10}
        hardMax={600} step={.05} value={config[phase].duration / 1000} gesture={gesture}
        onChange={value => setPhase(phase, 'duration', value * 1000)} />
    </div>)}</div>
  </>;

  const timeLabel = (index: number) => index === 0 ? '起点' : index === lastFrame ? '终点' : `时刻 ${index}`;
  const motion = <div className={styles.panel}>
    <h3>灯光动画</h3>
    <LightingSelect<AnimationMode> label="播放方式" value={animation.mode} choices={animationModes}
      onChange={value => changeAnimation('mode', value)} />
    {animated && <>
      <div className={styles.fields}>
        <LightingNumberField label={animation.mode === 'pingpong' ? '单程轨迹时长（秒）' : '关键帧轨迹时长（秒）'}
          min={.1} max={60} hardMax={3600} step={.1} value={animation.duration / 1000} gesture={gesture}
          onChange={value => changeAnimation('duration', value * 1000)} />
        <LightingSelect label="变动曲线" value={animation.easing}
          choices={[[ 'smooth', '柔和加减速'], ['linear', '匀速']]} onChange={value => changeAnimation('easing', value)} />
      </div>
      {animation.mode === 'loop' && <>
        <LightingCheck label="首尾过渡" value={animation.loopTransition > 0}
          onChange={value => changeAnimation('loopTransition', value ? 1000 : 0)} />
        {animation.loopTransition > 0 && <LightingNumberField label="终点回到起点（秒）" min={.1} max={60}
          hardMin={.001} hardMax={3600} step={.1} value={animation.loopTransition / 1000} gesture={gesture}
          onChange={value => changeAnimation('loopTransition', value * 1000)} />}
        <p>完整循环 {end / 1000} 秒（轨迹 {animation.duration / 1000} 秒，首尾过渡 {animation.loopTransition / 1000} 秒）</p>
      </>}
      <div className={styles.actions}>{animation.frames.map((item, index) =>
        <Button key={index} size="small" aria-pressed={index === frame} onClick={() => chooseFrame(index)}>
          {timeLabel(index)} · {(item.at * animation.duration / 1000).toFixed(1)}s
        </Button>)}</div>
      {frame > 0 && frame < lastFrame && <LightingNumberField label="当前时刻（秒）" value={selectedFrame.at * animation.duration / 1000}
        min={(animation.frames[frame - 1].at * animation.duration + .001) / 1000}
        max={(animation.frames[frame + 1].at * animation.duration - .001) / 1000}
        step={.000001} gesture={gesture} onChange={time => {
          const candidate = structuredClone(latest.current);
          candidate.animation.frames[frame].at = time * 1000 / candidate.animation.duration;
          update(candidate, { key: 'motion:time' });
        }} />}
      <div className={styles.actions}>
        <Button size="small" disabled={animation.frames.length >= 64} onClick={addFrame}>＋ 中间时刻</Button>
        <Button size="small" onClick={() => {
          const candidate = structuredClone(latest.current);
          candidate.animation.frames.forEach((item, index) => { item.at = index / lastFrame; });
          update(candidate);
          setNotice(`已将 ${animation.frames.length} 个时刻均分，轨迹总时长为 ${animation.duration / 1000} 秒。`);
        }}>均分时刻</Button>
        <Button size="small" disabled={frame === 0 || frame === lastFrame} onClick={() => {
          const candidate = structuredClone(latest.current);
          candidate.animation.frames.splice(frame, 1);
          update(candidate, { nextFrame: frame - 1 });
        }}>移除此时刻</Button>
        {animation.mode === 'loop' && <Button size="small" onClick={() => {
          const candidate = structuredClone(latest.current);
          candidate.animation.frames[lastFrame] = { ...structuredClone(candidate.animation.frames[0]), at: 1 };
          update(candidate);
          setNotice('终点已与起点一致');
        }}>终点复制起点</Button>}
      </div>
      <label className={styles.field}>
        <span>预览时间 {(effectiveTime / 1000).toFixed(1)} / {(end / 1000).toFixed(1)} 秒
          {effectiveTime > animation.duration ? ' · 首尾过渡中' : ''}</span>
        <input type="range" min={0} max={end} step={10} value={effectiveTime} aria-label="灯光动画预览时间"
          onChange={event => seek(Number(event.target.value))} />
      </label>
      <p>{animation.frames.length} / 64 个时刻。颜色、光强和投影参数修改当前时刻，灯型和投影模式对整段生效。</p>
    </>}
  </div>;

  return <Dialog open onOpenChange={(_, data) => { if (!data.open) onClose(); }}>
    <DialogSurface style={{ width: 'calc(100vw - 32px)', maxWidth: 1100 }}>
      <DialogBody>
        <DialogTitle>灯光 · 布光与动态演出</DialogTitle>
        <DialogContent className={styles.content}>
          <div className={styles.workspace}>
            <section className={styles.previewColumn}>
              <div className={styles.previewFixed}>
                <p className={styles.caption}>灯光 ID：{config.id || '默认组'} · {animated ? `正在编辑 ${timeLabel(frame)}` : '静态布光'}</p>
                <div className={styles.map}>
                  <canvas ref={canvas} width={960} height={540} aria-label="原生游戏灯光预览" />
                  {current && (current.rayMode === 'sun' || current.shadowMode === 'follow') &&
                    <svg viewBox="0 0 960 540" aria-hidden="true" className={styles.guide}>
                      <line x1={current.x * 960} y1={current.y * 540}
                        x2={(current.rayMode === 'sun' ? current.rayAimX : .5) * 960}
                        y2={(current.rayMode === 'sun' ? current.rayAimY : .55) * 540}
                        stroke={current.color} strokeDasharray="8 8" />
                    </svg>}
                  {current?.rayMode === 'sun' && <button className={styles.marker} type="button" aria-label="拖动阳光照向点"
                    style={markerPosition(current.rayAimX, current.rayAimY, current.color)}
                    onPointerDown={event => mapStart(event, current.id, current.rayAimX, current.rayAimY)}
                    onPointerMove={event => mapMove(event, current.id, true)} onPointerUp={mapEnd}
                    onPointerCancel={mapEnd} onLostPointerCapture={gesture.end}>⊕</button>}
                  {view.lights.map((light, index) => <button key={light.id} className={styles.marker} type="button"
                    aria-label={`拖动光源${index + 1}`} aria-pressed={light.id === current?.id} disabled={compare}
                    title={`光源 ${index + 1} · X ${(light.x * 100).toFixed(1)}% / Y ${(light.y * 100).toFixed(1)}%`}
                    style={{ ...markerPosition(light.x, light.y, light.color), opacity: light.enabled ? 1 : .6 }}
                    onPointerDown={event => mapStart(event, light.id, light.x, light.y)}
                    onPointerMove={event => mapMove(event, light.id)} onPointerUp={mapEnd}
                    onPointerCancel={mapEnd} onLostPointerCapture={gesture.end}
                    onKeyDown={event => {
                      const delta: Record<string, readonly [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
                      const point = delta[event.key];
                      if (!point) return;
                      event.preventDefault();
                      const step = event.shiftKey ? .001 : .01;
                      moveLight(light.id, light.x + point[0] * step, light.y + point[1] * step);
                    }}>{index + 1}</button>)}
                </div>
                <div className={styles.actions}>
                  <Button size="small" onClick={changeCompare} aria-pressed={compare}>{compare ? '返回灯光' : '对比本组关灯'}</Button>
                  <Button size="small" onClick={undo} disabled={!canUndo}>撤销上次修改</Button>
                  <LightingSelect<DiagnosticMode> label="透光诊断" value={diagnostic} choices={[
                    ['off', '正常画面'], ['rays', '仅看光束 · 诊断'], ['occlusion', '人物遮挡 · 诊断'],
                  ]} onChange={chooseDiagnostic} />
                  <Button size="small" onClick={() => setTab('shadow')}>编辑投影</Button>
                  {animated && <Button size="small" onClick={play}>{playing ? '暂停动画' : '从头播放动画'}</Button>}
                </div>
                {editHint && <p role="status">{editHint}</p>}
                {optics && <LightingFold label="光束负担详情"><p>{optics.active
                  ? `全场景 ${optics.lights} 盏光束灯 · ${optics.occluders} 个遮挡人物 · ${optics.samples} 次采样 · 光束缓冲 ${optics.buffer?.join(' × ') ?? ''}`
                  : '请启用空气光束查看采样和缓冲大小。'}</p></LightingFold>}
              </div>
              <div className={styles.panel}>
                {!config.enabled && <Button size="small" onClick={() => global('enabled', true)}>开启本组灯光</Button>}
                {globalNumber('效果力度（%）', 'strength', 0, 800, 1, 100)}
              </div>
              <p className={styles.notice} role="status">{notice}</p>
            </section>
            <section className={styles.tools}>
              <div role="tablist" aria-label="调光工具" className={styles.tabs}>
                {tabs.map(([key, label]) => <button key={key} type="button" role="tab" id={`lighting-tab-${key}`}
                  aria-selected={tab === key} aria-controls="lighting-settings" onClick={() => setTab(key)}>{label}</button>)}
              </div>
              <div role="tabpanel" id="lighting-settings" aria-labelledby={`lighting-tab-${tab}`}>
                {tab === 'presets' ? <div className={styles.panel}>
                  <h3>{lightingPresets.length} 套精选方案</h3>
                  <div className={styles.actions}>{categories.map(label =>
                    <Button key={label} size="small" aria-pressed={category === label} onClick={() => setCategory(label)}>{label}</Button>)}</div>
                  <LightingPresetPicker selected={preset} category={category} onSelect={selectPreset} />
                  <div className={styles.swatches}>{(currentPreset?.lights ?? view.lights).slice(0, 5).map((light, index) =>
                    <span key={index} style={{ backgroundColor: light.color }} />)}</div>
                  <strong>{currentPreset?.name ?? '自定义布光'}</strong>
                  {currentPreset?.description && <p>{currentPreset.description}</p>}
                </div> : <>
                  <div className={styles.panel}>
                    <h3>当前光源</h3>
                    <div className={styles.actions}>
                      {current && <LightingSelect label="编辑光源" value={current.id} choices={view.lights.map((light, index) =>
                        [light.id, `光源 ${index + 1} · ${light.backlight ? '背光' : lightShapes.find(([value]) => value === light.type)?.[1] ?? '点光'}${light.intensity < 0 ? ' · 减光' : ''}`])}
                        onChange={setSelectedId} />}
                      <Menu>
                        <MenuTrigger disableButtonEnhancement><Button disabled={maxLights >= 32}>＋ 光源</Button></MenuTrigger>
                        <MenuPopover><MenuList>{addLightOptions.map(([kind, label]) =>
                          <MenuItem key={kind} onClick={() => addLight(kind)}>{label}</MenuItem>)}</MenuList></MenuPopover>
                      </Menu>
                      {current && <>
                        <Button size="small" disabled={maxLights >= 32} onClick={duplicateLight}>复制</Button>
                        <Button size="small" onClick={removeLight}>移除</Button>
                      </>}
                      <span>{view.lights.length} / 32</span>
                    </div>
                    {current && <LightingCheck label="启用当前光源" value={current.enabled} onChange={value => setLight('enabled', value)} />}
                  </div>
                  {tab === 'motion' ? motion : current ? <LightingParameterPanel
                    key={current.id}
                    tab={tab} light={current} group={config} actors={actors} gesture={gesture} thumbnails={thumbnails}
                    onLight={setLight} onShape={shape => eachLamp(light => {
                      light.type = shape;
                      if (shape === 'disk') light.areaAspect = 1;
                      else if (shape === 'tube') light.areaAspect = 6;
                      else if (shape === 'window') Object.assign(light, { areaAspect: 1.5, windowBars: 3, windowOpen: .65 });
                    }, 'shape', animated ? '光源形状已同步到本灯所有关键帧' : undefined)}
                    onSide={side => eachLamp(light => {
                      light.backlight = side === 'back';
                      light.z = (side === 'back' ? -1 : 1) * Math.max(.35, Math.abs(light.z));
                    }, 'side', animated ? '前后关系已同步到本灯所有关键帧' : undefined)}
                    onBeam={value => eachLamp(light => {
                      light.rayMode = value;
                      if (value !== 'legacy') {
                        if (light.rays === 0) light.rays = 1.2;
                        if (light.type === 'ambient') light.type = 'point';
                        if (light.intensity === 0) light.intensity = .8;
                      }
                    }, 'beam')} onAim={aim} onTargets={changeTargets} onScope={setTargetScope}
                    onLinkShadow={linkShadow} onEnableShadow={enableShadow} onOpenShadow={() => setTab('shadow')}
                    environment={environment} phaseActions={<div className={styles.actions}>
                      <Button size="small" onClick={loadScene}>载入本句画面</Button>
                      <Button size="small" onClick={() => showPhase(true)}>预览入场</Button>
                      <Button size="small" onClick={() => showPhase(false)}>预览退场</Button>
                    </div>} />
                    : <p>{config.enabled ? '点击“＋ 光源”添加光源。' : '本句关闭当前 ID 的灯光。'}</p>}
                </>}
              </div>
            </section>
          </div>
        </DialogContent>
        <DialogActions>
          <Button size="small" onClick={onClose}>取消</Button>
          <Button size="small" appearance="primary" onClick={() => {
            clearPreview();
            onApply(latest.current);
          }}>应用到当前句子</Button>
        </DialogActions>
      </DialogBody>
    </DialogSurface>
  </Dialog>;
}

export default function SetLighting(props: ISentenceEditorProps) {
  const [open, setOpen] = useState(false);
  const [preset, setPreset] = useState('');
  const source = useMemo(() => {
    try { return { config: readLighting(props.sentence.content) }; }
    catch (error) { return { config: defaultLightingConfig, error: errorMessage(error) }; }
  }, [props.sentence.content]);
  const { config, error } = source;
  const save = (next: LightingConfig, args = props.sentence.args) => props.onSubmit(
    lightingSentence(next, { ...props.sentence, args }),
  );
  const savePreset = (value: string) => {
    setPreset(value);
    if (value) save(applyLightingPreset(lightingPresets[Number(value)], config));
  };
  const time = (phase: 'enter' | 'exit') => config[phase].enabled ? `${config[phase].duration / 1000} 秒` : '立即';

  return <div className={`${sentenceStyles.sentenceEditorContent} hnl-native-card`}>
    {error ? <div className={sentenceStyles.editItem}>
      <p role="alert">灯光 JSON 无效：{error}</p>
      <Button onClick={() => save(defaultLightingConfig)}>恢复默认灯光</Button>
      {props.extraOptions}
    </div> : <>
      <div className={sentenceStyles.editItem}>
        <CommonOptions title="关闭灯光"><TerreToggle title="" isChecked={!config.enabled}
          onText="关闭本句 ID 灯光，使用退场设置" offText="显示本句 ID 灯光，使用入场设置"
          onChange={value => save({ ...config, enabled: !value })} /></CommonOptions>
        <CommonOptions title="灯光 ID（可选）">
          <LightingText label="灯光 ID" value={config.id} placeholder="默认组" maxLength={100}
            onChange={value => save({ ...config, id: value })} />
        </CommonOptions>
        <CommonOptions title="快速预设"><LightingPresetPicker selected={preset} onSelect={savePreset} /></CommonOptions>
        <CommonOptions title="灯光设置"><Button onClick={() => setOpen(true)}>打开灯光编辑器</Button></CommonOptions>
        <span>{config.enabled ? `${config.lights.length} 个光源 · 入场 ${time('enter')} · 退场 ${time('exit')}`
          : `关闭 ${config.id || '默认组'} · 退场 ${time('exit')}`}</span>
      </div>
      <div className={sentenceStyles.editItem}>
        {executionOptions.map(([key, title, onText, offText]) => <CommonOptions title={title} key={key}>
          <TerreToggle title="" isChecked={getArgByKey(props.sentence, key) === true} onText={onText} offText={offText}
            onChange={value => {
              const args = props.sentence.args.filter(arg => arg.key !== key);
              if (value) args.push({ key, value: true });
              save(config, args);
            }} />
        </CommonOptions>)}
        {props.extraOptions}
      </div>
    </>}
    {open && !error && <LightingDialog props={props} initial={config} initialPreset={preset}
      onClose={() => setOpen(false)} onApply={next => { save(next); setOpen(false); }} />}
  </div>;
}
