import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  Button, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle,
} from '@fluentui/react-components';
import { t } from '@lingui/macro';
import { commandType } from 'webgal-parser/src/interface/sceneInterface';
import { EditorPreviewClient, normalizeSceneName } from '@/utils/editorPreviewClient';
import { eventBus } from '@/utils/eventBus';
import TerreToggle from '@/components/terreToggle/TerreToggle';
import useEditorStore from '@/store/useEditorStore';
import type { ISentenceEditorProps } from './index';
import CommonOptions from '../components/CommonOption';
import { parseScene } from '../parser';
import { getArgByKey } from '../utils/getArgByKey';
import {
  applyCameraPreset, blankCameraFigure, cameraEndpoint, cameraObjectValues, cameraSentence, clamp,
  chooseCameraObjects, defaultCameraConfig, dragCamera, normalizeCameraConfig, observeCamera,
  readCameraConfig, readCameraFlags, updateCameraField, wholeCamera,
  type CameraActor, type CameraBounds, type CameraConfig, type CameraField, type CameraFigureParameters, type CameraFlags,
  type CameraPoint, type CameraPreset, type CameraPreviewRuntime, type CameraSession,
} from '../utils/cameraEditor';
import styles from './setCamera.module.scss';
import sentenceStyles from './sentenceEditor.module.scss';

const fallbackSize = { width: 1920, height: 1080 };
const backgroundId = 'bg-main';
const initialObservation = { zoom: 1, x: 0, y: 0 };
const initialPanel = { selected: 0, referenceId: '', linked: true, lockX: false, lockY: false, guides: true };
const figureSlots = ['left', 'right', 'left13', 'right13', 'left14', 'right14'] as const;
let previewOwner: symbol | undefined;

function CameraPresetPicker({ value, onChange }: { value: CameraPreset | ''; onChange: (value: CameraPreset) => void }) {
  const options: [CameraPreset, string][] = [
    ['push', t`缓慢推近`], ['pull', t`缓慢拉远`], ['left', t`向左取景`], ['right', t`向右取景`],
    ['up', t`向上取景`], ['down', t`向下取景`], ['actor', t`人物特写`], ['cross', t`从左移向右`],
    ['restore', t`恢复全部运镜`], ['capture', t`记录当前构图`],
  ];
  return <select aria-label={t`整体运镜方案`} value={value} onChange={event => {
    if (event.target.value) onChange(event.target.value as CameraPreset);
  }}><option value="">{t`自定义路径`}</option>{options.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>;
}

function previewFrame() {
  return document.getElementById('gamePreviewIframe') as HTMLIFrameElement | null;
}

function cameraRuntime() {
  try {
    const window = previewFrame()?.contentWindow as (Window & { WebGALCamera?: CameraPreviewRuntime }) | null;
    return window?.WebGALCamera;
  } catch {
    return undefined;
  }
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function figureReferenceName(source: string) {
  const legacy = /^(?:figure\/)?__shared\/[a-f0-9]+\/(.+)$/i.exec(source);
  const shared = /^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?\/webvideo-shared\/[a-f0-9]{32}\/[a-f0-9]{32}\/(.+)$/i.exec(source);
  const filename = (legacy?.[1] ?? shared?.[1])?.split('/').at(-1);
  if (!filename) return source.split('/')[0] || source;
  try { return decodeURIComponent(filename); }
  catch { return filename; }
}

function NumberField(props: {
  label: string; value: number; min: number; max: number; step?: number; disabled?: boolean;
  sliderMin?: number; sliderMax?: number; sliderStep?: number; mixed?: boolean; hideSlider?: boolean;
  onChange: (value: number) => void;
}) {
  const display = Number(props.value.toFixed(3)).toString();
  const [text, setText] = useState<string>();
  return <label className={`${styles.field} hcm-field`}>
    {!props.hideSlider && <span>{props.label}</span>}
    {props.mixed && <small>{t`所选对象值不同；修改将统一本项`}</small>}
    <div className={props.hideSlider ? styles.singleNumber : `${styles.numberSlider} hcm-number-slider`}>
    {!props.hideSlider && <input type="range" aria-label={t`${props.label}滑块`} min={props.sliderMin ?? props.min} max={props.sliderMax ?? props.max}
      step={props.sliderStep ?? props.step ?? 1} disabled={props.disabled}
      value={clamp(props.value, props.sliderMin ?? props.min, props.sliderMax ?? props.max)}
      onChange={event => props.onChange(Number(event.target.value))} />}
    <input type="number" aria-label={props.label} value={text ?? display} min={props.min} max={props.max} step={props.step ?? 1}
      disabled={props.disabled} onChange={event => setText(event.target.value)}
      onBlur={() => {
        if (text?.trim() && Number.isFinite(Number(text))) props.onChange(clamp(Number(text), props.min, props.max));
        setText(undefined);
      }}
      onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }} />
    </div>
  </label>;
}

