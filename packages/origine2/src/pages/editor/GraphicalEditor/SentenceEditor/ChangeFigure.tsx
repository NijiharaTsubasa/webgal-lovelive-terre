import CommonOptions from "../components/CommonOption";
import { CinematicFilterControl } from "../components/CinematicFilterControl";
import { readColorDraft } from '../utils/sceneMotionEditor';
import { FigureMotionControls } from '../components/FigureWalkControl';
import { FigurePoseControl } from '../components/FigurePoseControl';
import { ISentenceEditorProps } from "./index";
import styles from "./sentenceEditor.module.scss";
import ChooseFile from "../../ChooseFile/ChooseFile";
import { useValue } from "../../../../hooks/useValue";
import { getArgByKey } from "../utils/getArgByKey";
import { Dismiss16Regular } from "@fluentui/react-icons";
import TerreToggle from "../../../../components/terreToggle/TerreToggle";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import { TerrePanel } from "@/pages/editor/GraphicalEditor/components/TerrePanel";
import { Button, Combobox, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle, Input, Option } from "@fluentui/react-components";
import useEditorStore from "@/store/useEditorStore";
import { t } from "@lingui/macro";
import WheelDropdown from "@/pages/editor/GraphicalEditor/components/WheelDropdown";
import { combineFigureString, combineSubmitString } from "@/utils/combineSubmitString";
import { extNameMap } from "../../ChooseFile/chooseFileConfig";
import SearchableCascader from "@/pages/editor/GraphicalEditor/components/SearchableCascader";
import { useEaseTypeOptions } from "@/hooks/useEaseTypeOptions";
import { EditorPreviewClient, normalizeSceneName } from "@/utils/editorPreviewClient";
import { OptionCategory } from "../components/OptionCategory";
import { AssetPreview } from "../components/AssetPreview";
import { useGlobalEffectEditor } from "@/hooks/useGlobalEffectEditor";
import { IgnoreDefaultOption } from "../components/IgnoreDefaultOption";
import { gltfFigureOptions, isGltfConfigPath, NativeExpressionOptions } from "@/utils/gltf/gltfFigure";
import GltfExpressionPicker from '@/components/gltf/GltfExpressionPicker';
import useGltfCatalog, { GltfCatalogEnabledContext } from '@/hooks/gltf/useGltfCatalog';
import GltfFigurePicker from '@/components/gltf/GltfFigurePicker';
import { splitFigureConfigs, figurePartConfig } from '@/utils/gltf/figureComposition';
import { isFigureUpdateOnly, useBeifengEngine, useExtendedStageFeatures } from '@/utils/projectEngine';
import { writeExit } from '../utils/quickFigure';
import { QuickFigureContext } from '../utils/quickFigureContext';
import { parseTransformObject } from '../utils/cinematicFilters';

type FigurePosition = "" | "left" | "left14" | "left13" | "right13" | "right14" | "right";
type AnimationFlag = "" | "on";
type LoopMode = "true" | "false" | "disappear";
type PanelType = "effect" | "moreOptions";
const positionKeys = ["left", "left14", "left13", "right13", "right14", "right"] as const;

function readQuickTransform(json: string) {
  try {
    const transform = parseTransformObject(json);
    const position = transform.position;
    return {
      transform,
      position: position && typeof position === 'object' && !Array.isArray(position)
        ? { ...position } as Record<string, unknown>
        : {},
    };
  } catch {
    return null;
  }
}

interface SharedNamedOption {
  type: 'motion' | 'expression';
  url: string;
  path: string[];
}

declare global {
  interface Window {
    __webgalLoveLiveSharedNamedOptions?: () => Promise<SharedNamedOption[]>;
  }
}

interface FigureSliderOptionProps {
  title: string;
  placeholder: string;
  field: ReturnType<typeof useValue<string | number>>;
  onCommit: () => void;
  defaultValue: number;
  min?: number;
  max: number;
  step: number;
  logarithmic?: boolean;
}

function FigureSliderOption({
  title, placeholder, field, onCommit, defaultValue, min = 0, max, step, logarithmic = false,
}: FigureSliderOptionProps) {
  const sliderChanged = useRef(false);
  const inputValue = field.value === "" ? defaultValue : Number(field.value);
  const numericValue = Number.isFinite(inputValue) ? inputValue : defaultValue;
  const sliderMax = logarithmic ? max : Math.max(max, numericValue);
  const sliderValue = Math.min(sliderMax, Math.max(min, numericValue));
  const logMax = Math.log1p(max);

  const commitSlider = () => {
    sliderChanged.current = false;
    onCommit();
  };
  const finishInterruptedSlider = () => { if (sliderChanged.current) commitSlider(); };

  return <CommonOptions title={title}>
    <div style={{ width: "100%" }}>
      <Input
        aria-label={title}
        placeholder={placeholder}
        value={String(field.value)}
        onChange={(_, data) => field.set(data.value)}
        onBlur={onCommit}
        style={{ width: "100%" }}
      />
      <input
        type="range"
        aria-label={title}
        aria-valuetext={logarithmic ? `${numericValue} ms` : undefined}
        min={min}
        max={logarithmic ? 1 : sliderMax}
        step={logarithmic ? 0.001 : step}
        value={logarithmic ? Math.log1p(sliderValue) / logMax : sliderValue}
        style={{ width: "100%" }}
        onChange={(event) => {
          const value = event.currentTarget.value;
          sliderChanged.current = true;
          field.set(logarithmic ? String(Math.round(Math.expm1(Number(value) * logMax) / step) * step) : value);
        }}
        onPointerUp={commitSlider}
        onPointerCancel={finishInterruptedSlider}
        onKeyUp={commitSlider}
        onBlur={finishInterruptedSlider}
      />
    </div>
  </CommonOptions>;
}

