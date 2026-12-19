import { ColorPicker } from '@fluentui/react';
import { Button, Dialog, DialogSurface } from '@fluentui/react-components';
import { useMemo, useState } from 'react';
import type { ISentenceEditorProps } from '../SentenceEditor';
import styles from '../SentenceEditor/sceneMotion.module.scss';
import { colorPreview, colorSentence, readColorDraft } from '../utils/sceneMotionEditor';
import type { ColorChannel, ColorDraft, FigureColorDraft } from '../utils/sceneMotionEditor';
import { useFigureMotionPreview } from '../utils/useFigureMotionPreview';
import CommonOptions from './CommonOption';
import { SceneMotionRange } from './SceneMotionRange';

const channels = [['hairColor', '头发与眉毛'], ['irisColor', '虹膜']] as const;
const modes = [['', '沿用'], ['on', '指定颜色'], ['off', '恢复原色']] as const;
const swatches = ['#493347', '#b87660', '#e8b552', '#68bb9c', '#599bd7', '#9788c8', '#eb90ac'];

export function FigureColorControl({
  sentence, targetPath, onSubmit, file,
}: Pick<ISentenceEditorProps, 'sentence' | 'targetPath' | 'onSubmit'> & { file: string }) {
  const [draft, setDraft] = useState<ColorDraft | null>(null);
  const [channel, setChannel] = useState<ColorChannel>('hairColor');
  const values = useMemo(() => draft && colorPreview(draft), [draft]);
  const { status, target } = useFigureMotionPreview(sentence, targetPath, file, values);
  const active = draft?.[channel];
  const change = (fields: Partial<FigureColorDraft>) =>
    setDraft(current => current && { ...current, [channel]: { ...current[channel], ...fields } });

  return <>
    <CommonOptions title="瞳色发色">
      <Button onClick={() => setDraft(readColorDraft(sentence))}>调节颜色</Button>
    </CommonOptions>
    {draft && active && <Dialog modalType="non-modal" open onOpenChange={(_, data) => { if (!data.open) setDraft(null); }}>
      <DialogSurface aria-label="瞳色发色" className={styles.walk}>
        <header className={styles.walkHeader}>
          <div><h2>瞳色发色</h2><small>立绘 · {target}</small></div>
          <span role="status" className={styles.status}>{status}</span>
        </header>
        <div className={styles.walkBody}>
          <div className={styles.segments} role="group" aria-label="调色部位">
            {channels.map(([key, label]) => <Button key={key} size="small" aria-pressed={channel === key}
              appearance={channel === key ? 'primary' : 'subtle'} onClick={() => setChannel(key)}>{label}</Button>)}
          </div>
          <section className={styles.walkSection}>
            <h3>{channel === 'hairColor' ? '发色' : '瞳色'}</h3>
            <div className={styles.segments} role="group" aria-label="颜色模式">
              {modes.map(([mode, label]) => <Button key={mode} size="small" aria-pressed={active.mode === mode}
                appearance={active.mode === mode ? 'primary' : 'subtle'} onClick={() => change({ mode })}>{label}</Button>)}
            </div>
          </section>
          <SceneMotionRange label="过渡时间" unit="毫秒" min={0} max={5000} inputMax={50000} emptyValue={0} step={1}
            value={draft.colorDuration} onChange={colorDuration => setDraft(current => current && { ...current, colorDuration })} />
          <div className={styles.swatches} role="group" aria-label="预设色">
            {swatches.map(color => <button key={color} type="button" title={color} aria-label={color}
              aria-pressed={active.mode === 'on' && active.color === color} style={{ backgroundColor: color }}
              onClick={() => change({ mode: 'on', color })} />)}
          </div>
          {active.mode === 'on' && <div className={styles.colorPicker}>
            <ColorPicker key={channel} color={active.color} alphaType="none"
              onChange={(_, color) => change({ color: `#${color.hex}` })} />
          </div>}
        </div>
        <footer className={styles.walkFooter}>
          <Button onClick={() => setDraft(null)}>取消</Button>
          <Button appearance="primary" onClick={() => {
            onSubmit(colorSentence(draft, file, sentence), true);
            setDraft(null);
          }}>应用到本句</Button>
        </footer>
      </DialogSurface>
    </Dialog>}
  </>;
}