function CameraDepthOptions({ depth, figures, onChange }: {
  depth: CameraPoint['depth']; figures: CameraActor[]; onChange: (value: CameraPoint['depth']) => void;
}) {
  const focused = depth?.id ? [depth.id] : depth?.focusIds;
  const chosen = focused || depth?.blurIds;
  const setIds = (ids: string[], focus: boolean) => onChange({
    id: '', bg: depth?.bg ?? 0, others: depth?.others ?? 6,
    [focus ? 'focusIds' : 'blurIds']: ids,
  });
  return <div className={`${styles.focusOptions} hcm-focus-options`}>
    <label className={styles.field}><span>{t`局部景深`}</span>
      <select value={depth ? depth.all ? '@all' : chosen ? '@pick' : '@bg' : ''} onChange={({ target }) => {
        if (target.value === '@pick') setIds([], false);
        else if (target.value === '@all') onChange({ id: '', all: true, bg: 0, others: chosen && depth?.others || 6 });
        else onChange(target.value ? { id: '', bg: depth?.bg ?? 10, others: depth?.others ?? 6 } : undefined);
      }}>
        <option value="">{t`关闭`}</option>
        <option value="@bg">{t`仅虚化背景`}</option>
        <option value="@all">{t`虚化全部立绘（背景可调）`}</option>
        <option value="@pick">{t`对焦立绘`}</option>
      </select>
    </label>
    {chosen && <>
      <div className={`${styles.actions} hcm-work-tools`}>
        <Button size="small" aria-pressed={!focused} onClick={() => setIds(chosen, false)}>{t`勾选虚化`}</Button>
        <Button size="small" aria-pressed={!!focused} onClick={() => setIds(chosen, true)}>{t`勾选对焦`}</Button>
        <span>{t`可多选`}</span>
      </div>
      <div className={`${styles.actors} hcm-actors`}>
        {figures.map(({ id, name }) => <label className="hcm-check" key={id}>
          <input type="checkbox" checked={chosen.includes(id)} onChange={event => {
            setIds(event.target.checked ? [...chosen, id] : chosen.filter(item => item !== id), !!focused);
          }} /> {id} · {name}
        </label>)}
      </div>
      <p className={styles.help}>{!figures.length ? t`请先载入有立绘的画面。`
        : focused ? chosen.length ? t`勾选的立绘保持清晰，其余立绘虚化。` : t`请选择要保持清晰的立绘。未勾选时不虚化立绘。`
          : t`只虚化勾选的立绘，其余立绘保持清晰。`}</p>
    </>}
    {depth && <>
      {(depth.all || chosen) && <NumberField
        label={focused ? t`其他立绘虚化` : chosen ? t`选中立绘虚化` : figures.length > 1 ? t`全部立绘虚化` : t`立绘虚化`}
        min={0} max={30} step={.5} value={depth.others} onChange={others => onChange({ ...depth, others })} />}
      <NumberField label={t`背景虚化`} min={0} max={30} step={.5}
        value={depth.bg} onChange={bg => onChange({ ...depth, bg })} />
    </>}
  </div>;
}

interface CameraGesture {
  pointerId: number;
  x: number;
  y: number;
  rectangle: DOMRect;
  config: CameraConfig;
  targets: string[] | null;
  session: CameraSession;
  pan: boolean;
  view: typeof initialObservation;
  scale: boolean;
  selectOnly: boolean;
  dragged: boolean;
}

