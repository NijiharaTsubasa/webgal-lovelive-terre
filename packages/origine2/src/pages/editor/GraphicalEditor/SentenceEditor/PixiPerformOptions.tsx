import { useEffect, useRef, useState } from 'react';
import { Button, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle, DialogTrigger } from '@fluentui/react-components';
import useEditorStore from '@/store/useEditorStore';
import { combineSubmitString } from '@/utils/combineSubmitString';
import CommonOptions from '../components/CommonOption';
import type { ISentenceEditorProps } from './index';
import './setCamera.css';
import styles from './sentenceEditor.module.scss';

const nativePresets = ['snow', 'heavySnow', 'rain', 'cherryBlossoms'];
const enhancedPresets = [
  'bfDownpour', 'bfDownpour2', 'bfGalaxyVortex', 'bfAuroraCurtain', 'bfArcaneCircle', 'bfThunderstorm',
  'bfGoldenStage', 'bfMeteorStorm', 'bfPrismBokeh', 'bfPetalVortex', 'bfButterflyDream', 'bfWarpTunnel',
];
const frontByPreset: Partial<Record<string, number>> = {
  heavySnow: 33.33, bfWindowRain: 100, bfOldFilm: 100, bfPressure: 100, bfSignal: 100, bfFocusLines: 100,
  bfLeafShade: 28, bfSunFlare: 40, bfFog: 31, bfPenlights: 65, bfHearts: 32, bfConfetti: 44,
  bfFireworks: 40, bfBlueButterflies: 39, bfShootingStars: 26, bfRosePetals: 39, bfAutumnLeaves: 42, bfDownpour2: 21,
};

function presetDefaults(id: string) {
  const native = nativePresets.includes(id);
  const enhanced = enhancedPresets.includes(id);
  return {
    fxX: 0, fxY: 0, fxScaleX: 100, fxScaleY: 100, fxSpeed: 100, fxDensity: 100,
    fxSize: 100, fxAngle: 0, fxOpacity: 100, fxFront: frontByPreset[id] ?? (native ? 25 : enhanced ? 60 : 50),
    fxColor: '', fxIn: native ? 0 : enhanced ? 650 : id === 'bfFocusLines' || id === 'bfSignal' ? 85 : 460, fxOut: 0,
  };
}

type EffectValues = ReturnType<typeof presetDefaults>;
type NumberKey = Exclude<keyof EffectValues, 'fxColor'>;
type EffectPreview = { update(values: EffectValues): void; close(): void };
type PreviewWindow = Window & { bfPreviewPixi?(id: string): EffectPreview | undefined };

const numberFields = {
  fxX: { label: 'X 轴位移（px）', min: -100000, max: 100000, sliderMin: -1280, sliderMax: 1280 },
  fxY: { label: 'Y 轴位移（px）', min: -100000, max: 100000, sliderMin: -720, sliderMax: 720 },
  fxScaleX: { label: 'X 轴缩放（%）', min: 0, max: 2000, sliderMin: 0, sliderMax: 300 },
  fxScaleY: { label: 'Y 轴缩放（%）', min: 0, max: 2000, sliderMin: 0, sliderMax: 300 },
  fxSpeed: { label: '播放速度（%）', min: 0, max: 1000, sliderMin: 0, sliderMax: 300 },
  fxDensity: { label: '粒子密度（%）', min: 0, max: 500, sliderMin: 0, sliderMax: 200 },
  fxSize: { label: '粒子大小（%）', min: 1, max: 2000, sliderMin: 1, sliderMax: 300 },
  fxAngle: { label: '方向偏转（°）', min: -360, max: 360, sliderMin: -180, sliderMax: 180, step: 0.1 },
  fxOpacity: { label: '不透明度（%）', min: 0, max: 100 },
  fxFront: { label: '前景占比（%）', min: 0, max: 100 },
  fxIn: { label: '入场时间（毫秒）', min: 0, max: 60000, sliderMin: 0, sliderMax: 5000 },
  fxOut: { label: '退场时间（毫秒）', min: 0, max: 60000, sliderMin: 0, sliderMax: 5000 },
} satisfies Record<NumberKey, {
  label: string; min: number; max: number; sliderMin?: number; sliderMax?: number; step?: number;
}>;

function openPreview(id: string) {
  const iframe = document.getElementById('gamePreviewIframe') as HTMLIFrameElement | null;
  try {
    return (iframe?.contentWindow as PreviewWindow | null)?.bfPreviewPixi?.(id);
  } catch {
    return undefined;
  }
}

