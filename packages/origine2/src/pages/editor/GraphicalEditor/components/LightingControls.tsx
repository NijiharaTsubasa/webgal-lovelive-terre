import { useState, type ReactNode } from 'react';
import { Button } from '@fluentui/react-components';
import {
  beamModes, defaultLight, goboChoices, lightShapes, lightingPresets, limitNumber, numericLimits,
  type Light, type LightNumber, type LightingConfig, type LightingTargets,
} from '../utils/lightingEditor';
import styles from '../SentenceEditor/setLighting.module.scss';

export function LightingSelect<T extends string>({ label, value, choices, onChange }: {
  label: string; value: T; choices: ReadonlyArray<readonly [T, string]>; onChange: (value: T) => void;
}) {
  return <label className={styles.field}>
    <span>{label}</span>
    <select aria-label={label} value={value} onChange={event => onChange(event.target.value as T)}>
      {choices.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
    </select>
  </label>;
}

export function LightingCheck({ label, value, onChange, disabled }: {
  label: string; value: boolean; disabled?: boolean; onChange: (value: boolean) => void;
}) {
  return <label className={styles.check}><input type="checkbox" checked={value} disabled={disabled}
    onChange={event => onChange(event.target.checked)} />{label}</label>;
}

export interface LightingGesture {
  begin(): void;
  end(): void;
}

export function LightingNumberField({ label, value, min, max, hardMin = min, hardMax = max, step = 1, gesture, onChange }: {
  label: string; value: number; min: number; max: number; hardMin?: number; hardMax?: number;
  step?: number; gesture?: LightingGesture; onChange: (value: number) => void;
}) {
  const [text, setText] = useState<string>();
  const hint = `滑杆推荐 ${min}～${max}，数值可输入 ${hardMin}～${hardMax}`;
  return <label className={styles.field}>
    <span>{label}{(value < min || value > max) && <small title={hint}> 扩展值</small>}</span>
    <div className={styles.paired}>
      <input aria-label={`${label}滑杆`} title={hint} type="range" value={limitNumber(value, min, max)} min={min} max={max}
        step={step} onPointerDown={gesture?.begin} onPointerUp={gesture?.end} onPointerCancel={gesture?.end}
        onKeyDown={event => {
          if (!event.repeat && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(event.key)) gesture?.begin();
        }} onKeyUp={gesture?.end}
        onChange={event => onChange(Number(event.target.value))} />
      <input aria-label={label} title={hint} type="number" value={text ?? Number(value.toFixed(6))}
        min={hardMin} max={hardMax} step="any" onFocus={gesture?.begin}
        onChange={event => {
          const raw = event.target.value;
          const next = Number(raw);
          setText(raw);
          if (raw && Number.isFinite(next) && next >= hardMin && next <= hardMax) onChange(next);
        }}
        onBlur={() => {
          if (text?.trim() && Number.isFinite(Number(text))) onChange(limitNumber(Number(text), hardMin, hardMax));
          setText(undefined);
          gesture?.end();
        }}
        onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }} />
    </div>
  </label>;
}

function LightingColor({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const [text, setText] = useState<string>();
  return <label className={styles.field}>
    <span>{label}</span>
    <div className={styles.paired}>
      <input aria-label={label} type="color" value={value} onChange={event => {
        setText(undefined);
        onChange(event.target.value);
      }} />
      <input aria-label={`${label}色值`} value={text ?? value} maxLength={7}
        onChange={event => {
          const next = event.target.value;
          setText(next);
          if (/^#[a-f\d]{6}$/i.test(next)) onChange(next);
        }}
        onBlur={() => setText(undefined)}
        onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }} />
    </div>
  </label>;
}

export function LightingText({ label, value, placeholder, maxLength, onChange }: {
  label: string; value: string; placeholder?: string; maxLength?: number; onChange: (value: string) => void;
}) {
  const [text, setText] = useState<string>();
  return <input aria-label={label} placeholder={placeholder} maxLength={maxLength} value={text ?? value}
    onChange={event => setText(event.target.value)}
    onBlur={() => {
      if (text !== undefined && text.trim() !== value) onChange(text.trim());
      setText(undefined);
    }}
    onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }} />;
}

export function LightingPresetPicker({ selected, category = '全部', onSelect }: {
  selected: string; category?: string; onSelect: (value: string) => void;
}) {
  return <div className={styles.fields}>
    {[false, true].map(enhanced => {
      const matching = lightingPresets.flatMap((preset, index): Array<[string, string]> =>
        preset.enhanced === enhanced && (category === '全部' || category === preset.category)
          ? [[String(index), preset.name]] : []);
      const current = selected === '' ? undefined : lightingPresets[Number(selected)];
      const value = current?.enhanced === enhanced ? selected : '';
      if (value && current && !matching.some(([key]) => key === value)) matching.unshift([value, `当前 · ${current.name}`]);
      return <LightingSelect key={String(enhanced)} label={enhanced ? '增强体积光' : '原版'} value={value}
        choices={[[ '', '自定义 / 选择预设'], ...matching]} onChange={onSelect} />;
    })}
  </div>;
}

