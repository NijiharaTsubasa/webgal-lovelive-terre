import { Button, Dialog, DialogSurface, Switch } from '@fluentui/react-components';
import { useMemo, useState } from 'react';
import { getArgByKey } from '../utils/getArgByKey';
import { readWalkDraft, walkPresets, walkPreview, walkSentence } from '../utils/sceneMotionEditor';
import { useFigureMotionPreview } from '../utils/useFigureMotionPreview';
import { FigureColorControl } from './FigureColorControl';
import { colorPreview } from '../utils/sceneMotionEditor';
import type { ColorDraft, WalkDraft } from '../utils/sceneMotionEditor';
import type { ISentenceEditorProps } from '../SentenceEditor';
import CommonOptions from './CommonOption';
import { SceneMotionRange } from './SceneMotionRange';
import styles from '../SentenceEditor/sceneMotion.module.scss';

const modes = [['', '沿用'], ['on', '开启'], ['off', '停止']] as const;

export function FigureMotionControls({
  sentence, targetPath, onSubmit, file, supportsColor, children,
}: Pick<ISentenceEditorProps, 'sentence' | 'targetPath' | 'onSubmit'> & {
  file: string; supportsColor: boolean; children: React.ReactNode;
}) {
  const raw = String(getArgByKey(sentence, 'walk'));
  const [current, setDraft] = useState<WalkDraft | ColorDraft | null>(null);
  const draft = current && 'mode' in current ? current : null;
  const color = current && 'hairColor' in current ? current : null;
  const values = useMemo(() => draft ? { bfxWalk: walkPreview(draft) } : color && colorPreview(color), [draft, color]);
  const { status, target } = useFigureMotionPreview(sentence, targetPath, file, values, Boolean(draft));

  const change = (fields: Partial<WalkDraft>) => setDraft(old =>
    old && 'mode' in old ? { ...old, ...fields, legacy: false } : old);
  const range = (
    key: 'side' | 'dy' | 'rate' | 'x' | 'y', label: string, unit: string,
    min: number, max: number, inputMin: number, inputMax: number,
  ) => draft && <SceneMotionRange label={label} unit={unit} value={draft[key]} min={min} max={max}
    inputMin={inputMin} inputMax={inputMax} step={0.1} onChange={value => change({ [key]: value })} />;

  return <>
    <CommonOptions title="走路起伏">
      <Button onClick={() => setDraft(readWalkDraft(raw))}>
        {raw === 'off' ? '本句停止' : raw && raw !== 'inherit' ? '编辑步态' : '设置起伏'}
      </Button>
    </CommonOptions>
    {draft && <Dialog modalType="non-modal" open onOpenChange={(_, data) => { if (!data.open) setDraft(null); }}>
      <DialogSurface aria-label="走路起伏" className={styles.walk}>
        <header className={styles.walkHeader}>
          <div><h2>走路起伏</h2><small>立绘 · {target}</small></div>
          <span role="status" className={styles.status}>{status}</span>
        </header>
        <div className={styles.walkBody}>
          <div className={styles.segments}>
            {modes.map(([mode, label]) => <Button key={mode} type="button" size="small"
              appearance={draft.mode === mode ? 'primary' : 'subtle'} aria-pressed={draft.mode === mode}
              onClick={() => change({ mode })}>{label}</Button>)}
          </div>
          <section className={styles.walkSection}>
            <h3>步态预设</h3>
            <div className={styles.actions}>
              {walkPresets.map(([label, side, dy, rate]) => {
                const selected = draft.mode === 'on' && !draft.legacy && !draft.scale &&
                  side === draft.side && dy === draft.dy && rate === draft.rate;
                return <Button key={label} size="small" appearance={selected ? 'primary' : 'secondary'}
                  aria-pressed={selected} onClick={() => change({ mode: 'on', side, dy, rate, scale: false, x: 0, y: 0 })}>{label}</Button>;
              })}
            </div>
          </section>
          {draft.mode === 'on' && <>
            <section className={styles.walkSection}>
              <h3>步伐位移</h3>
              {range('side', 'X 位移', 'px', -100, 100, -1000, 1000)}
              {range('dy', 'Y 位移', 'px', -100, 100, -1000, 1000)}
              {range('rate', '步频', '步/秒', 0.1, 12, 0.1, 120)}
              <small>X 每步左右交替，Y 负值向上。数值框可输入至滑块范围的 10 倍。</small>
            </section>
            <section className={styles.walkSection}>
              <h3>随步伐缩放</h3>
              <Switch label="启用 XY 缩放" checked={draft.scale} onChange={(_, data) => change({ scale: data.checked })} />
              {draft.scale && <>
                {range('x', 'X 缩放', '%', -50, 100, -99.9, 1000)}
                {range('y', 'Y 缩放', '%', -50, 100, -99.9, 1000)}
              </>}
            </section>
          </>}
        </div>
        <footer className={styles.walkFooter}>
          <Button onClick={() => setDraft(null)}>取消</Button>
          <Button appearance="primary" onClick={() => {
            onSubmit(walkSentence(draft, file, sentence), true);
            setDraft(null);
          }}>应用到本句</Button>
        </footer>
      </DialogSurface>
    </Dialog>}
    {children}
    {supportsColor && <FigureColorControl sentence={sentence} onSubmit={onSubmit} file={file}
      draft={color} setDraft={setDraft} status={status} target={target} />}
  </>;
}
