import { ColorPicker } from '@fluentui/react';
import { Button, Dialog, DialogSurface } from '@fluentui/react-components';
import { useState } from 'react';
import type { ISentenceEditorProps } from '../SentenceEditor';
import styles from '../SentenceEditor/sceneMotion.module.scss';
import { colorSentence, gradientPresets, readColorDraft, sceneMotionPreview } from '../utils/sceneMotionEditor';
import type { ColorChannel, ColorDraft, FigureColorDraft, FigureColorParts } from '../utils/sceneMotionEditor';
import CommonOptions from './CommonOption';
import { FigureColorBlockPicker } from './FigureColorBlockPicker';
import { SceneMotionRange } from './SceneMotionRange';

const channels = [['hairColor', '头发与眉毛'], ['irisColor', '虹膜']] as const;
const modes = [['', '沿用'], ['on', '指定颜色'], ['off', '恢复原色']] as const;
const swatches = ['#493347', '#b87660', '#e8b552', '#68bb9c', '#599bd7', '#9788c8', '#eb90ac'];
const favoriteKey = 'bfxHairGradients';

function readFavorites(): string[][] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(favoriteKey) || '[]');
    if (Array.isArray(value)) return value.filter(stops => Array.isArray(stops) && stops.length >= 2 && stops.length <= 5 &&
      stops.every(color => typeof color === 'string' && /^#[\da-f]{6}$/i.test(color)));
  } catch { /* The color panel is still usable without local storage. */ }
  return [];
}

const ramp = (colors: readonly string[]) => `linear-gradient(90deg,${colors.join(',')})`;