export function LightingFold({ label, open, children }: { label: string; open?: boolean; children: ReactNode }) {
  return <details className={styles.fold} open={open}><summary>{label}</summary><div>{children}</div></details>;
}

type Field = readonly [label: string, key: LightNumber, min: number, max: number, step?: number, multiplier?: number];
const beamFields: Field[] = [
  ['散射强度（%）', 'rays', 0, 600, 1, 100], ['空气密度', 'rayDensity', 0, 4, .01],
  ['光束离身距离', 'rayContact', 0, 1, .01], ['阳光平行程度', 'rayParallel', 0, 8, .1],
  ['照向 X（%）', 'rayAimX', -100, 200, .1, 100], ['照向 Y（%）', 'rayAimY', -100, 200, .1, 100],
  ['人物定向受光', 'raySurface', 0, 2, .01],
];
const advancedFields: Field[] = [
  ['空气长度', 'rayLength', .1, 3.8, .01], ['前向散射', 'rayPhase', 0, .85, .01],
  ['人物前方无雾距离', 'rayAirStart', 0, 1, .01], ['人物前方雾光', 'rayVeil', 0, 1, .01],
  ['光束分布强度', 'rayPattern', 0, 1, .01], ['光束疏密', 'rayFrequency', 2, 50, 1],
  ['光束明暗对比', 'rayContrast', .2, 4, .05], ['亮束占比', 'rayWidth', .1, .9, .01],
  ['雾层起伏', 'rayNoise', 0, 1, .01], ['光源半影尺寸', 'raySoft', 0, .15, .001],
  ['投影水平偏移', 'goboX', -1, 1, .01], ['投影垂直偏移', 'goboY', -1, 1, .01],
  ['投影图案旋转（°）', 'goboAngle', -180, 180, 1], ['投影图案柔化', 'goboSoft', 0, 6, .1],
];

export type LightingActor = { id: string; name: string };
type TargetScope = 'inherit' | 'figures' | 'background' | 'both' | 'none';
type FiguresMode = 'all' | 'custom' | 'none';