function CameraDialog({ props, initial, actors, theme, view, setView, panel, setPanel, preset, setPreset, onClose }: {
  props: ISentenceEditorProps; initial: CameraConfig; actors: CameraActor[]; view: typeof initialObservation;
  theme: 'dark' | 'light'; setView: React.Dispatch<React.SetStateAction<typeof initialObservation>>;
  panel: typeof initialPanel; setPanel: React.Dispatch<React.SetStateAction<typeof initialPanel>>;
  preset: CameraPreset | ''; setPreset: (value: CameraPreset | '') => void; onClose: () => void;
}) {
  const [config, setConfig] = useState(() => structuredClone(initial));
  const latestConfig = useRef(config);
  const [flags, setFlags] = useState<CameraFlags>(() => readCameraFlags(props.sentence));
  const [selection, setSelection] = useState<string[]>([]);
  const [whole, setWhole] = useState(false);
  const [tool, setTool] = useState<'select' | 'move' | 'scale'>('select');
  const [fitted, setFitted] = useState({ width: 480, height: 270 });
  const spaceHeld = useRef(false);
  const owner = useRef(Symbol());
  const [creating, setCreating] = useState(false);
  const creatingRef = useRef(false);
  const [session, setSession] = useState<CameraSession>();
  const sessionRef = useRef<CameraSession>();
  const canvas = useRef<HTMLCanvasElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const wheelHandler = useRef<(event: WheelEvent) => void>();
  const animation = useRef(0);
  const gesture = useRef<CameraGesture>();
  const loadGeneration = useRef(0);
  const loadTimer = useRef<number>();
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState(t`先载入画面，再选择背景或立绘单独调整；需要一起拖动时开启整体联动。`);
  const [error, setError] = useState('');
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [boxes, setBoxes] = useState<Record<string, CameraBounds>>({});
  const [previewActors, setPreviewActors] = useState<CameraActor[]>();

  const activeSession = sessionRef.current;
  const { referenceId, linked, lockX, lockY, guides } = panel;
  const selected = Math.min(panel.selected, config.points.length - 1);
  function setPanelField<K extends keyof typeof initialPanel>(key: K, value: (typeof initialPanel)[K]) {
    setPanel(previous => ({ ...previous, [key]: value }));
  }
  const size = session?.capture.size ?? fallbackSize;
  const move = config.action === 'move';
  const group = config.scope === 'stage' || whole;
  const targets = group ? null : selection;
  const editable = group || selection.length > 0;
  const point = config.points[selected];
  const duration = cameraEndpoint(config);
  const optionNames = new Map<string, string>([[backgroundId, t`背景`]]);
  const figures = previewActors ?? actors;
  for (const actor of figures) optionNames.set(actor.id, `${actor.name} · ${actor.id}`);
  const figureOptions = [...optionNames].filter(([id]) => id !== backgroundId);
  const editingLabel = group ? t`整个画面一起调整` : selection.length
    ? selection.map(id => optionNames.get(id) ?? id).join('、') : t`尚未选择对象`;

  const stop = () => {
    cancelAnimationFrame(animation.current);
    animation.current = 0;
    setPlaying(false);
  };

  function show(candidate: CameraConfig, at: number) {
    const preview = sessionRef.current;
    if (!preview) return false;
    try {
      if (preview.runtime.version !== '1.2.1') throw new Error(t`请刷新游戏预览以载入新版便捷运镜`);
      previewOwner = owner.current;
      const result = preview.runtime.preview(candidate, at);
      setTime(at);
      const capture = preview.runtime.objects();
      sessionRef.current = { runtime: preview.runtime, capture };
      const { objects } = capture;
      setBoxes(Object.fromEntries(objects.map(({ id, bounds }) => [id, bounds])));
      setStatus(result.targets.length ? t`完整构图预览：${result.targets.length} 个对象；切换选择保留其他对象的调整`
        : candidate.points.some(point => point.depth) ? t`正在预览局部景深，无需选择运镜对象`
          : t`尚未调整对象，当前构图保持原样；请选择对象或开启整体联动`);
      return true;
    } catch (failure) {
      setStatus(errorText(failure));
      return false;
    }
  }

  function clearPreview() {
    if (previewOwner !== owner.current) return;
    sessionRef.current?.runtime.clearPreview();
    previewOwner = undefined;
  }

  const update = (candidate: CameraConfig, index = selected, forcePreview = false) => {
    stop();
    latestConfig.current = candidate;
    setConfig(candidate);
    setPanelField('selected', index);
    setPreset('');
    try {
      normalizeCameraConfig(candidate);
      setError('');
      if (forcePreview || sessionRef.current?.runtime.status().preview) show(candidate, cameraEndpoint(candidate, index));
    } catch (failure) {
      setError(errorText(failure));
      clearPreview();
    }
  };

  const editPoint = (values: Partial<CameraPoint>) => {
    const points = config.points.map((item, index) => index === selected ? { ...item, ...values } : item);
    update({ ...config, points }, selected, true);
  };

  function editFocus(values: Partial<CameraPoint>, forcePreview = true) {
    try {
      const next = wholeCamera(config, activeSession);
      Object.assign(next.points[selected], values);
      update(next, selected, forcePreview);
    } catch (failure) {
      setError(errorText(failure));
    }
  }

  function load() {
    stop();
    clearPreview();
    sessionRef.current = undefined;
    gesture.current = undefined;
    setSession(undefined);
    setBoxes({});
    setTime(0);
    setLoading(true);
    setStatus(t`正在载入运镜前画面…`);
    const generation = ++loadGeneration.current;
    window.clearTimeout(loadTimer.current);
    const previous = EditorPreviewClient.getLastStageSnapshot();
    const startLine = props.sentence.startLine;
    const sceneName = normalizeSceneName(props.targetPath);
    const sent = EditorPreviewClient.sendSyncScene({
      scenePath: props.targetPath, lineNumber: startLine + 1, lineCommandString: 'wait:0;',
      force: true, settleMode: 'immediate', stopBeforeTarget: true,
    });
    if (!sent) {
      setLoading(false);
      setStatus(t`游戏预览尚未连接。打开游戏预览后，重新载入画面。`);
      return;
    }
    const deadline = performance.now() + 15000;
    const waitForStage = () => {
      if (generation !== loadGeneration.current) return;
      const snapshot = EditorPreviewClient.getLastStageSnapshot();
      if (snapshot && snapshot !== previous && snapshot.sceneName === sceneName && snapshot.sentenceId === startLine) {
        try {
          const runtime = cameraRuntime();
          const stage = runtime?.status();
          if (runtime && stage?.ready) {
            const capture = runtime.objects();
            sessionRef.current = { runtime, capture };
            setSession(sessionRef.current);
            setBoxes(Object.fromEntries(capture.objects.map(({ id, bounds }) => [id, bounds])));
            setPreviewActors(stage.actors);
            setLoading(false);
            show(latestConfig.current, 0);
            return;
          }
        } catch {
          // The stage snapshot can arrive while the renderer is still loading assets.
        }
      }
      if (performance.now() < deadline) {
        loadTimer.current = window.setTimeout(waitForStage, 100);
      } else {
        setLoading(false);
        setStatus(t`载入运镜前画面超时，请确认游戏预览已打开后重试。`);
      }
    };
    loadTimer.current = window.setTimeout(waitForStage, 150);
  }

  useEffect(() => {
    if (!loading) return;
    const generation = loadGeneration.current;
    const onReady = ({ ready }: { ready: boolean }) => {
      if (ready && generation === loadGeneration.current && !sessionRef.current) load();
    };
    eventBus.on('editor-preview:ready', onReady);
    return () => eventBus.off('editor-preview:ready', onReady);
  }, [loading, props.targetPath, props.sentence.startLine]);

  useEffect(() => {
    load();
    return () => {
      ++loadGeneration.current;
      window.clearTimeout(loadTimer.current);
      cancelAnimationFrame(animation.current);
      clearPreview();
      sessionRef.current = undefined;
    };
  }, [props.targetPath, props.sentence.startLine]);

  useEffect(() => {
    const pane = viewport.current;
    if (!pane) return;
    const fit = () => {
      const width = Math.min(pane.clientWidth, pane.clientHeight * size.width / size.height);
      setFitted({ width, height: width * size.height / size.width });
    };
    const resize = new ResizeObserver(fit);
    resize.observe(pane);
    fit();
    return () => resize.disconnect();
  }, [size.width, size.height]);

  useEffect(() => {
    if (!session || !canvas.current) return;
    const target = canvas.current;
    const context = target.getContext('2d');
    const source = previewFrame()?.contentDocument?.getElementById('pixiCanvas');
    if (!context || !source || source.tagName !== 'CANVAS') {
      setStatus(t`游戏预览画布尚未就绪。`);
      return;
    }
    let imageFrame = 0;
    let lastDraw = 0;
    let lastRead = 0;
    const draw = (now: number) => {
      if (sessionRef.current?.runtime !== session.runtime) return;
      if (now - lastDraw >= 60) {
        lastDraw = now;
        context.clearRect(0, 0, target.width, target.height);
        context.drawImage(source as HTMLCanvasElement, 0, 0, target.width, target.height);
        if (now - lastRead >= 250) {
          lastRead = now;
          const capture = session.runtime.objects();
          sessionRef.current = { runtime: session.runtime, capture };
          setBoxes(Object.fromEntries(capture.objects.map(({ id, bounds }) => [id, bounds])));
        }
      }
      imageFrame = requestAnimationFrame(draw);
    };
    imageFrame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(imageFrame);
  }, [session]);

  function play() {
    stop();
    if (!show(config, 0) || duration === 0) return;
    const start = performance.now();
    setPlaying(true);
    const tick = (now: number) => {
      const at = Math.min(duration, now - start);
      if (show(config, at) && at < duration) animation.current = requestAnimationFrame(tick);
      else stop();
    };
    animation.current = requestAnimationFrame(tick);
  }

  function chooseObject(id: string, additive: boolean) {
    setWhole(false);
    const { ids: next } = chooseCameraObjects({ mode: whole ? 'all' : 'selection', ids: selection }, id, additive);
    setSelection(next);
    const figureId = next.filter(target => target !== backgroundId).at(-1);
    if (figureId) setPanelField('referenceId', figureId);
    return next;
  }

  function pointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    const currentSession = sessionRef.current;
    const rectangle = canvas.current?.getBoundingClientRect();
    if (!currentSession || !rectangle || (event.button !== 0 && event.button !== 1)) return;
    event.preventDefault();
    event.currentTarget.focus();
    event.currentTarget.setPointerCapture(event.pointerId);
    const pan = event.button === 1 || spaceHeld.current;
    const x = (event.clientX - rectangle.left) / rectangle.width * size.width;
    const y = (event.clientY - rectangle.top) / rectangle.height * size.height;
    let nextTargets = targets;
    if (!pan && move && config.scope === 'objects' && (event.shiftKey || (!group && (tool === 'select' || !selection.length)))) {
      const hit = [...currentSession.capture.objects].reverse().find(object => {
        const box = boxes[object.id];
        return box && x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;
      });
      if (hit) {
        nextTargets = chooseObject(hit.id, event.shiftKey);
        if (tool === 'select' && !event.shiftKey) setTool('move');
      } else if (!event.shiftKey) {
        nextTargets = [];
        setWhole(false);
        setSelection([]);
      }
    }
    gesture.current = {
      pointerId: event.pointerId, x: event.clientX, y: event.clientY, rectangle, config, targets: nextTargets,
      scale: tool === 'scale', selectOnly: event.shiftKey, pan, view, session: currentSession, dragged: false,
    };
  }

  function pointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = gesture.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) drag.dragged = true;
    if (drag.pan) {
      setView({ ...drag.view, x: drag.view.x + dx, y: drag.view.y + dy });
      return;
    }
    if (!move || drag.selectOnly || !drag.dragged) return;
    if (drag.targets && !drag.targets.length) {
      setStatus(t`请先选择对象；需要一起拖动时请开启整体联动`);
      return;
    }
    const change = !drag.scale ? {
      x: lockX ? 0 : dx / drag.rectangle.width * size.width,
      y: lockY ? 0 : dy / drag.rectangle.height * size.height,
    } : {
      x: (drag.x - drag.rectangle.left) / drag.rectangle.width * size.width,
      y: (drag.y - drag.rectangle.top) / drag.rectangle.height * size.height,
      factor: Math.exp(-dy * .005),
    };
    try {
      update(dragCamera(drag.config, selected, drag.targets, change, drag.session), selected, true);
    } catch (failure) {
      setStatus(errorText(failure));
    }
  }

  function editGeometry(key: CameraField, value: number) {
    try {
      update(updateCameraField(config, selected, targets, key, value, linked, sessionRef.current), selected, true);
    } catch (failure) {
      setError(errorText(failure));
    }
  }

  wheelHandler.current = event => {
    event.preventDefault();
    const currentSession = sessionRef.current;
    const rectangle = canvas.current?.getBoundingClientRect();
    if (!currentSession || !rectangle) return;
    const factor = Math.exp(-clamp(event.deltaY, -200, 200) * .002);
    if (!move || (!event.ctrlKey && tool !== 'scale')) {
      const pane = viewport.current?.getBoundingClientRect();
      if (!pane) return;
      const x = event.clientX - pane.left - pane.width / 2;
      const y = event.clientY - pane.top - pane.height / 2;
      setView(previous => observeCamera(previous, factor, x, y));
      return;
    }
    if (!editable) {
      setStatus(t`请先选择对象；需要一起缩放时请开启整体联动`);
      return;
    }
    try {
      update(dragCamera(config, selected, targets, {
        x: (event.clientX - rectangle.left) / rectangle.width * size.width,
        y: (event.clientY - rectangle.top) / rectangle.height * size.height,
        factor,
      }, currentSession), selected, true);
    } catch (failure) {
      setStatus(errorText(failure));
    }
  };
  useEffect(() => {
    const node = viewport.current;
    const handler = (event: WheelEvent) => wheelHandler.current?.(event);
    node?.addEventListener('wheel', handler, { passive: false });
    return () => node?.removeEventListener('wheel', handler);
  }, []);

  let displayGeometry = point;
  let geometryValues: ReturnType<typeof cameraObjectValues> = [];
  if (targets?.length) {
    try {
      geometryValues = cameraObjectValues(config, selected, targets, activeSession);
      displayGeometry = { ...point, ...geometryValues[0] };
    } catch {
      // Geometry remains editable if the preview target is no longer available.
    }
  }

  function geometryField(label: string, key: CameraField) {
    const isZoom = key.startsWith('zoom');
    const multiplier = isZoom ? 100 : 1;
    const value = displayGeometry[key] ?? 0;
    const max = key === 'rotation' ? 3600000 : 100000;
    const range = isZoom ? { min: 10, max: 1000 } : { min: -max, max };
    const halfAxis = (key === 'offsetX' ? size.width : size.height) / 2;
    const sliderMax = key === 'rotation' ? 180 : halfAxis;
    return <NumberField key={`${selected}:${selection.join(',')}:${key}`} label={label} value={value * multiplier}
      {...range} sliderMin={isZoom ? 50 : -sliderMax} sliderMax={isZoom ? 300 : sliderMax}
      sliderStep={key === 'rotation' ? .1 : undefined}
      mixed={geometryValues.some(geometry => Math.abs((geometry[key] ?? 0) - value) > .00001)}
      disabled={!editable} onChange={value => editGeometry(key, value / multiplier)} />;
  }

  function movePoint(direction: -1 | 1) {
    const points = [...config.points];
    const destination = selected + direction;
    [points[selected], points[destination]] = [points[destination], points[selected]];
    update({ ...config, points }, destination);
  }

  function save() {
    try {
      const sentence = cameraSentence(config, props.sentence, flags);
      clearPreview();
      props.onSubmit(sentence);
      onClose();
    } catch (failure) {
      setError(errorText(failure));
    }
  }

  function cancel() {
    setPanelField('selected', Math.min(selected, initial.points.length - 1));
    setPreset('');
    onClose();
  }

  const calculatorId = figures.some(actor => actor.id === referenceId) ? referenceId : figures.length === 1 ? figures[0].id : '';
  const calculation = useMemo<{ parameters?: CameraFigureParameters; message?: string }>(() => {
    if (!session) return { message: t`请先载入运镜前画面` };
    if (!calculatorId) return { message: t`请先选择参考立绘` };
    try {
      if (!session.runtime.figureParameters) throw new Error(t`请刷新游戏预览以载入参数计算器`);
      return { parameters: session.runtime.figureParameters(config, selected, calculatorId) };
    } catch (failure) {
      return { message: errorText(failure) };
    }
  }, [session, config, selected, calculatorId]);

  async function createFigure() {
    const { parameters } = calculation;
    if (!parameters || !props.onInsertAfter || creatingRef.current || !sessionRef.current) return;
    creatingRef.current = true;
    setCreating(true);
    stop();
    clearPreview();
    sessionRef.current = undefined;
    setSession(undefined);
    const generation = ++loadGeneration.current;
    try {
      await props.onInsertAfter(blankCameraFigure(parameters));
      if (generation === loadGeneration.current) load();
    } catch (failure) {
      if (generation === loadGeneration.current) setError(errorText(failure));
    } finally {
      creatingRef.current = false;
      setCreating(false);
    }
  }

  function resultField(label: string, value: number) {
    return <label className={styles.field}><span>{label}</span>
      <input aria-label={label} readOnly value={Number(value.toFixed(6)).toString()} />
    </label>;
  }

  function changeFlag(key: keyof CameraFlags, value: boolean) {
    setFlags(previous => ({ ...previous, [key]: value,
      ...(key === 'next' && value ? { continue: false } : {}),
      ...(key === 'continue' && value ? { next: false } : {}),
    }));
  }

  const parameters = calculation.parameters;
  const transform = parameters?.transform;

  const visibleBoxes = Object.entries(boxes).filter(([target]) => group || selection.includes(target));

  return <Dialog open onOpenChange={(_event, data) => { if (!data.open) cancel(); }}>
    <DialogSurface className={`${styles.surface} hcm-dialog`} data-hcm-theme={theme}>
      <DialogBody>
        <DialogTitle>{t`便捷运镜 · 联动取景`}</DialogTitle>
        <DialogContent className={styles.content}>
          <div className={`${styles.header} hcm-header`}>
          <div className={styles.targetPicker}>
          <div className={`${styles.actions} hcm-points`} aria-label={t`运镜路径`}>
            <span>{t`当前构图 →`}</span>
            {config.points.map((item, index) => <Button key={index} size="small" aria-pressed={selected === index}
              aria-label={t`运镜第 ${index + 1} 段`}
              appearance={selected === index ? 'primary' : 'secondary'} onClick={() => {
                stop(); setPanelField('selected', index);
                if (sessionRef.current?.runtime.status().preview) show(config, cameraEndpoint(config, index));
              }}>{index + 1} · {item.duration / 1000}{t`秒`}</Button>)}
            {move && <Button size="small" disabled={config.points.length >= 8} onClick={() => {
              const points = [...config.points];
              points.splice(selected + 1, 0, { ...structuredClone(point), duration: 1200 });
              update({ ...config, points }, selected + 1);
            }}>{t`＋ 添加一段`}</Button>}
          </div>
          {move && <div className={`${styles.targetPicker} hcm-edit-scope`}>
            <div className={`${styles.actions} hcm-work-tools`}>
              <strong>{t`操作范围`}</strong>
              <Button size="small" disabled={config.scope === 'stage'} aria-pressed={!group} onClick={() => {
                setWhole(false); setTool(selection.length ? 'move' : 'select');
              }}>{t`单独／多选调整`}</Button>
              <Button size="small" aria-pressed={group} onClick={() => { setWhole(true); setTool('move'); }}>{t`整体联动`}</Button>
              <span role="status">{t`当前编辑：${editingLabel}`}</span>
            </div>
            {config.scope === 'objects' && <div className={`${styles.targets} hcm-object-choices`}>
              {[...optionNames].map(([id, name]) => <Button key={id} size="small" aria-label={t`编辑对象 ${name}`}
                aria-pressed={!group && selection.includes(id)} onClick={event => { chooseObject(id, event.shiftKey); setTool('move'); }}>
                {name}
              </Button>)}
              <Button size="small" onClick={() => { setWhole(false); setSelection([]); }}>{t`清除选择`}</Button>
            </div>}
          </div>}
          </div>
          <section className={`${styles.panel} ${styles.calculator} hcm-panel hcm-calculator`} aria-label={t`等效立绘参数`}>
            <h3>{t`等效立绘参数 · 第 ${selected + 1} 段终点`}</h3>
            <label className={styles.field}><span>{t`参考立绘`}</span><select value={calculatorId} onChange={event => setPanelField('referenceId', event.target.value)}>
              <option value="">{t`请选择立绘`}</option>
              {figureOptions.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select></label>
            {parameters && transform ? <div className={`${styles.calculatorValues} hcm-calculator-values`}>
              {resultField(t`左侧 X（px）`, parameters.x.left)}{resultField(t`中间 X（px）`, parameters.x.center)}
              {resultField(t`右侧 X（px）`, parameters.x.right)}{resultField(t`Y（px）`, transform.position.y)}
              {Math.abs(transform.scale.x - transform.scale.y) < 1e-9 ? resultField(t`缩放（倍）`, transform.scale.x) : <>
                {resultField(t`X 缩放（倍）`, transform.scale.x)}{resultField(t`Y 缩放（倍）`, transform.scale.y)}
              </>}
            </div> : <p className={styles.help}>{calculation.message}</p>}
            <Button size="small" disabled={!parameters || creating || !props.onInsertAfter} onClick={() => void createFigure()}>
              {creating ? t`正在创建…` : t`在当前语句下方添加位置缩放一致的空置立绘语句`}
            </Button>
            <p className={styles.help}>{t`只读；点击按钮才新增语句，素材和 ID 均留空。`}</p>
          </section>
          </div>
          <div className={`${styles.columns} hcm-editor`}>
            <section className={`${styles.preview} hcm-preview-column`} aria-label={t`运镜预览`}>
              <div className={`${styles.actions} hcm-work-tools`}>
                <Button size="small" aria-pressed={tool === 'select'} disabled={config.scope === 'stage'} onClick={() => {
                  setTool('select'); setWhole(false);
                }}>{t`选择对象`}</Button>
                <Button size="small" aria-pressed={tool === 'move'} onClick={() => setTool('move')}>{t`移动对象`}</Button>
                <Button size="small" aria-pressed={tool === 'scale'} onClick={() => setTool('scale')}>{t`缩放对象`}</Button>
                <label><input type="checkbox" checked={lockX} onChange={event => setPanelField('lockX', event.target.checked)} /> {t`锁定 X`}</label>
                <label><input type="checkbox" checked={lockY} onChange={event => setPanelField('lockY', event.target.checked)} /> {t`锁定 Y`}</label>
                <label><input type="checkbox" checked={guides} onChange={event => setPanelField('guides', event.target.checked)} /> {t`三分线`}</label>
              </div>
              <div ref={viewport} className={`${styles.viewport} hcm-viewer`} tabIndex={0} aria-label={t`运镜交互工作区`}
                data-drag={session && move ? tool : undefined} onPointerDown={pointerDown} onPointerMove={pointerMove}
                onLostPointerCapture={() => { gesture.current = undefined; }} onPointerCancel={() => { gesture.current = undefined; }}
                onPointerUp={event => {
                  if (gesture.current?.pointerId !== event.pointerId) return;
                  gesture.current = undefined;
                  if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
                }} onBlur={() => { spaceHeld.current = false; }}
                onKeyDown={event => { if (event.code === 'Space') { event.preventDefault(); spaceHeld.current = true; } }}
                onKeyUp={event => { if (event.code === 'Space') { event.preventDefault(); spaceHeld.current = false; } }}>
                <div className={`${styles.viewLayer} hcm-view-layer`} style={{ ...fitted,
                  transform: `translate(-50%, -50%) translate(${view.x}px, ${view.y}px) scale(${view.zoom})`,
                }}>
                  <canvas ref={canvas} width={960} height={Math.round(960 * size.height / size.width)} aria-label={t`运镜游戏预览`} />
                  <svg viewBox={`0 0 ${size.width} ${size.height}`} className={`${styles.guides} hcm-box-layer`} aria-hidden="true">
                    {guides && [1, 2].map(position => <g key={position} className={styles.guideLine}>
                      <line x1={position * size.width / 3} x2={position * size.width / 3} y1={0} y2={size.height} />
                      <line y1={position * size.height / 3} y2={position * size.height / 3} x1={0} x2={size.width} />
                    </g>)}
                    {visibleBoxes.map(([target, bounds]) => <g key={target}>
                      <rect {...bounds} className={styles.outline} />
                      <text x={Math.max(8, bounds.x + 8)} y={Math.max(20, bounds.y + 24)}
                        fontSize={size.width / 70} className={styles.outlineLabel}>{optionNames.get(target)}</text>
                    </g>)}
                  </svg>
                </div>
              </div>
              <div className={`${styles.observation} hcm-observation`}>
                <span>{t`观察倍率 ${Math.round(view.zoom * 100)}%`}</span>
                <input type="range" aria-label={t`观察倍率滑块`} min={25} max={400} step={5} value={view.zoom * 100}
                  onChange={event => setView({ ...view, zoom: Number(event.target.value) / 100 })} />
                <Button size="small" onClick={() => setView(initialObservation)}>{t`适应窗口`}</Button>
              </div>
              <p className={styles.help}>{t`拖动／缩放当前操作范围 · 滚轮缩放观察界面 · Ctrl＋滚轮缩放对象 · 空格／中键移动观察界面 · Shift＋点击多选`}</p>
              <div className={`${styles.actions} hcm-preview-actions`}>
                <Button size="small" onClick={load} disabled={loading || creating}>{loading ? t`载入中…` : t`载入运镜前画面`}</Button>
                <Button size="small" disabled={!session} onClick={() => { stop(); show(config, 0); }}>{t`查看起点`}</Button>
                <Button size="small" disabled={!session || !!error} onClick={() => { stop(); show(config, cameraEndpoint(config, selected)); }}>{t`查看本段终点`}</Button>
                <Button size="small" disabled={!session || !!error} onClick={playing ? stop : play}>{playing ? t`暂停运镜` : t`播放整段`}</Button>
                <Button size="small" disabled={!session} onClick={() => {
                  stop(); clearPreview(); setTime(0);
                  if (session) {
                    const capture = session.runtime.objects();
                    sessionRef.current = { runtime: session.runtime, capture };
                    setSession(sessionRef.current);
                    setBoxes(Object.fromEntries(capture.objects.map(({ id, bounds }) => [id, bounds])));
                  }
                  setStatus(t`预览已还原，剧本参数未改动`);
                }}>{t`还原预览`}</Button>
              </div>
              <label className={styles.time}>
                <span>{t`预览时间（秒）`}</span>
                <input type="range" aria-label={t`运镜预览时间`} min={0} max={duration} step={10} disabled={!session}
                  value={Math.min(time, duration)} onChange={event => { stop(); show(config, Number(event.target.value)); }} />
              </label>
              <p className={styles.help}>{(time / 1000).toFixed(2)} / {(duration / 1000).toFixed(2)} {t`秒`} · {size.width} × {size.height}</p>
              <p className={`${styles.help} hcm-status`} role="status">{status}</p>
            </section>

            <section className={`${styles.settings} hcm-settings-column`} aria-label={t`运镜设置`}>
              <label className={styles.field}><span>{t`整体运镜方案`}</span><CameraPresetPicker value={preset} onChange={value => {
                try {
                  update(applyCameraPreset(config, value, figures, activeSession), 0);
                  setWhole(true); setPreset(value); setTool('move');
                } catch (failure) { setError(errorText(failure)); }
              }} /></label>
              <section className={styles.panel}>
              <label className={styles.field}><span>{t`变换方式`}</span><select value={config.scope} onChange={event => {
                const scope = event.target.value as CameraConfig['scope'];
                update({ ...config, scope });
              }}><option value="objects">{t`背景和立绘分别记录（默认）`}</option><option value="stage">{t`整个舞台（可选）`}</option></select></label>
              {config.action === 'restore' && <label><input type="checkbox" checked={config.restoreAll}
                onChange={event => update({ ...config, restoreAll: event.target.checked })} /> {t`恢复全部运镜对象（包括舞台）`}</label>}
              <p className={styles.help}>{config.action === 'restore'
                ? t`恢复运镜前的位置、缩放和旋转，人物动作、表情和滤镜继续保留。`
                : config.scope === 'objects' ? t`选择只切换正在编辑的对象，各对象已做的调整持续保留。整体联动会在这些不同构图上一起移动、缩放或旋转。`
                  : t`整体移动舞台里的对象；各对象自身的变换仍保留，可用恢复全部运镜还原。`}</p>
              </section>
              <section className={styles.panel}>
              <h3>{config.action === 'restore' ? t`恢复构图` : config.action === 'capture' ? t`记录构图` : t`第 ${selected + 1} 段 · ${editingLabel}`}</h3>
              {config.action !== 'capture' && <NumberField key={`duration:${selected}`} label={t`本段时长（秒）`}
                min={0} max={600} step={.1} sliderMax={10} value={point.duration / 1000} onChange={value => editPoint({ duration: Math.round(value * 1000) })} />}
              {move && <>
                {geometryField(t`等比缩放（%）`, 'zoom')}
                {geometryField(t`X轴位移（px）`, 'offsetX')}{geometryField(t`Y轴位移（px）`, 'offsetY')}
                {geometryField(t`旋转角度（°）`, 'rotation')}
                <label><input type="checkbox" checked={linked} onChange={event => setPanelField('linked', event.target.checked)} /> {t`联动 X／Y 缩放`}</label>
                <div className={styles.fields}>
                  {geometryField(t`X轴缩放（%）`, 'zoomX')}{geometryField(t`Y轴缩放（%）`, 'zoomY')}
                </div>
                {group && <details open={point.focus === 'figure'}>
                  <summary>{point.focus === 'figure' ? t`整体对准人物取景`
                    : t`整体取景中心 ${Math.round(point.x * 100)}% / ${Math.round(point.y * 100)}%`}</summary>
                  <label className={styles.field}><span>{t`取景中心`}</span><select value={point.focus} onChange={event => {
                    const focus = event.target.value as CameraPoint['focus'];
                    const target = focus === 'figure' ? point.target || figureOptions[0]?.[0] || '' : point.target;
                    editFocus({ focus, target }, false);
                  }}><option value="point">{t`画面坐标`}</option><option value="figure">{t`对准人物`}</option></select></label>
                  {point.focus === 'figure' ? <>
                    <label className={styles.field}><span>{t`取景人物`}</span><select value={point.target} onChange={event => editFocus({ target: event.target.value })}>
                      <option value="">{t`请选择人物`}</option>
                      {figureOptions.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                      {point.target && !optionNames.has(point.target) && <option value={point.target}>{t`当前指定 · ${point.target}`}</option>}
                    </select></label>
                    <NumberField label={t`人物取景高度（%）`} min={0} max={100} value={point.height * 100} onChange={value => editFocus({ height: value / 100 })} />
                  </> : <div className={styles.fields}>
                    <NumberField label={t`取景中心 X（%）`} min={-200} max={300} step={.1} sliderMin={0} sliderMax={100}
                      value={point.x * 100} onChange={value => editFocus({ x: value / 100 })} />
                    <NumberField label={t`取景中心 Y（%）`} min={-200} max={300} step={.1} sliderMin={0} sliderMax={100}
                      value={point.y * 100} onChange={value => editFocus({ y: value / 100 })} />
                  </div>}
                </details>}
              </>}
              {move && <CameraDepthOptions depth={point.depth} figures={figures} onChange={depth => editPoint({ depth })} />}
              <label className={styles.field}><span>{t`运动缓动`}</span><select value={config.ease}
                onChange={event => update({ ...config, ease: event.target.value as CameraConfig['ease'] })}>
                <option value="easeInOut">{t`平滑起停`}</option><option value="linear">{t`匀速`}</option>
                <option value="easeIn">{t`逐渐加速`}</option><option value="easeOut">{t`逐渐减速`}</option>
              </select></label>
              {move && <>
                <div className={styles.actions}>
                  <Button size="small" disabled={config.points.length <= 1} onClick={() => update({
                    ...config, points: config.points.filter((_item, index) => index !== selected),
                  }, Math.max(0, selected - 1))}>{t`删除本段`}</Button>
                  <Button size="small" disabled={selected === 0} onClick={() => movePoint(-1)}>{t`前移本段`}</Button>
                  <Button size="small" disabled={selected === config.points.length - 1} onClick={() => movePoint(1)}>{t`后移本段`}</Button>
                </div>
              </>}
              <p className={styles.help}>{group ? t`目前修改整体联动参数，各对象的独立大小和位置差异会保留。`
                : t`目前只修改所选对象，其他对象保持现有画面。切换选择不会还原画面。本段时长和缓动为所有对象共用。`}</p>
              </section>
              <div className={`${styles.execution} hcm-execution`}>
                <label><input type="checkbox" checked={flags.keep} onChange={event => changeFlag('keep', event.target.checked)} /> {t`跨语句动画`}</label>
                <label><input type="checkbox" checked={flags.next} onChange={event => changeFlag('next', event.target.checked)} /> {t`连续执行`}</label>
                <label><input type="checkbox" checked={flags.continue} disabled={flags.next}
                  onChange={event => changeFlag('continue', event.target.checked)} /> {t`结束后自动继续`}</label>
                {flags.next && !flags.keep && <p className={styles.help}>{t`需要镜头在下一句继续运动时，请开启跨语句动画。`}</p>}
              </div>
            </section>
          </div>
          {error && <p className={styles.error} role="alert">{error}</p>}
        </DialogContent>
        <DialogActions>
          <Button onClick={cancel}>{t`取消`}</Button>
          <Button appearance="primary" onClick={save} disabled={!!error || creating}>{t`应用到当前句子`}</Button>
        </DialogActions>
      </DialogBody>
    </DialogSurface>
  </Dialog>;
}

export default function SetCamera(props: ISentenceEditorProps) {
  const theme = useEditorStore.use.isDarkMode() ? 'dark' : 'light';
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(initialObservation);
  const [panel, setPanel] = useState(initialPanel);
  const [preset, setPreset] = useState<CameraPreset | ''>('');
  const [error, setError] = useState('');
  const [flags, setFlags] = useState(() => readCameraFlags(props.sentence));
  const [actors, setActors] = useState<CameraActor[]>([]);
  const priorCamera = useRef<CameraConfig>();
  const source = useMemo(() => {
    try { return { config: readCameraConfig(props.sentence.content) }; }
    catch (failure) { return { config: defaultCameraConfig, error: errorText(failure) }; }
  }, [props.sentence.content]);
  const { config } = source;
  const clearing = config.action === 'restore' && config.restoreAll;
  const configuredIds = useMemo(() => [...new Set([
    ...(config.targets.figures === 'all' ? [] : config.targets.figures),
    ...config.points.flatMap(point => Object.keys(point.objects ?? {})),
  ])].filter(id => id !== backgroundId), [config]);

  useEffect(() => {
    if (!open) setFlags(readCameraFlags(props.sentence));
  }, [props.sentence, open]);

  useEffect(() => {
    const controller = new AbortController();
    void fetch(props.targetPath, { cache: 'no-store', signal: controller.signal }).then(response => response.text()).then(sourceText => {
      const found = new Map<string, CameraActor>();
      for (const sentence of parseScene(sourceText).sentenceList) {
        if (sentence.startLine >= props.sentence.startLine) break;
        if (sentence.command !== commandType.changeFigure) continue;
        const givenId = getArgByKey(sentence, 'id');
        const position = figureSlots.find(slot => getArgByKey(sentence, slot) === true) ?? 'center';
        const id = typeof givenId !== 'boolean' && String(givenId ?? '').trim() ? String(givenId) : `fig-${position}`;
        if (!sentence.content || sentence.content === 'none' || getArgByKey(sentence, 'clear') === true) found.delete(id);
        else found.set(id, { id, name: figureReferenceName(sentence.content), ready: true });
      }
      for (const id of configuredIds) if (!found.has(id)) found.set(id, { id, name: t`指定对象`, ready: true });
      if (!controller.signal.aborted) setActors([...found.values()]);
    }).catch(() => {});
    return () => controller.abort();
  }, [props.targetPath, props.sentence.startLine, open, configuredIds]);

  function changePreset(value: CameraPreset) {
    try {
      if (value === 'restore' && !clearing) priorCamera.current = config;
      const runtime = cameraRuntime();
      const session = runtime?.status().ready ? { runtime, capture: runtime.objects() } : undefined;
      props.onSubmit(cameraSentence(applyCameraPreset(config, value, actors, session), props.sentence, flags));
      setPanel(previous => ({ ...previous, selected: 0 }));
      setPreset(value);
      setError('');
    } catch (failure) { setError(errorText(failure)); }
  }

  function writeConfig(next: CameraConfig) {
    try {
      props.onSubmit(cameraSentence(next, props.sentence, flags));
      setPreset('');
      setError('');
    } catch (failure) { setError(errorText(failure)); }
  }

  function toggleClear(enabled: boolean) {
    if (enabled) {
      priorCamera.current = config;
      const next = applyCameraPreset(defaultCameraConfig, 'restore', actors);
      next.ease = config.ease;
      next.points[0].duration = 0;
      writeConfig(next);
    } else {
      writeConfig(priorCamera.current ?? defaultCameraConfig);
      priorCamera.current = undefined;
    }
  }

  function changeFlag(key: keyof CameraFlags, value: boolean) {
    const next = { ...flags, [key]: value };
    if (value && key === 'next') next.continue = false;
    if (value && key === 'continue') next.next = false;
    setFlags(next);
    try {
      props.onSubmit(cameraSentence(config, props.sentence, next));
      setError('');
    } catch (failure) { setError(errorText(failure)); }
  }

  const summary = config.action === 'restore' ? t`恢复构图` : config.action === 'capture' ? t`记录构图`
    : t`${config.points.length} 段 · ${cameraEndpoint(config) / 1000} 秒`;
  return <div className={`${sentenceStyles.sentenceEditorContent} hcm-card`} data-hcm-theme={theme}>
    <div className={`${sentenceStyles.editItem} hcm-inline`}>
      <CommonOptions title={t`整体运镜方案`}>
        <CameraPresetPicker value={clearing ? 'restore' : preset} onChange={changePreset} />
      </CommonOptions>
      <CommonOptions title={t`运镜设置`}>
        <Button onClick={() => setOpen(true)}>{t`编辑运镜`}</Button>
      </CommonOptions>
      <CommonOptions title={t`清理运镜状态`}>
        <TerreToggle title="" isChecked={clearing} onText={t`恢复全部运镜，0 毫秒立即恢复`}
          offText={t`将本句切换为恢复全部运镜，可设置过渡用时`} onChange={toggleClear} />
      </CommonOptions>
      {clearing ? <CommonOptions title={t`清理用时（毫秒）`}>
        <NumberField hideSlider label={t`清理用时（毫秒）`} value={config.points[0].duration} min={0} max={600000}
          onChange={duration => writeConfig({ ...config, points: [{ ...config.points[0], duration: Math.round(duration) }, ...config.points.slice(1)] })} />
      </CommonOptions> : <span className={`${styles.summary} hcm-summary`}>{summary} · {config.scope === 'objects' ? t`背景／立绘独立构图` : t`舞台整体`}</span>}
      <CommonOptions title={t`跨语句动画`}>
        <TerreToggle title="" isChecked={flags.keep} onText={t`动画跨越后续语句继续播放`}
          offText={t`切换语句时结束本段动画`} onChange={value => changeFlag('keep', value)} />
      </CommonOptions>
      <CommonOptions title={t`连续执行`}>
        <TerreToggle title="" isChecked={flags.next} onText={t`立即执行下一句`}
          offText={t`留在本句执行运镜`} onChange={value => changeFlag('next', value)} />
      </CommonOptions>
      <CommonOptions title={t`结束后自动继续`}>
        <TerreToggle title="" isChecked={flags.continue} onText={t`运镜完成后自动进入下一句`}
          offText={t`运镜后等待点击`} onChange={value => changeFlag('continue', value)} />
      </CommonOptions>
      {props.extraOptions}
    </div>
    {(error || source.error) && <p className={styles.error} role="alert">{t`运镜配置无效：${error || source.error}`}</p>}
    {open && <CameraDialog props={props} initial={config} actors={actors} theme={theme} view={view} setView={setView}
      panel={panel} setPanel={setPanel} preset={preset} setPreset={setPreset} onClose={() => setOpen(false)} />}
  </div>;
}