export function FigureColorControl({
  sentence, onSubmit, file, draft, setDraft, status, target,
}: Pick<ISentenceEditorProps, 'sentence' | 'onSubmit'> & {
  file: string; draft: ColorDraft | null; setDraft: (value: ColorDraft | null) => void; status: string; target: string;
}) {
  const [channel, setChannel] = useState<ColorChannel>('hairColor');
  const [stop, setStop] = useState(0);
  const [favorites, setFavorites] = useState<string[][]>([]);
  const [notice, setNotice] = useState('');
  const [pick, setPick] = useState<FigureColorParts | null>(null);
  const active = draft?.[channel];
  const gradient = active?.mode === 'on' && active.gradient;
  const change = (fields: Partial<FigureColorDraft>) => {
    setNotice('');
    setDraft(draft && { ...draft, [channel]: { ...draft[channel], ...fields, raw: undefined } });
  };

  function startPick() {
    setNotice('');
    try {
      const preview = sceneMotionPreview();
      if (!preview?.figurePresent(target, file)) throw Error('请等当前立绘在预览中显示后再选块。');
      const data = preview.pickParts?.(target, file);
      if (!data) throw Error('请等待立绘加载，或刷新预览后重试。');
      if (!data.models.some(model => model.rows.some(row => row.value === 'hair' || row.value === 'brow'))) {
        throw Error('未识别到头发或眉毛。');
      }
      setPick(data);
    } catch (error) {
      setNotice(error instanceof Error ? error.message.replace('再校准', '再选块') : String(error));
    }
  }

  function saveFavorites(list: string[][]) {
    setFavorites(list);
    try { localStorage.setItem(favoriteKey, JSON.stringify(list)); }
    catch { setNotice('浏览器无法保存收藏。'); }
  }

  function pickerColor(color: string) {
    if (gradient && active) change({ stops: active.stops.map((value, index) => index === stop ? color : value) });
    else change({ mode: 'on', gradient: false, color });
  }

  function sample(name: string, colors: readonly string[]) {
    return <button type="button" title={name} aria-pressed={String(colors) === String(active?.stops)} className={styles.colorSample}
      onClick={() => { change({ stops: colors }); setStop(0); }}>
      <span style={{ background: ramp(colors) }} />{name}
    </button>;
  }

  return <>
    <CommonOptions title="瞳色发色">
      <Button onClick={() => {
        setNotice('');
        setStop(0);
        setPick(null);
        setFavorites(readFavorites());
        setDraft(readColorDraft(sentence));
      }}>调节颜色</Button>
    </CommonOptions>
    {pick && draft ? <FigureColorBlockPicker data={pick} target={target} region={draft.hairColor.region}
      onClose={() => setPick(null)} onSelect={region => { change({ region }); setPick(null); }} /> :
    draft && active && <Dialog modalType="non-modal" open onOpenChange={(_, data) => { if (!data.open) setDraft(null); }}>
      <DialogSurface aria-label="瞳色发色" className={styles.walk}>
        <header className={styles.walkHeader}>
          <div><h2>瞳色发色</h2><small>立绘 · {target}</small></div>
          <span role="status" className={styles.status}>{status}</span>
        </header>
        <div className={styles.walkBody}>
          <div className={styles.segments} role="group" aria-label="调色部位">
            {channels.map(([key, label]) => <Button key={key} size="small" aria-pressed={channel === key}
              appearance={channel === key ? 'primary' : 'subtle'} onClick={() => { setStop(0); setNotice(''); setChannel(key); }}>{label}</Button>)}
          </div>
          <section className={styles.walkSection}>
            <h3>{channel === 'hairColor' ? '发色' : '瞳色'}</h3>
            <div className={styles.segments} role="group" aria-label="颜色模式">
              {modes.map(([mode, label]) => <Button key={mode} size="small" aria-pressed={active.mode === mode} disabled={active.mode === 'unsupported'}
                appearance={active.mode === mode ? 'primary' : 'subtle'} onClick={() => {
                  if (active.mode !== mode) change({ mode });
                }}>{label}</Button>)}
            </div>
            {active.mode === 'unsupported' && <small className={styles.colorNotice} role="status">
              {/^(rgb|flow),/.test(active.raw || '') ? '当前使用动态染色，面板暂不支持编辑。' : '面板暂不支持编辑当前颜色设置。'}
            </small>}
          </section>
          {channel === 'hairColor' && active.mode === 'on' && <div className={styles.colorPresets}>
            <small>{active.region ? `已选 ${active.region.split('~').reduce((count, row) => count + row.split('.').length - 2, 0)} 块` :
              '全部头发与眉毛'}</small>
            <Button size="small" onClick={startPick}>{active.region ? '修改选块' : '选块染色'}</Button>
            {active.region && <Button size="small" appearance="subtle" onClick={() => change({ region: '' })}>恢复全部</Button>}
          </div>}
          {active.mode === 'on' && <div className={styles.segments} role="group" aria-label="颜色样式">
            {([false, true] as const).map(value => <Button key={String(value)} size="small" aria-pressed={gradient === value}
              appearance={gradient === value ? 'primary' : 'subtle'} onClick={() => {
                if (gradient !== value) change({ gradient: value });
              }}>{value ? '固定渐变' : '纯色'}</Button>)}
          </div>}
          {gradient && <div className={styles.gradient}>
            <div className={styles.colorPresets}>{gradientPresets.map(([name, colors]) => <div key={name}>{sample(name, colors)}</div>)}</div>
            <div className={styles.colorRamp} style={{ background: ramp(active.stops) }} />
            <div className={styles.colorPresets}>
              <div className={styles.swatches} role="group" aria-label="渐变色标">
                {active.stops.map((color, index) => <button type="button" key={index} title={color} aria-label={`色标 ${index + 1}`}
                  aria-pressed={index === stop} style={{ backgroundColor: color }} onClick={() => setStop(index)} />)}
              </div>
              <Button size="small" disabled={active.stops.length >= 5} onClick={() => {
                change({ stops: [...active.stops, '#82e5ff'] });
                setStop(active.stops.length);
              }}>＋ 加色</Button>
              <Button size="small" disabled={active.stops.length <= 2} onClick={() => {
                change({ stops: active.stops.filter((_, index) => index !== stop) });
                setStop(Math.max(0, stop - 1));
              }}>− 减色</Button>
            </div>
            <div className={styles.colorPresets}>
              <small>点选色标调色 · 箭头指向末色</small>
              <Button size="small" disabled={favorites.some(colors => String(colors) === String(active.stops))}
                onClick={() => saveFavorites([...favorites, [...active.stops]])}>收藏方案</Button>
            </div>
            <div className={styles.gradientDirection} title="0° 向上，90° 向右，180° 向下，270° 向左">
              <SceneMotionRange label="渐变方向" unit="°" min={0} max={360} inputMax={360} step={1}
                value={active.gradientAngle} onChange={gradientAngle => change({ gradientAngle })} />
              <span aria-hidden="true" style={{ transform: `rotate(${active.gradientAngle}deg)` }}>↑</span>
            </div>
            {favorites.length > 0 && <div className={styles.colorPresets}>
              {favorites.map((colors, index) => <div className={styles.colorFavorite} key={`${index}:${colors}`}>
                {sample(`收藏 ${index + 1}`, colors)}
                <Button size="small" appearance="subtle" aria-label={`移除收藏 ${index + 1}`}
                  onClick={() => saveFavorites(favorites.filter((_, i) => i !== index))}>×</Button>
              </div>)}
            </div>}
          </div>}
          {(draft.skinColor || draft.clothColor || draft.hairColor.mode === 'unsupported' || draft.irisColor.mode === 'unsupported') &&
            <small className={styles.colorNotice}>过渡时间由本句全部染色参数共用，包括未开放编辑的颜色。</small>}
          <SceneMotionRange label="过渡时间" unit="毫秒" min={0} max={5000} inputMax={50000} emptyValue={0} step={1}
            value={draft.colorDuration} onChange={colorDuration => setDraft({
              ...draft, colorDuration, durationEdited: Boolean(draft.durationEdited || colorDuration !== draft.colorDuration),
            })} />
          {active.mode !== 'unsupported' && !gradient && <div className={styles.swatches} role="group" aria-label="预设色">
            {swatches.map(color => <button key={color} type="button" title={color} aria-label={color}
              aria-pressed={active.mode === 'on' && active.color === color} style={{ backgroundColor: color }}
              onClick={() => pickerColor(color)} />)}
          </div>}
          {active.mode === 'on' && <div className={styles.colorPicker}>
            <ColorPicker key={gradient ? channel + stop : channel} color={gradient ? active.stops[stop] : active.color} alphaType="none"
              onChange={(_, color) => pickerColor(`#${color.hex}`)} />
          </div>}
          {notice && <small role="alert">{notice}</small>}
        </div>
        <footer className={styles.walkFooter}>
          <Button onClick={() => setDraft(null)}>取消</Button>
          <Button appearance="primary" onClick={() => {
            if (draft.hairColor.raw === undefined || draft.irisColor.raw === undefined || draft.durationEdited) {
              onSubmit(colorSentence(draft, file, sentence), true);
            }
            setDraft(null);
          }}>应用到本句</Button>
        </footer>
      </DialogSurface>
    </Dialog>}
  </>;
}