function beifengFigureOptions(optionList: string[], value: string, kind: 'motion' | 'expression') {
  const prefix = kind === 'expression' ? '其他角色表情/' : '其他角色动作/';
  const partial = '（部分适配）';
  const groups = new Map<string, string[]>(), originalValues = new Map<string, string>(), displayValues = new Map<string, string>();
  const family = (key: string) => {
    const parts = key.split('/');
    return parts.slice(0, 3).map(part => part.endsWith(partial) ? part.slice(0, -partial.length) : part).join('/');
  };
  const rank = (key: string) => {
    const costume = (key.split('/')[3] || '').replace(partial, '');
    return (key.endsWith(partial) ? 100 : 0) +
      (!costume || costume === 'casual_spring_01' ? 0 : costume.startsWith('casual_spring_01') ? 1 : costume.startsWith('school_') ? 2 : 3);
  };
  for (const key of optionList) {
    if (!key.startsWith('借用/')) { originalValues.set(key, key); displayValues.set(key, key); continue; }
    const group = family(key);
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group)!.push(key);
  }
  for (const [group, variants] of groups) {
    // Opening an old scene must not silently replace its previously saved take.
    const chosen = variants.includes(value) ? value : variants.reduce((best, key) => rank(key) < rank(best) ? key : best);
    const label = prefix + group.slice('借用/'.length) + (chosen.endsWith(partial) ? partial : '');
    originalValues.set(label, chosen);
    for (const variant of variants) displayValues.set(variant, label);
  }
  const displayValue = displayValues.get(value) ?? (typeof value === 'string' && value.startsWith('借用/') ?
    prefix + family(value).slice('借用/'.length) + (value.endsWith(partial) ? partial : '') : value);
  return {optionList: Array.from(originalValues.keys()), value: displayValue, originalValues};
}
// eslint-disable-next-line complexity
export default function ChangeFigure(props: ISentenceEditorProps) {
  const gameDir = useEditorStore.use.subPage();
  const extended = useExtendedStageFeatures();
  const quick = useContext(QuickFigureContext);
  const entering = quick?.mode === 'enter';
  const acting = quick?.mode === 'action';
  const exiting = quick?.mode === 'exit';
  const shortcut = entering || acting || exiting;
  const editableId = quick?.mode === 'full';
  const panelType = useValue<PanelType>("effect");
  const updateExpand = useEditorStore.use.updateExpand();
  const isGoNext = useValue(!!getArgByKey(props.sentence, "next"));
  const figureFile = useValue(props.sentence.content);
  const isHaveSpineArg = figureFile.value.includes('?type=spine');
  const figurePosition = useValue<FigurePosition>(positionKeys.reduce<FigurePosition>((current, position) =>
    getArgByKey(props.sentence, position) ? position : current, ''));
  // Only the non-Beifeng shortcut needs to recover the original path folded by webgal-parser.
  const beifeng = useBeifengEngine();
  const explicitNone = !beifeng && exiting && !props.sentence.content && /^[^:]*:\s*none(?=\s*(?:-|;|$))/.test(props.rawSentence ?? '');
  const clearArg = getArgByKey(props.sentence, 'clear');
  const clear = useValue(beifeng
    ? typeof clearArg === 'number' ? clearArg !== 0 : String(clearArg).trim().toLowerCase() === 'true'
    : clearArg === true);
  const updateOnly = beifeng && !clear.value && !props.sentence.content && isFigureUpdateOnly(props.sentence.args);
  const isNoFile = !updateOnly && (props.sentence.content === "" || props.sentence.content === "none");
  const id = useValue(getArgByKey(props.sentence, "id").toString() ?? "");
  const idDraft = useValue<string | null>(null);
  const customPosition = useValue(false);
  const xDraft = useValue<string | null>(null);
  const filePickerOpen = useValue<boolean | null>(null);
  const [fileReplacement, setFileReplacement] = useState<{ file: string; apply: () => void } | null>(null);
  const json = useValue<string>(getArgByKey(props.sentence, 'transform') as string);
  const duration = useValue<number | string>(getArgByKey(props.sentence, "duration") as number);
  const keepMovement = useValue(getArgByKey(props.sentence, 'keep') === true);
  const enterDuration = useValue<number | string>(getArgByKey(props.sentence, 'enterDuration') as number);
  const exitDuration = useValue<number | string>(getArgByKey(props.sentence, 'exitDuration') as number);
  const enterAnimation = useValue(getArgByKey(props.sentence, "enter").toString() ?? "");
  const exitAnimation = useValue(getArgByKey(props.sentence, "exit").toString() ?? "");
  const mouthOpen = useValue(getArgByKey(props.sentence, "mouthOpen").toString() ?? "");
  const mouthHalfOpen = useValue(getArgByKey(props.sentence, "mouthHalfOpen").toString() ?? "");
  const mouthClose = useValue(getArgByKey(props.sentence, "mouthClose").toString() ?? "");
  const eyesOpen = useValue(getArgByKey(props.sentence, "eyesOpen").toString() ?? "");
  const eyesClose = useValue(getArgByKey(props.sentence, "eyesClose").toString() ?? "");
  const animationFlag = useValue(getArgByKey(props.sentence, "animationFlag").toString() ?? "");
  const bounds = useValue(getArgByKey(props.sentence, "bounds").toString() ?? "");
  const zIndex = useValue(String(getArgByKey(props.sentence, 'zIndex') ?? ''));
  const blink = useValue<string>(getArgByKey(props.sentence, "blink").toString() ?? "");
  const focus = useValue<string>(getArgByKey(props.sentence, "focus").toString() ?? "");
  const blendMode = useValue<string>(getArgByKey(props.sentence, "blendMode").toString() ?? "");
  const ignoreDefault = useValue(getArgByKey(props.sentence, "ignoreDefault") === true);
  const loopMode = useValue<LoopMode>(
    ((getArgByKey(props.sentence, "loop") as string) || "") as LoopMode
  );
  const [isAccordionOpen, setIsAccordionOpen] = useState(false);
  const [l2dMotionsList, setL2dMotionsList] = useState<string[]>([]);
  const [l2dExpressionsList, setL2dExpressionsList] = useState<string[]>([]);
  const [spineSkinsList, setSpineSkinsList] = useState<string[]>([]);
  const [isSpineJsonFormat, setIsSpineJsonFormat] = useState(false);
  const [isJsonlFormat, setIsJsonlFormat] = useState(false);
  const gltfEnabled = useContext(GltfCatalogEnabledContext);
  const { catalog: gltfCatalog, refresh: refreshGltfCatalog } = useGltfCatalog(gltfEnabled ? gameDir : undefined);
  const [gltfFile, setGltfFile] = useState('');
  const isGltfFormat = !!gltfFile && gltfFile === figureFile.value;
  const [isConfigLive2D, setIsConfigLive2D] = useState(false);
  const [nativeColorFile, setNativeColorFile] = useState('');
  const [supportsLive2DExpressions, setSupportsLive2DExpressions] = useState(false);
  const [nativeExpressions, setNativeExpressions] = useState<NativeExpressionOptions>({ eyes: [], mouths: [], defaults: {} });
  const [expressionOptionsReady, setExpressionOptionsReady] = useState(false);
  const motionFigureFile = figureFile.value === t`选择立绘文件` ? '' : figureFile.value;
  const clearing = isNoFile || clear.value;
  const activeFigure = quick?.figures.get(id.value);
  const changingFile = filePickerOpen.value ?? (!!activeFigure && figureFile.value !== activeFigure.file);
  const quickTransform = entering || acting ? readQuickTransform(json.value) : null;
  const savedX = typeof quickTransform?.position.x === 'number' ? String(quickTransform.position.x) : '';
  const supportsColor = !clearing && !!motionFigureFile && (nativeColorFile === motionFigureFile ||
    motionFigureFile.endsWith('.jsonl') || motionFigureFile.endsWith('.wmdl'));
  const supportsPose = !clearing && !isHaveSpineArg && (isGltfFormat ||
    (!!motionFigureFile && (nativeColorFile === motionFigureFile || /\.(jsonl|wmdl)$/i.test(motionFigureFile))));
  const motionDescriptions = useMemo(() => new Map(gltfCatalog.resources
    .filter(entry => entry.type === 'motion' && typeof entry.description === 'string' && entry.description.trim())
    .map(entry => [entry.name, entry.description!])), [gltfCatalog.resources]);

  const currentMotion = useValue(getArgByKey(props.sentence, "motion").toString() ?? "");
  const currentExpression = useValue(
    getArgByKey(props.sentence, "expression").toString() ?? ""
  );
  const currentSkin = useValue(getArgByKey(props.sentence, "skin").toString() ?? "");
  const loadSharedNamed = isGltfFormat ? window.__webgalLoveLiveSharedNamedOptions : undefined;
  const [sharedNamed, setSharedNamed] = useState<SharedNamedOption[]>([]);
  const [sharedNamedError, setSharedNamedError] = useState(false);
  const sharedPaths = useMemo(() => ({
    motion: new Map(sharedNamed.filter(item => item.type === 'motion').map(item => [item.url, item.path])),
    expression: new Map(sharedNamed.filter(item => item.type === 'expression').map(item => [item.url, item.path])),
  }), [sharedNamed]);
  async function refreshSharedNamed() {
    if (!loadSharedNamed) return;
    try {
      setSharedNamed(await loadSharedNamed());
      setSharedNamedError(false);
    } catch {
      setSharedNamedError(true);
    }
  }
  useEffect(() => {
    if (loadSharedNamed && [currentMotion.value, currentExpression.value].some(value => value.includes('/webvideo-shared/')))
      void refreshSharedNamed();
  }, [loadSharedNamed, gameDir]);
  function refreshFigureOptions() {
    void refreshGltfCatalog();
    void refreshSharedNamed();
  }

  const figurePositions = new Map<FigurePosition, string>([
    ["left", t`左侧`],
    ["left14", t`左侧 1/4`],
    ["left13", t`左侧 1/3`],
    ["", t`中间`],
    ["right13", t`右侧 1/3`],
    ["right14", t`右侧 1/4`],
    ["right", t`右侧`]
  ]);

  const animationFlags = new Map<AnimationFlag, string>([
    ["", "OFF"],
    ["on", "ON"],
  ]);

  const loopModes = new Map<LoopMode, string>([
    ["true",     t`循环播放`],
    ["false",    t`播放一次并停在最后一帧`],
    ["disappear",t`播放一次后消失`],
  ]);

  const ease = useValue(getArgByKey(props.sentence, 'ease').toString() ?? '');
  const easeTypeOptions = useEaseTypeOptions();

  // Blink
  const blinkParam = useMemo(() => {
    if (blink.value === "") {
      return {};
    }
    try {
      return JSON.parse(blink.value);
    } catch (e) {
      console.error('Error parsing blink value:', e);
      return {};
    }
  }, [blink.value]);
  const blinkInterval = useValue(blinkParam?.blinkInterval ?? "");
  const blinkIntervalRandom = useValue(blinkParam?.blinkIntervalRandom ?? "");
  const openingDuration = useValue(blinkParam?.openingDuration ?? "");
  const closingDuration = useValue(blinkParam?.closingDuration ?? "");
  const closedDuration = useValue(blinkParam?.closedDuration ?? "");
  const updateBlinkParam = (): string => {
    const params: { [key: string]: any } = {
      blinkInterval: blinkInterval.value,
      blinkIntervalRandom: blinkIntervalRandom.value,
      openingDuration: openingDuration.value,
      closingDuration: closingDuration.value,
      closedDuration: closedDuration.value,
    };
    // 仅保留有效参数
    const result: { [key: string]: number } = {};
    for (const key in params) {
      if (!params.hasOwnProperty(key)) continue;
      const value = params[key];
      if (value !== '' && !isNaN(Number(value))) {
        result[key] = Number(value);
      }
    }
    // 若没有参数, 返回空字符串
    return Object.keys(result).length > 0 ? JSON.stringify(result) : "";
  };

  // Focus
  const focusParam = useMemo(() => {
    if (focus.value === "") {
      return {};
    }
    try {
      return JSON.parse(focus.value);
    } catch (e) {
      console.error('Error parsing focus value:', e);
      return {};
    }
  }, [focus.value]);
  const focusX = useValue(focusParam?.x ?? "");
  const focusY = useValue(focusParam?.y ?? "");
  const focusInstant = useValue(String(focusParam?.instant ?? ""));
  const updateFocusParam = (): string => {
    const params: { [key: string]: any } = {
      x: focusX.value,
      y: focusY.value,
      instant: focusInstant.value,
    };
    // 仅保留有效参数
    const result: { [key: string]: any } = {};
    for (const key in params) {
      if (!params.hasOwnProperty(key)) continue;
      const value = params[key];
      if (key === 'instant' && (value === 'true' || value === 'false')) {
        // 特殊处理 instant
        result[key] = value === 'true';
      } else if (value !== '' && !isNaN(Number(value))) {
        result[key] = Number(value);
      }
    }
    // 若没有参数, 返回空字符串
    return Object.keys(result).length > 0 ? JSON.stringify(result) : "";
  };
  const focusInstantOptions = useMemo(() => new Map<string, string>([
    ["", t`默认`],
    ["true", t`开启`],
    ["false", t`关闭`],
  ]), []);

  const isJsonlPath = (p: string) => p?.toLowerCase()?.endsWith(".jsonl");

  const isVideoLike = (p: string) => {
    const s = (p || "").toLowerCase();
    return s.endsWith(".webm") || s.endsWith(".mp4") || s.endsWith(".mov") || s.endsWith(".gif");
  };
  const windFilePath = motionFigureFile.split(/[?#]/)[0];
  const supportsQuickWind = !isHaveSpineArg && !isSpineJsonFormat &&
    (!isVideoLike(windFilePath) || /\.gif$/i.test(windFilePath));

  function parseJsonlSummary(text: string): { motions: string[]; expressions: string[] } {
    const lines = text.split("\n").map((s) => s.trim()).filter(Boolean);
    for (let i = lines.length - 1; i >= 0; i--) {
      try {
        const obj = JSON.parse(lines[i]);
        if (obj && (obj.motions || obj.expressions)) {
          let motions: string[] = [];
          if (Array.isArray(obj.motions)) motions = obj.motions.map(String);
          else if (obj.motions && typeof obj.motions === "object") motions = Object.keys(obj.motions);

          let expressions: string[] = [];
          if (Array.isArray(obj.expressions)) expressions = obj.expressions.map(String);
          else if (obj.expressions && typeof obj.expressions === "object") expressions = Object.keys(obj.expressions);

          // 去重 + 排序
          motions = Array.from(new Set(motions)).sort((a, b) => a.localeCompare(b));
          expressions = Array.from(new Set(expressions)).sort((a, b) => a.localeCompare(b));

          return { motions, expressions };
        }
      } catch {
        // ignore this line
      }
    }
    return { motions: [], expressions: [] };
  }

  const toggleAccordion = () => {
    setIsAccordionOpen(!isAccordionOpen);
  };
  const optionButtonStyles = {
    root: {
      margin: '6px 0 0 0',
      display: 'flex'
    },
  };

  // 载入 motions / expressions（支持 .jsonl / .json / spine / .wmdl）
  const [metadataRetry, setMetadataRetry] = useState(0);
  const [metadataStatus, setMetadataStatus] = useState('读取中…');
  const loadedFigure = useRef<string | null>(null);
  const adapterRegistryKey = JSON.stringify(gltfCatalog.resources
    .filter(entry => entry.type === 'garupa-expression-adapter')
    .sort((a, b) => a.config.localeCompare(b.config) || a.name.localeCompare(b.name)));
  const selectedAdapterRegistryKey = isGltfConfigPath(figureFile.value) ? adapterRegistryKey : '';
  const selectedGltfEnabled = isGltfConfigPath(figureFile.value) && gltfCatalog.enabled;
  useEffect(() => {
    const controller = new AbortController();
    const requestOptions = { signal: controller.signal };
    const cleanup = () => controller.abort();
    const pathRaw = figureFile.value || "";
    const pathLower = pathRaw.toLowerCase();
    const figureKey = JSON.stringify([gameDir, pathRaw]);
    const figureChanged = loadedFigure.current !== figureKey;
    loadedFigure.current = figureKey;
    // reset
    if (figureChanged) {
      setIsJsonlFormat(false);
      setIsSpineJsonFormat(false);
      setL2dMotionsList([]);
      setL2dExpressionsList([]);
      setSpineSkinsList([]);
      setGltfFile('');
      setIsConfigLive2D(false);
      setNativeColorFile('');
      setSupportsLive2DExpressions(false);
      setNativeExpressions({ eyes: [], mouths: [], defaults: {} });
      setExpressionOptionsReady(false);
    }

    if (!pathRaw || pathRaw === "none") return cleanup;

    if (isGltfConfigPath(pathRaw)) {
      // A valid selected config can be classified while its background index is
      // still being built, including a file copied after the picker opened.
      if (gltfCatalog.enabled) {
        const configPaths = splitFigureConfigs(pathRaw);
        Promise.all(configPaths.map(path => axios.get(`/games/${encodeURIComponent(gameDir)}/game/3d/figure/${path}`, requestOptions).catch(error => {
          if (error.response?.status === 404) return axios.get(`/games/${encodeURIComponent(gameDir)}/game/figure/${path}`, requestOptions);
          throw error;
        }))).then(async responses => {
          const response = {data:responses.length === 1 ? responses[0].data : {components:responses.flatMap((response,index)=>
            figurePartConfig(response.data).filter(part=>part.role===(index===0?'head':'body')))}};
          if (controller.signal.aborted) return;
          const modelOptions = gltfFigureOptions(response.data, []);
          if (!modelOptions) {
            if (extended) setMetadataStatus('ready');
            setIsConfigLive2D(!!response.data?.motions || !!response.data?.FileReferences);
            if (response.data?.FileReferences?.Moc || typeof response.data?.model === 'string') setNativeColorFile(pathRaw);
            setL2dMotionsList(Object.keys(response.data?.motions ?? response.data?.FileReferences?.Motions ?? {}));
            setL2dExpressionsList((response.data?.expressions ?? response.data?.FileReferences?.Expressions ?? []).map(
              (entry: { name?: string; Name: string }) => entry.name ?? entry.Name));
            return;
          }
          setGltfFile(pathRaw);
          setSupportsLive2DExpressions(false);
          setNativeExpressions(modelOptions.nativeExpressions);
          const adapters: { config: string }[] = JSON.parse(selectedAdapterRegistryKey);
          const adapterPaths = [...new Set(adapters.map(entry => entry.config))];
          const catalogUrl = new URL(`/games/${encodeURIComponent(gameDir)}/game/`, window.location.origin);
          const adapterConfigs = await Promise.all(adapterPaths.map(path => axios.get(new URL(path, catalogUrl).href, requestOptions)
            .then(response => response.data).catch(error => {
              if (!controller.signal.aborted) console.warn('glTF expression adapter could not be read:', error);
              return null;
            })));
          if (controller.signal.aborted) return;
          const options = gltfFigureOptions(response.data, [], adapterConfigs);
          if (!options) return;
          setSupportsLive2DExpressions(options.supportsLive2DExpressions);
          setNativeExpressions(options.nativeExpressions);
          setExpressionOptionsReady(true);
        }).catch(error => { if (!controller.signal.aborted) console.warn('glTF figure could not be read:', error); });
      } else {
        setGltfFile('');
        setSupportsLive2DExpressions(false);
        setL2dMotionsList([]);
        setL2dExpressionsList([]);
      }
      return cleanup;
    }

    if (!isJsonlPath(pathRaw) && !pathLower.endsWith('.json') && !pathLower.includes('.json?') &&
        !pathLower.endsWith('.wmdl')) return cleanup;
    const options = requestOptions;
    if (extended) setMetadataStatus('读取中…');
    const timeout = extended ? window.setTimeout(() => {
      controller.abort();
      setMetadataStatus('模型选项读取超时');
    }, 15000) : undefined;
    const cancelRead = () => {
      window.clearTimeout(timeout);
      cleanup();
    };
    const ready = () => {
      window.clearTimeout(timeout);
      if (extended && !controller.signal.aborted) setMetadataStatus('ready');
    };
    const fail = (error: unknown) => {
      window.clearTimeout(timeout);
      if (controller.signal.aborted) return;
      if (extended) setMetadataStatus('模型选项读取失败：' + (error instanceof Error ? error.message : String(error)));
      else console.warn('Figure could not be read:', error);
    };

    // JSONL
    if (isJsonlPath(pathRaw)) {
      setIsJsonlFormat(true);
      const url = `/games/${gameDir}/game/figure/${pathRaw}`;
      axios
        .get(url, { responseType: "text", ...options })
        .then((resp) => {
          if (controller.signal.aborted) return;
          const { motions, expressions } = parseJsonlSummary(resp.data || "");
          setL2dMotionsList(motions);
          setL2dExpressionsList(expressions);
        })
        .then(ready)
        .catch(error => {
          if (controller.signal.aborted) return;
          fail(error);
          setL2dMotionsList([]);
          setL2dExpressionsList([]);
        });
      return cancelRead;
    }

    // JSON（Live2D v2/v3 或 Spine JSON）
    if (pathLower.endsWith(".json") || pathLower.includes(".json?")) {
      const url = `/games/${gameDir}/game/figure/${pathRaw}`;
      axios.get(url, options).then((resp) => {
        if (controller.signal.aborted) return;
        const data = extended && typeof resp.data === 'string' ? JSON.parse(resp.data) : resp.data;

        // 检测是否为 Spine JSON 格式
        if (data?.animations) {
          // 处理 Spine JSON 格式的 animations
          setIsSpineJsonFormat(true);
          const animations = Object.keys(data.animations || {});
          setL2dMotionsList(animations.sort((a, b) => a.localeCompare(b)));
          // 处理 Spine JSON 格式的 skins
          if (Array.isArray(data.skins)) {
            const skins: string[] = data.skins.map((s: { name: string }) => s.name);
            setSpineSkinsList(skins.sort((a, b) => a.localeCompare(b)));
          } else {
            setSpineSkinsList([]);
          }
          setL2dExpressionsList([]); // Spine 没有表情
          return;
        }

        if (!isHaveSpineArg && (data?.FileReferences?.Moc || typeof data?.model === 'string')) setNativeColorFile(pathRaw);

        // Live2D v2
        if (data?.motions) {
          const motions = Object.keys(data.motions);
          setL2dMotionsList(motions.sort((a, b) => a.localeCompare(b)));
        }
        if (data?.expressions) {
          const exps: string[] = (data.expressions as Array<{ name: string }>)?.map((e) => e.name);
          setL2dExpressionsList((exps || []).sort((a, b) => a.localeCompare(b)));
        }

        // Live2D v3
        if (data?.["FileReferences"]?.["Motions"]) {
          const motions = Object.keys(data["FileReferences"]["Motions"]);
          setL2dMotionsList(motions.sort((a, b) => a.localeCompare(b)));
        }
        if (data?.["FileReferences"]?.["Expressions"]) {
          const exps: string[] = (data["FileReferences"]["Expressions"] as Array<{ Name: string }>)?.map(
            (e) => e.Name
          );
          setL2dExpressionsList((exps || []).sort((a, b) => a.localeCompare(b)));
        }
      }).then(ready, fail);
    }

    // WMDL (L2DW 新版模型配置文件)
    if (pathLower.endsWith(".wmdl")) {
      const url = `/games/${gameDir}/game/figure/${pathRaw}`;
      axios.get(url, options).then((resp) => {
        if (controller.signal.aborted) return;
        const wmdlData = extended && typeof resp.data === 'string' ? JSON.parse(resp.data) : resp.data;

        if (wmdlData?.modelRelativePath) {
          const mainModelPath = String(wmdlData.modelRelativePath);
          const dir = url.substring(0, url.lastIndexOf("/"));
          const mainModelUrl = `${dir}/${mainModelPath}`;

          // 进一步获取主模型文件，解析 motions 和 expressions
          return axios.get(mainModelUrl, options).then((modelResp) => {
            if (controller.signal.aborted) return;
            const modelData = extended && typeof modelResp.data === 'string' ? JSON.parse(modelResp.data) : modelResp.data;
            if (modelData?.motions) {
              const motions = Object.keys(modelData.motions);
              setL2dMotionsList(motions.sort((a, b) => a.localeCompare(b)));
            }
            if (modelData?.expressions) {
              const exps: string[] = (modelData.expressions as Array<{ name: string }>)?.map((e) => e.name);
              setL2dExpressionsList((exps || []).sort((a, b) => a.localeCompare(b)));
            }
          });
        }

      }).then(ready, fail);
    }
    return cancelRead;
  }, [figureFile.value, gameDir, selectedGltfEnabled, selectedAdapterRegistryKey, extended, metadataRetry]);

  useEffect(() => {
    if (!isGltfFormat) return;
    const names = (types: string[]) => [...new Set(gltfCatalog.resources
      .filter(entry => types.includes(entry.type)).map(entry => entry.name))].sort((a, b) => a.localeCompare(b));
    setL2dMotionsList(names(['motion', 'garupa-motion']));
    setL2dExpressionsList(supportsLive2DExpressions ? names(['garupa-expression']) : []);
  }, [isGltfFormat, supportsLive2DExpressions, gltfCatalog.resources]);

  useEffect(() => {
    if (animationFlag.value === "on") {
      setIsAccordionOpen(true);
    } else {
      setIsAccordionOpen(false);
    }
  }, [animationFlag.value]);

  // 是否为 Live2D 变体（json/jsonl/wmdl）
  const isLive2DVariant = useMemo(() => {
    const url = figureFile.value.toLowerCase();
    return isConfigLive2D || (!isGltfConfigPath(url) && (url.endsWith('.json') || url.endsWith('.jsonl') || url.endsWith('.wmdl')));
  }, [figureFile.value, isConfigLive2D]);

  const submit = () => {
    if (exiting) {
      props.onSubmit(writeExit(props.sentence, id.value, isGoNext.value, explicitNone));
      return;
    }
    const authoredDuration = acting && !json.value
      ? (getArgByKey(props.sentence, 'transform') ? '' : getArgByKey(props.sentence, 'duration'))
      : duration.value;
    const file = figureFile.value;
    // A blank path updates the active figure. Only an explicit "none" removes it.
    const colors = beifeng && file === 'none' ? readColorDraft(props.sentence) : undefined;
    const keep = ({ key }: { key: string }) => {
      if (!colors) return true;
      if (key === 'hairColor' || key === 'irisColor') return colors[key].mode === 'unsupported';
      if (key === 'colorDuration') return Boolean(colors.skinColor || colors.clothColor ||
        colors.hairColor.mode === 'unsupported' || colors.irisColor.mode === 'unsupported');
      return !['transform', 'enter', 'enterDuration', 'animationFlag', 'eyesOpen', 'eyesClose', 'mouthOpen',
        'mouthHalfOpen', 'mouthClose', 'motion', 'expression', 'skin', 'bounds', 'blink', 'focus',
        'zIndex', 'blendMode', 'loop', 'keep', 'walk', 'bfxPose'].includes(key);
    };
    const submitString = (beifeng ? combineFigureString : combineSubmitString)(
      props.sentence.commandRaw,
      file,
      props.sentence.args.filter(keep),
      [
        ...Array.from(figurePositions.keys())
          .filter((position) => position !== "")
          .map((position) => ({key: position, value: figurePosition.value === position})),
        {key: "clear", value: clear.value},
        {key: "id", value: id.value},
        {key: "transform", value: json.value},
        {key: "duration", value: authoredDuration},
        ...(acting && json.value ? [{ key: "keep", value: keepMovement.value }] : []),
        ...(entering || acting ? [
          {key: "enter", value: enterAnimation.value},
          {key: "exit", value: exitAnimation.value},
        ] : []),
        ...(entering || acting || beifeng ? [
          {key: "enterDuration", value: enterDuration.value},
          {key: "exitDuration", value: exitDuration.value},
        ] : []),
        ...(animationFlag.value !== "" ? [
          { key: "animationFlag", value: animationFlag.value },
          { key: "eyesOpen", value: eyesOpen.value },
          { key: "eyesClose", value: eyesClose.value },
          { key: "mouthOpen", value: mouthOpen.value },
          { key: "mouthHalfOpen", value: mouthHalfOpen.value },
          { key: "mouthClose", value: mouthClose.value },
        ] : [
          { key: "animationFlag", value: "" },
          { key: "eyesOpen", value: "" },
          { key: "eyesClose", value: "" },
          { key: "mouthOpen", value: "" },
          { key: "mouthHalfOpen", value: "" },
          { key: "mouthClose", value: "" },
        ]),
        {key: "motion", value: currentMotion.value},
        {key: "expression", value: currentExpression.value},
        {key: "skin", value: currentSkin.value},
        {key: "bounds", value: bounds.value},
        {key: "blink", value: updateBlinkParam()},
        {key: "focus", value: updateFocusParam()},
        {key: "ease", value: ease.value},
        {key: "zIndex", value: zIndex.value},
        {key: "blendMode", value: blendMode.value},
        {key: "ignoreDefault", value: ignoreDefault.value},
        {key: "next", value: isGoNext.value},
        {key: "loop", value: loopMode.value},
      ].filter(keep),
      props.sentence.inlineComment,
    );
    props.onSubmit(submitString);
  };

  function replaceFile(file: string) {
    if (figureFile.value !== file) {
      figureFile.set(file);
      if (shortcut || editableId) {
        currentMotion.set('');
        currentExpression.set('');
        currentSkin.set('');
      }
    }
  }

  function confirmFileReplacement(file: string, apply: () => void) {
    if (motionFigureFile && figureFile.value !== file) setFileReplacement({ file, apply });
    else apply();
  }

  function selectId(value: string) {
    idDraft.set(null);
    if (value === id.value) return;
    const selected = clearing ? undefined : quick?.figures.get(value);
    const apply = () => {
      id.set(value);
      if (selected && !exiting) {
        replaceFile(selected.file);
        figurePosition.set(figurePositions.has(selected.position as FigurePosition) ? selected.position as FigurePosition : '');
        clear.set(false);
        filePickerOpen.set(null);
      }
      submit();
    };
    if (selected && (editableId || (acting && activeFigure?.file !== figureFile.value))) {
      confirmFileReplacement(selected.file, apply);
    } else {
      apply();
    }
  }

  function setQuickX(value: string) {
    xDraft.set(null);
    const parsed = readQuickTransform(json.value);
    if (!parsed || (value && !Number.isFinite(Number(value)))) return false;
    const { transform, position } = parsed;
    if (value) position.x = Number(value);
    else delete position.x;
    if (Object.keys(position).length) transform.position = position;
    else delete transform.position;
    json.set(Object.keys(transform).length ? JSON.stringify(transform) : '');
    return true;
  }

  const openEffectEditor = useGlobalEffectEditor((event) => {
    if (event.action === 'change') {
      json.set(event.value);
      xDraft.set(null);
      submit();
    } else if (event.action === 'preview') {
      const target = id.value || `fig-${figurePosition.value || 'center'}`;
      EditorPreviewClient.setEffect({
        target,
        transform: event.value,
        phase: 'preview',
        figureOrigin: { startLine: props.sentence.startLine, sceneName: normalizeSceneName(props.targetPath) },
      });
    } else {
      const values = { enterAnimation, exitAnimation, duration, enterDuration, exitDuration, ease, blendMode };
      values[event.key].set(event.value as never);
      if (event.submit) submit();
    }
  });

  const showEffectEditor = () => openEffectEditor({
    title: t`效果编辑器`,
    json: json.value.toString(),
    sentence: props.sentence,
    index: props.index,
    targetPath: props.targetPath,
    tip: shortcut ? undefined : t`提示：效果只有在切换到不同立绘或关闭之前的立绘再重新添加时生效。如果你要为现有的立绘设置效果，请使用单独的设置效果命令`,
    options: {
      enterAnimation: enterAnimation.value,
      exitAnimation: exitAnimation.value,
      duration: duration.value,
      enterDuration: enterDuration.value,
      exitDuration: exitDuration.value,
      ease: ease.value,
      blendMode: blendMode.value,
    },
  });

  const shouldRenderMoreOptions = useMemo(() => {
    if (!figureFile.value) {
      return false;
    }
    if (figureFile.value.includes('.json')) {
      if (isSpineJsonFormat) {
        // Spine JSON 格式暂无更多选项
        return false;
      } else {
        // Live2D JSON 格式有更多选项
        return true;
      }
    } else {
      // 图片立绘有更多选项
      return true;
    }
  }, [figureFile.value, isSpineJsonFormat]);

  const renderMoreOptions = () => {
    return <>
      {/* 图片立绘 */}
      {!isLive2DVariant && !isGltfFormat && (
        <OptionCategory key="animationFlagOptionGroup" title={t`图片差分`}>
          <CommonOptions title={t`唇形同步与眨眼`} key="animationFlagOption">
            <WheelDropdown
              options={animationFlags}
              value={animationFlag.value}
              onValueChange={(newValue) => {
                animationFlag.set(newValue?.toString() ?? "");
                submit();
              }}
            />
          </CommonOptions>
          {animationFlag.value === "on" && (
            <>
              <CommonOptions key="mouthOpenOption" title={t`张开嘴`}>
                <>
                  {mouthOpen.value + "\u00a0\u00a0"}
                  <ChooseFile title={t`选择立绘文件`} basePath={['figure']} selectedFilePath={mouthOpen.value} onChange={(fileDesc) => {
                    mouthOpen.set(fileDesc?.name ?? "");
                    submit();
                  }}
                  extNames={extNameMap.get('image')}/>
                </>
              </CommonOptions>
              <CommonOptions key="mouthHalfOpenOption" title={t`半张嘴`}>
                <>
                  {mouthHalfOpen.value + "\u00a0\u00a0"}
                  <ChooseFile title={t`选择立绘文件`} basePath={['figure']} selectedFilePath={mouthHalfOpen.value} onChange={(fileDesc) => {
                    mouthHalfOpen.set(fileDesc?.name ?? "");
                    submit();
                  }}
                  extNames={extNameMap.get('image')}/>
                </>
              </CommonOptions>
              <CommonOptions key="mouthCloseOption" title={t`闭上嘴`}>
                <>
                  {mouthClose.value + "\u00a0\u00a0"}
                  <ChooseFile title={t`选择立绘文件`} basePath={['figure']} selectedFilePath={mouthClose.value} onChange={(fileDesc) => {
                    mouthClose.set(fileDesc?.name ?? "");
                    submit();
                  }}
                  extNames={extNameMap.get('image')}/>
                </>
              </CommonOptions>
              <CommonOptions key="eyesOpenOption" title={t`睁开眼睛`}>
                <>
                  {eyesOpen.value + "\u00a0\u00a0"}
                  <ChooseFile title={t`选择立绘文件`} basePath={['figure']} selectedFilePath={eyesOpen.value} onChange={(fileDesc) => {
                    eyesOpen.set(fileDesc?.name ?? "");
                    submit();
                  }}
                  extNames={extNameMap.get('image')}/>
                </>
              </CommonOptions>
              <CommonOptions key="eyesCloseOption" title={t`闭上眼睛`}>
                <>
                  {eyesClose.value + "\u00a0\u00a0"}
                  <ChooseFile title={t`选择立绘文件`} basePath={['figure']} selectedFilePath={eyesClose.value} onChange={(fileDesc) => {
                    eyesClose.set(fileDesc?.name ?? "");
                    submit();
                  }}
                  extNames={extNameMap.get('image')}/>
                </>
              </CommonOptions>
            </>
          )}
        </OptionCategory>
      )}
      {/* Live2D 与 glTF 立绘 */}
      {extended && supportsPose && <FigurePoseControl key={motionFigureFile} {...props} file={motionFigureFile} gltf={isGltfFormat} />}
      {(isLive2DVariant || isGltfFormat) && !isSpineJsonFormat && (
        <>
          <OptionCategory key="commonOptionGroup" title={t`通用`}>
            <CommonOptions title={t`自定义 Live2D 绘制范围`} key="bounds">
              <Input value={bounds.value}
                onChange={(ev) => {
                  const newValue = ev.target.value;
                  bounds.set(newValue ?? "");
                }}
                onBlur={submit}
                placeholder={t`例如：-100,-100,100,100`}
              />
            </CommonOptions>
          </OptionCategory>
          <OptionCategory key="blinkOptionGroup" title={t`眨眼`}>
            <FigureSliderOption
              title={t`眨眼间隔(毫秒)`}
              placeholder={t`默认值24小时`}
              field={blinkInterval}
              onCommit={submit}
              defaultValue={86_400_000}
              max={86_400_000}
              step={50}
              logarithmic
            />
            <FigureSliderOption
              title={t`眨眼间隔随机变化(毫秒)`}
              placeholder={t`默认值1000`}
              field={blinkIntervalRandom}
              onCommit={submit}
              defaultValue={1000}
              max={5000}
              step={50}
            />
            <FigureSliderOption
              title={t`睁眼(毫秒)`}
              placeholder={t`默认值150`}
              field={openingDuration}
              onCommit={submit}
              defaultValue={150}
              max={2000}
              step={10}
            />
            <FigureSliderOption
              title={t`闭眼(毫秒)`}
              placeholder={t`默认值100`}
              field={closingDuration}
              onCommit={submit}
              defaultValue={100}
              max={2000}
              step={10}
            />
            <FigureSliderOption
              title={t`保持闭眼(毫秒)`}
              placeholder={t`默认值50`}
              field={closedDuration}
              onCommit={submit}
              defaultValue={50}
              max={2000}
              step={10}
            />
          </OptionCategory>
          <OptionCategory key="focusOptionGroup" title={t`注视`}>
            <FigureSliderOption
              title={t`注视点X(-1~1)`}
              placeholder={t`默认值0`}
              field={focusX}
              onCommit={submit}
              defaultValue={0}
              min={-1}
              max={1}
              step={0.01}
            />
            <FigureSliderOption
              title={t`注视点Y(-1~1)`}
              placeholder={t`默认值0`}
              field={focusY}
              onCommit={submit}
              defaultValue={0}
              min={-1}
              max={1}
              step={0.01}
            />
            <CommonOptions key="focusInstantOption" title={t`立即注视`}>
              <WheelDropdown
                options={focusInstantOptions}
                value={focusInstant.value.toString()}
                onValueChange={(newValue) => {
                  focusInstant.set(newValue ?? "");
                  submit();
                }}
              />
            </CommonOptions>
          </OptionCategory>
        </>
      )}
    </>;
  };

  const quickId = <CommonOptions title={t`立绘 ID`}>
    {entering ? <Input
      aria-label={t`立绘 ID`}
      value={id.value}
      onChange={(_, data) => id.set(data.value)}
      onBlur={submit}
    /> : <WheelDropdown
      aria-label={t`立绘 ID`}
      placeholder={t`选择立绘 ID`}
      options={new Map(Array.from(quick?.figures.values() ?? [])
        .filter(figure => !acting || figure.dynamic)
        .map(figure => [figure.id, figure.id]))}
      value={id.value}
      onValueChange={value => { if (value) selectId(value); }}
    />}
  </CommonOptions>;

  const continueOption = <CommonOptions key="2" title={t`连续执行`}>
    <TerreToggle
      title=""
      onChange={(newValue) => {
        isGoNext.set(newValue);
        submit();
      }}
      onText={t`本句执行后执行下一句`}
      offText={t`本句执行后等待`} isChecked={isGoNext.value}
    />
  </CommonOptions>;

  const clearSelection = (field: typeof currentMotion, label: string) => acting && field.value && (
    <Button appearance="subtle" size="small" icon={<Dismiss16Regular />} aria-label={label} title={label}
      onClick={() => { field.set(''); submit(); }} />
  );

  const expandOption = quick && <Button appearance="subtle" onClick={quick.expand}>{t`切换为完整视图`}</Button>;

  if (exiting) return <div className={styles.sentenceEditorContent}>
    <div className={styles.editItem}>
      {quickId}
      {continueOption}
      {expandOption}
    </div>
  </div>;

  const modelOptions = (kind: 'motion' | 'expression', list: string[], current: typeof currentMotion) => {
    const status = loadedFigure.current === JSON.stringify([gameDir, figureFile.value]) ? metadataStatus : '读取中…';
    if (status !== 'ready' || !list.length) {
      const failed = status !== 'ready' && status !== '读取中…';
      const placeholder = status === 'ready' ? (kind === 'motion' ? '暂无动作' : '暂无表情') : status;
      return <>
        <Input readOnly value={current.value} placeholder={placeholder} aria-label={placeholder} title={placeholder} />
        {failed && <Button size="small" title={status} onClick={() => setMetadataRetry(n => n + 1)}>重试</Button>}
      </>;
    }
    const choices = beifengFigureOptions(list, current.value, kind);
    return <SearchableCascader key={loadedFigure.current} optionList={choices.optionList} value={choices.value}
      onValueChange={value => {
        if (value) current.set(choices.originalValues.get(value) ?? value);
        submit();
      }} />;
  };

  const positionOptions = entering ? new Map([...figurePositions, ['custom', t`自定义`]]) : figurePositions;
  const showCustomPosition = customPosition.value || savedX !== '';
  const positionTitle = acting ? t`基准站位` : t`立绘位置`;
  const xTitle = acting
    ? t`横向偏移（相对${figurePositions.get(figurePosition.value)}）`
    : t`横向位置（相对${figurePositions.get(figurePosition.value)}）`;

  return <div className={styles.sentenceEditorContent}>
    <div className={styles.editItem}>
      {shortcut && quickId}
      {!shortcut && <CommonOptions key="isNoDialog" title={t`清除立绘`}>
        <TerreToggle title="" onChange={(newValue) => {
          if (!newValue) {
            clear.set(false);
            if (isNoFile) figureFile.set(t`选择立绘文件`);
          } else
            figureFile.set("none");
          submit();
        }} onText={t`清除立绘`} offText={t`显示立绘`} isChecked={clearing} />
      </CommonOptions>}
      {!shortcut && <CommonOptions key="clearFigure" title={t`立绘清除参数`}>
        <TerreToggle title="" onChange={(newValue) => {
          clear.set(newValue);
          submit();
        }} onText={t`使用 clear 参数清除`} offText={t`不使用 clear 参数`} isChecked={clear.value} />
      </CommonOptions>}
      {acting && <CommonOptions title={t`切换立绘文件`}>
        <TerreToggle
          title=""
          onText={t`更换文件`}
          offText={t`沿用当前立绘`}
          isChecked={changingFile}
          onChange={(checked) => {
            if (checked) filePickerOpen.set(true);
            else if (activeFigure) confirmFileReplacement(activeFigure.file, () => {
              filePickerOpen.set(false);
              replaceFile(activeFigure.file);
              submit();
            });
          }}
        />
      </CommonOptions>}
      {(entering || (!clearing && (!acting || changingFile))) &&
        <CommonOptions key="1" title={t`立绘文件`}>
          <div className={styles.filePreviewRow}>
            <AssetPreview basePath="figure" file={figureFile.value} />
            <span>{figureFile.value}</span>
            <GltfFigurePicker value={figureFile.value} enabled={gltfCatalog.enabled} placeholder={t`选择立绘文件`}
              onOpen={()=>{void refreshGltfCatalog();}}
              onChange={path=>{replaceFile(path);void refreshGltfCatalog();submit();}} />
          </div>
          {gltfCatalog.enabled && gltfCatalog.indexing && <div role="status">{gltfCatalog.resources.some(entry => entry.type === 'motion' || entry.type === 'garupa-motion' || entry.type === 'garupa-expression')
            ? '正在补充动作说明，动作与表情列表已可使用。'
            : '正在发现 3D 动作与表情，列表会自动更新。'}</div>}
          {gltfCatalog.error && <div role="alert">{gltfCatalog.error}</div>}
        </CommonOptions>}
      <CommonOptions title={t`z-index`} key="z-index">
        <input value={zIndex.value}
          onChange={(ev) => {
            const newValue = ev.target.value;
            zIndex.set(newValue ?? "");
          }}
          onBlur={submit}
          className={styles.sayInput}
          placeholder={t`1, 2, 3, ...`}
          style={{ width: "100%" }}
        />
      </CommonOptions>

      {!isNoFile && isVideoLike(figureFile.value) && (
        <CommonOptions title={t`循环模式（仅视频/GIF 立绘）`} key="loop-mode">
          <WheelDropdown
            options={loopModes}
            value={loopMode.value}
            onValueChange={(newValue) => {
              loopMode.set((newValue?.toString() as LoopMode) ?? "true");
              submit();
            }}
          />
        </CommonOptions>
      )}

      {(isLive2DVariant || isSpineJsonFormat || isGltfFormat) && (
        <>
          <CommonOptions key="24" title={isGltfFormat ? '3D/Live2D 动作' : isSpineJsonFormat ? t`Spine 动画` : t`Live2D 动作`}>
            {extended && !isGltfFormat && !isSpineJsonFormat ? modelOptions('motion', l2dMotionsList, currentMotion) :
              <SearchableCascader
              optionList={loadSharedNamed ? [...l2dMotionsList, ...sharedPaths.motion.keys()] : l2dMotionsList}
              optionPaths={loadSharedNamed ? sharedPaths.motion : undefined}
              optionDescriptions={isGltfFormat ? motionDescriptions : undefined}
              value={currentMotion.value}
              onOpen={isGltfFormat ? refreshFigureOptions : undefined}
              onValueChange={(newValue) => {
                newValue && currentMotion.set(newValue);
                submit();
              }}
            />}
            {clearSelection(currentMotion, t`清空本句动作`)}
            {loadSharedNamed && sharedNamedError && <span role="status">共享素材读取失败，重新打开列表可重试。</span>}
          </CommonOptions>
          {!isSpineJsonFormat && (
            <CommonOptions key="25" title={isGltfFormat ? (supportsLive2DExpressions ? '3D/Live2D 表情' : '3D 表情(当前模型不支持 Live2D 表情)') : t`Live2D 表情`}>
              {isGltfFormat ? (expressionOptionsReady ? <GltfExpressionPicker
                native={nativeExpressions}
                live2d={loadSharedNamed ? [...l2dExpressionsList, ...sharedPaths.expression.keys()] : l2dExpressionsList}
                live2dPaths={loadSharedNamed ? sharedPaths.expression : undefined}
                supportsLive2D={supportsLive2DExpressions}
                value={currentExpression.value}
                onOpen={refreshFigureOptions}
                onValueChange={newValue => { currentExpression.set(newValue); submit(); }}
              /> : <span role="status">正在读取表情选项…</span>) : extended ? modelOptions('expression', l2dExpressionsList, currentExpression) : <SearchableCascader
                optionList={l2dExpressionsList}
                value={currentExpression.value}
                onOpen={isGltfFormat ? () => { void refreshGltfCatalog(); } : undefined}
                onValueChange={(newValue) => {
                  newValue && currentExpression.set(newValue);
                  submit();
                }}
              />}
              {clearSelection(currentExpression, t`清空本句表情`)}
            </CommonOptions>
          )}
          {isSpineJsonFormat && (
            <CommonOptions key="26" title={t`Spine 皮肤`}>
              <SearchableCascader
                optionList={spineSkinsList}
                value={currentSkin.value}
                onValueChange={(newValue) =>{
                  newValue && currentSkin.set(newValue);
                  submit();
                }}
              />
            </CommonOptions>
          )}
        </>
      )}

      <CommonOptions title={positionTitle} key="3">
        <WheelDropdown
          aria-label={positionTitle}
          options={positionOptions}
          value={entering && showCustomPosition ? 'custom' : figurePosition.value}
          onValueChange={(newValue) => {
            if (newValue === 'custom') {
              customPosition.set(true);
              return;
            }
            customPosition.set(false);
            if (entering && savedX !== '') setQuickX('');
            figurePosition.set(newValue?.toString() as FigurePosition ?? "");
            submit();
          }}
        />
      </CommonOptions>
      {(acting || (entering && showCustomPosition)) && <CommonOptions title={xTitle}>
        <Input
          aria-label={xTitle}
          placeholder={acting ? t`留空为不设置` : undefined}
          inputMode="decimal"
          value={xDraft.value ?? savedX}
          onChange={(_, data) => {
            if (entering) customPosition.set(true);
            xDraft.set(data.value);
          }}
          onBlur={() => {
            if (xDraft.value !== null && setQuickX(xDraft.value.trim())) submit();
          }}
        />
      </CommonOptions>}
      {acting && <CommonOptions title={t`过渡时间（毫秒）`}>
        <Input
          aria-label={t`过渡时间（毫秒）`}
          placeholder={t`留空为不设置`}
          inputMode="numeric"
          value={String(duration.value)}
          onChange={(_, data) => duration.set(data.value)}
          onBlur={() => {
            const value = String(duration.value).trim();
            if (value && (!Number.isFinite(Number(value)) || Number(value) < 0)) {
              duration.set(getArgByKey(props.sentence, 'duration') as number | string);
              return;
            }
            duration.set(value === '' ? '' : Number(value));
            if (json.value) submit();
          }}
        />
      </CommonOptions>}
      {acting && <CommonOptions title={t`跨语句动画`}>
        <TerreToggle title="" onChange={value => {
          keepMovement.set(value);
          if (json.value) submit();
        }} onText={t`已开启，角色移动可持续到后续台词，不阻止自动播放推进。`}
          offText={t`已关闭，自动播放会等待移动完成。开启后移动可持续到后续台词。`}
          isChecked={keepMovement.value} />
      </CommonOptions>}
      {!shortcut && <CommonOptions title={t`立绘ID（可选）`} key="4">
        {editableId ? <Combobox
          aria-label={t`立绘 ID`}
          freeform
          value={idDraft.value ?? id.value}
          selectedOptions={id.value ? [id.value] : []}
          onChange={event => idDraft.set(event.target.value)}
          onBlur={() => { if (idDraft.value !== null) selectId(idDraft.value.trim()); }}
          onOptionSelect={(_, data) => { if (data.optionValue !== undefined) selectId(data.optionValue); }}
          placeholder={t`立绘 ID`}
          style={{ minWidth: 0 }}
        >
          {Array.from(quick.figures.keys(), value => <Option key={value} value={value}>{value}</Option>)}
        </Combobox> : <input value={id.value}
          onChange={(ev) => {
            const newValue = ev.target.value;
            id.set(newValue ?? "");
          }}
          onBlur={submit}
          className={styles.sayInput}
          placeholder={t`立绘 ID`}
          style={{ width: "100%" }}
        />}
      </CommonOptions>}
      {!shortcut && <CommonOptions key="5" title={t`缓动类型`}>
        <WheelDropdown
          options={easeTypeOptions}
          value={ease.value}
          onValueChange={(newValue) => {
            ease.set(newValue?.toString() ?? "");
            submit();
          }}
        />
      </CommonOptions>}
      <CommonOptions key="23" title={t`显示效果`}>
        <Button onClick={showEffectEditor}>{t`打开效果编辑器`}</Button>
      </CommonOptions>
      {!shortcut && <IgnoreDefaultOption value={ignoreDefault.value} onChange={(value) => {
        ignoreDefault.set(value);
        submit();
      }} />}
      {shouldRenderMoreOptions && (!shortcut || motionFigureFile) && (
        <CommonOptions key="moreOptions" title={t`更多选项`}>
          <Button onClick={() => {
            panelType.set("moreOptions");
            updateExpand(props.index);
          }}>{shortcut && (isLive2DVariant || isGltfFormat) ? t`眨眼、注视等` : t`编辑更多选项`}</Button>
        </CommonOptions>
      )}
      {panelType.value === "moreOptions" && <TerrePanel
        title={t`更多选项`}
        sentenceIndex={props.index}
      >
        {renderMoreOptions()}
      </TerrePanel>}
      {!acting && continueOption}
      {!shortcut && props.extraOptions}
      <CinematicFilterControl category="figure" targetPath={props.targetPath} value={json.value} onChange={(value) => {
        json.set(value);
        submit();
      }} />
      {extended && !clearing && (motionFigureFile || updateOnly) && <FigureMotionControls
        key={motionFigureFile} {...props} file={motionFigureFile} supportsColor={supportsColor}>
        {shortcut && motionFigureFile && id.value && supportsQuickWind && <CommonOptions title={t`风场动效`}>
          <Button onClick={() => quick?.wind(id.value)}>{t`编辑风场`}</Button>
        </CommonOptions>}
      </FigureMotionControls>}
      {shortcut && expandOption}
    </div>
    {fileReplacement && <Dialog open onOpenChange={(_, data) => { if (!data.open) setFileReplacement(null); }}>
      <DialogSurface>
        <DialogBody>
          <DialogTitle>{t`替换本句的立绘文件？`}</DialogTitle>
          <DialogContent>{t`本句将使用 ${fileReplacement.file}。`}</DialogContent>
          <DialogActions>
            <Button onClick={() => setFileReplacement(null)}>{t`取消`}</Button>
            <Button appearance="primary" onClick={() => {
              setFileReplacement(null);
              fileReplacement.apply();
            }}>{t`替换立绘文件`}</Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>}
  </div>;
}