export function LightingParameterPanel({
  tab, light, group, actors, gesture, thumbnails, onLight, onShape, onSide, onBeam, onAim,
  onTargets, onScope, onLinkShadow, onEnableShadow, onOpenShadow, environment, phaseActions,
}: {
  tab: 'light' | 'shadow'; light: Light; group: LightingConfig; actors: readonly LightingActor[];
  gesture: LightingGesture; thumbnails: Record<string, string>;
  onLight: <K extends keyof Light>(key: K, value: Light[K]) => void;
  onShape: (shape: Light['type']) => void; onSide: (side: 'front' | 'back') => void;
  onBeam: (mode: Light['rayMode']) => void; onAim: (beam: boolean) => void;
  onTargets: <K extends keyof LightingTargets>(key: K, value: LightingTargets[K]) => void;
  onScope: (scope: TargetScope) => void; onLinkShadow: (follow: boolean) => void; onEnableShadow: (enabled: boolean) => void;
  onOpenShadow: () => void; environment: ReactNode; phaseActions: ReactNode;
}) {
  const { type, rayMode, gobo } = light;
  const behind = light.backlight || light.z < 0;
  const castable = !behind && type !== 'ambient';
  const legacy = rayMode === 'legacy';
  const ground = light.shadowProjection === 'ground';
  const manual = light.shadowMode === 'manual';
  const targets = light.targets ?? group.targets;
  const mode: FiguresMode = targets.figures === 'all' ? 'all' : targets.figures.length ? 'custom' : 'none';
  const scope: TargetScope = !light.targets ? 'inherit' : targets.background
    ? mode === 'none' ? 'background' : 'both' : mode === 'none' ? 'none' : 'figures';
  const projecting = castable && light.shadowMode !== 'off' && targets.shadowOnBackground && mode !== 'none';
  const sectionNumbers = (fields: Field[]) => <div className={styles.fields}>{fields.map(field => number(...field))}</div>;

  function number(label: string, key: LightNumber, min: number, max: number, step = 1, multiplier = 1) {
    const [lo, hi] = numericLimits[key];
    return <LightingNumberField key={label} label={label} min={min} max={max} step={step}
      hardMin={lo * multiplier} hardMax={hi * multiplier} gesture={gesture}
      value={(light[key] ?? defaultLight[key] ?? .65) * multiplier} onChange={value => onLight(key, value / multiplier)} />;
  }

  const targetsPanel = <>
    <LightingSelect label="当前光源作用对象" value={scope} choices={[
      ['inherit', '继承默认对象'], ['figures', '只照立绘'], ['background', '只照背景'], ['both', '照亮立绘与背景'],
      ['none', '暂不作用于任何对象'],
    ]} onChange={onScope} />
    <LightingSelect<FiguresMode> label="作用立绘" value={mode} choices={[
      ['all', '全部立绘'], ['custom', '指定立绘 ID'], ['none', '不作用于立绘'],
    ]} onChange={value => onTargets('figures', value === 'all' ? 'all' : value === 'none' ? [] : [actors[0]?.id ?? 'fig-center'])} />
    <LightingCheck label="背景受光" value={targets.background} onChange={value => onTargets('background', value)} />
    <LightingCheck label="向背景投影" value={targets.shadowOnBackground} disabled={mode === 'none'}
      onChange={value => onTargets('shadowOnBackground', value)} />
    {targets.figures !== 'all' && mode === 'custom' && <>
      <div className={styles.actions}>{actors.map(actor => <LightingCheck key={actor.id} label={`${actor.name} · ${actor.id}`}
        value={targets.figures.includes(actor.id)} onChange={value => {
          const selected = new Set(targets.figures === 'all' ? [] : targets.figures);
          if (value) selected.add(actor.id);
          else selected.delete(actor.id);
          onTargets('figures', [...selected]);
        }} />)}</div>
      <label className={styles.field}><span>立绘 ID（逗号分隔）</span><LightingText key={light.id}
        label="指定立绘ID" value={targets.figures.join(', ')}
        onChange={value => onTargets('figures', value.split(/[,，]/).map(item => item.trim()).filter(Boolean))} /></label>
    </>}
  </>;

  if (tab === 'shadow') return <div className={styles.panel}>
    <h3>人物投影</h3>
    {castable ? <>
      <LightingCheck label="启用人物投影" value={projecting} onChange={onEnableShadow} />
      {projecting && <>
        <LightingSelect label="投影方式" value={light.shadowProjection} choices={[
          ['wall', '带影直投 · 原有投影'], ['ground', '仿真地面影 · 可见底部投影'],
        ]} onChange={value => onLight('shadowProjection', value)} />
        <LightingSelect label="投影控制" value={manual ? 'manual' : 'follow'} choices={[
          ['follow', '跟随光源'], ['manual', '手动投影 · 独立位置'],
        ]} onChange={value => onLinkShadow(value === 'follow')} />
        <div className={styles.fields}>
          {number('影子浓度（%）', 'shadow', 0, 400, 1, 100)}
          {number('影子柔和度', 'softness', 0, 240)}
          {ground ? number('地面影长度（立绘高度倍数）', 'shadowGroundLength', .1, 8, .01)
            : number('投影距离（%）', manual ? 'shadowDistance' : 'depth', 0, manual ? 240 : 280, manual ? .1 : 1, 100)}
          {ground && number('地面影扁平度（%）', 'shadowGroundFlatten', 5, 100, 1, 100)}
          {manual && number(ground ? '地面影方向（°）' : '投影方向（°）', ground ? 'shadowGroundDirection' : 'shadowDirection', 0, 360)}
          {(ground || manual) && number(ground ? '地面影宽度（%）' : '投影大小（%）', 'shadowScale', 50, 720, 1, 100)}
          <LightingColor label="影子颜色" value={light.shadowColor} onChange={value => onLight('shadowColor', value)} />
        </div>
      </>}
    </> : <p>人物前方的点光、方向光、聚光或面光可设置人物投影。</p>}
    <LightingFold label="选择投影角色与背景互动">{targetsPanel}</LightingFold>
  </div>;

  return <div className={styles.panel}>
    <div className={styles.fields}>
      <LightingSelect label="光源形状 · 整段" value={type} choices={lightShapes} onChange={onShape} />
      <LightingColor label="光色" value={light.color} onChange={value => onLight('color', value)} />
      {number('光强（%）', 'intensity', 0, 800, 1, 100)}
      {legacy && !['directional', 'ambient'].includes(type) && number('基准照射范围（%）', 'radius', 5, 800, 1, 100)}
    </div>
    <LightingFold label="光位与照射方向" open>
      <div className={styles.fields}>
        {type !== 'ambient' && <LightingSelect label="光源前后关系 · 整段" value={behind ? 'back' : 'front'}
          choices={[[ 'front', '人物前方 · 照亮表面'], ['back', '人物后方 · 遮挡透射']]} onChange={onSide} />}
        {(type !== 'directional' || !legacy) && <>
          {number('光源 X（%）', 'x', 0, 100, .1, 100)}{number('光源 Y（%）', 'y', 0, 100, .1, 100)}
        </>}
        {(['directional', 'spot', 'ambient'].includes(type) || ['parallel', 'spot', 'projector', 'street', 'soft'].includes(rayMode))
          && number('传播方向（°）', 'direction', 0, 360)}
        {type === 'directional' && number('倾角（°）', 'angle', 0, 85)}
        {(type === 'spot' || ['sun', 'spot'].includes(rayMode)) && number('聚光开角（°）', 'cone', 5, 170)}
        {['area', 'disk', 'tube', 'window'].includes(type) && <>
          {number('光形旋转（°）', 'direction', 0, 360)}{number('光形长宽比', 'areaAspect', .5, 32, .1)}
        </>}
        {castable && type !== 'directional' && number('光源高度（%）', 'z', 10, 300, 1, 100)}
        {behind && type !== 'ambient' && number('背光深度（%）', 'z', -500, -10, 1, 100)}
        {type === 'window' && <>
          {number('窗格数量', 'windowBars', 1, 48)}{number('窗格透光比例（%）', 'windowOpen', 10, 95, 1, 100)}
        </>}
      </div>
      {type === 'spot' && <Button size="small" onClick={() => onAim(false)}>对准人物</Button>}
    </LightingFold>
    <Button size="small" onClick={onOpenShadow}>{projecting ? '投影已启用 · 编辑影子' : '设置人物投影'}</Button>
    <LightingFold label="体积光束与轮廓" open={!legacy || behind && type !== 'ambient'}>
      {sectionNumbers([
        ['光束显示层级（Z index）', 'rayZIndex', 0, 20, .1], ['立体塑形（%）', 'portrait', 0, 200, 1, 100],
        ['倒角亮边亮度（%）', 'chamferGlow', 0, 400, 1, 100],
        ['倒角宽度', 'chamferWidth', 0, 64, .5], ['倒角模糊', 'chamferBlur', 0, 8, .1],
      ])}
      <LightingSelect label="光束模式 · 整段" value={rayMode} choices={beamModes} onChange={onBeam} />
      {!legacy && <>
        {sectionNumbers(beamFields.filter(([, key]) => rayMode === 'sun' || !['rayParallel', 'rayAimX', 'rayAimY'].includes(key)))}
        {['sun', 'spot'].includes(rayMode) && <Button size="small" onClick={() => onAim(true)}>对准所选人物</Button>}
        <LightingFold label="高级散射与图案变换">{sectionNumbers(
          advancedFields.filter(([, key]) => !key.startsWith('gobo') || ['canopyFine', 'bamboo', 'windowFine', 'blindsFine', 'cloud'].includes(gobo)),
        )}</LightingFold>
      </>}
      {Object.keys(thumbnails).length > 0 && <div className={styles.gallery}>
        {goboChoices.filter(([key]) => thumbnails[key]).map(([key, label]) => <button key={key}
          type="button" aria-label={`投影预设 ${label}`} aria-pressed={gobo === key} onClick={() => onLight('gobo', key)}>
          <img alt="" src={thumbnails[key]} /><span>{label}</span>
        </button>)}
      </div>}
      {type === 'ambient' ? <p>半球环境光用于大范围补光。</p> : <div className={styles.fields}>
        {number('轮廓包裹光（%）', 'rim', 0, 400, 1, 100)}
        {number('自然包裹（%）', 'wrap', 0, 400, 1, 100)}
        {legacy && number('遮挡光束（%）', 'rays', 0, 600, 1, 100)}
        {legacy && ['point', 'spot'].includes(type) && number('光束光口直径（%短边）', 'rayAperture', .5, 200, .5, 100)}
        <LightingSelect label="光线遮片" value={gobo} choices={goboChoices} onChange={value => onLight('gobo', value)} />
        {gobo !== 'none' && <>
          {number('遮片尺度（%）', 'goboScale', 25, 400, 1, 100)}{number('遮片遮光（%）', 'goboStrength', 0, 100, 1, 100)}
        </>}
        {behind && number('柔晕柔和度', 'softness', 0, 400)}
      </div>}
    </LightingFold>
    <LightingFold label="作用对象与背景互动">{targetsPanel}</LightingFold>
    <LightingFold label="环境与入退场">{environment}</LightingFold>
    <LightingFold label="画面加载与入退场预览">{phaseActions}</LightingFold>
  </div>;
}