function NumberField({ label, value, min, max, sliderMin = min, sliderMax = max, step = 1, onChange }: {
  label: string; value: number; min: number; max: number;
  sliderMin?: number; sliderMax?: number; step?: number; onChange(value: number): void;
}) {
  const format = (number: number) => String(Number(Number(number).toFixed(3)));
  const [text, setText] = useState(() => format(value));
  const editing = useRef(false);
  useEffect(() => {
    if (!editing.current) setText(format(value));
  }, [value]);
  return <div className="hcm-field">
    <span>{label}</span>
    <div className="hcm-number-slider">
      <input type="range" aria-label={`${label}滑块`} min={sliderMin} max={sliderMax} step={step}
        value={Math.min(sliderMax, Math.max(sliderMin, value))}
        onChange={event => onChange(Number(event.target.value))} />
      <input type="number" aria-label={label} min={min} max={max} step={step} title={`${min}～${max}`}
        value={text} onFocus={() => { editing.current = true; }} onChange={event => setText(event.target.value)}
        onBlur={() => {
          editing.current = false;
          const number = Number(text);
          if (text.trim() && Number.isFinite(number)) {
            const clamped = Math.min(max, Math.max(min, number));
            onChange(clamped);
            setText(String(clamped));
          } else setText(String(value));
        }}
        onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }} />
    </div>
  </div>;
}

export default function PixiPerformOptions({ id, label, sentence, onSubmit }: Pick<ISentenceEditorProps, 'sentence' | 'onSubmit'> & {
  id: string;
  label: string;
}) {
  const isDarkMode = useEditorStore.use.isDarkMode();
  const defaults = presetDefaults(id);
  const [values, setValues] = useState(defaults);
  const [open, setOpen] = useState(false);
  const preview = useRef<EffectPreview>();

  useEffect(() => () => {
    preview.current?.close();
    preview.current = undefined;
  }, [id, open]);

  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => {
      preview.current ??= openPreview(id);
      preview.current?.update(values);
    });
    return () => cancelAnimationFrame(frame);
  }, [id, open, values]);

  const edit = () => {
    const next = { ...defaults };
    for (const { key, value } of sentence.args) {
      if (key === 'fxColor' && typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)) next.fxColor = value;
      if (Object.hasOwn(numberFields, key)) next[key as NumberKey] = Number(value);
    }
    setValues(next);
  };
  const apply = () => {
    const keep = sentence.args.filter(({ key }) => !Object.hasOwn(defaults, key));
    const args = (Object.keys(defaults) as (keyof EffectValues)[])
      .filter(key => values[key] !== defaults[key])
      .map(key => ({ key, value: values[key], fullMode: true }));
    onSubmit(combineSubmitString('pixiPerform', id, keep, args, sentence.inlineComment));
    setOpen(false);
  };
  const row = (key: NumberKey, label = numberFields[key].label) => <NumberField {...numberFields[key]} label={label}
    value={values[key]} onChange={value => setValues(previous => ({ ...previous, [key]: value }))} />;

  return <CommonOptions title="特效设置">
    <Dialog open={open} onOpenChange={(_, data) => setOpen(data.open)}>
      <DialogTrigger disableButtonEnhancement><Button onClick={edit}>编辑特效</Button></DialogTrigger>
      <DialogSurface backdrop={{ className: styles.pixiDialogBackdrop }}
        className={`hcm-dialog ${styles.pixiDialog}`} data-hcm-theme={isDarkMode ? 'dark' : 'light'}>
        <DialogBody>
          <DialogTitle>编辑特效 · {label}</DialogTitle>
          <DialogContent>
            <div className={styles.pixiDialogPanels}>
              <section className={`hcm-panel ${styles.pixiPanel}`}>
                <h3>整层变换</h3>
                {row('fxX')}{row('fxY')}{row('fxScaleX')}{row('fxScaleY')}
              </section>
              <section className={`hcm-panel ${styles.pixiPanel}`}>
                <h3>粒子运动</h3>
                {row('fxSpeed')}{row('fxDensity')}{row('fxSize')}{row('fxAngle')}
              </section>
              <section className={`hcm-panel ${styles.pixiPanel}`}>
                <h3>画面与分层</h3>
                {row('fxOpacity')}{row('fxFront', `前景占比（%） · 背景 ${Number((100 - values.fxFront).toFixed(2))}%`)}
                <div className={styles.pixiColor}>
                  <span>颜色</span>
                  <input type="color" aria-label="特效颜色" value={values.fxColor || '#ffffff'}
                    onChange={event => setValues({ ...values, fxColor: event.target.value })} />
                  <span>{values.fxColor ? values.fxColor.toUpperCase() : '预设原色'}</span>
                  <Button size="small" disabled={!values.fxColor} onClick={() => setValues({ ...values, fxColor: '' })}>恢复原色</Button>
                </div>
              </section>
              <section className={`hcm-panel ${styles.pixiPanel}`}>
                <h3>入场与退场</h3>
                {row('fxIn')}{row('fxOut')}
                <p className={`hcm-help ${styles.pixiExitHelp}`}>特效开启后立即执行下一句，遇到「清除特效」时按退场时间淡出。设为 0 即可瞬间切换。</p>
              </section>
            </div>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setValues(defaults)}>恢复默认</Button>
            <DialogTrigger disableButtonEnhancement><Button>取消</Button></DialogTrigger>
            <Button appearance="primary" onClick={apply}>应用到当前句子</Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  </CommonOptions>;
}
