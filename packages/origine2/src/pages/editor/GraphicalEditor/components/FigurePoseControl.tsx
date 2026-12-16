import { Button, Switch } from '@fluentui/react-components';
import { useEffect, useId, useRef, useState } from 'react';
import { EditorPreviewClient } from '@/utils/editorPreviewClient';
import type { ISentenceEditorProps } from '../SentenceEditor';
import { getArgByKey } from '../utils/getArgByKey';
import { poseGroups, poseParameterLabel, posePartTitle, poseSentence, readPose } from '../utils/figurePose';
import type { FigurePose, PoseModelData, PoseOffset, PosePart } from '../utils/figurePose';
import { sceneMotionFigureTarget, sceneMotionPreview } from '../utils/sceneMotionEditor';
import { OptionCategory } from './OptionCategory';
import styles from './figurePose.module.scss';

const poseTitle = 'Live2D自定义姿势';
const allParameters = '全部参数';
const partOffsets = '部件位移';

interface PoseRowProps {
  label: string;
  hint: string;
  min: number;
  max: number;
  step: number;
  value: number;
  changed: boolean;
  onChange: (value: number) => void;
  onReset: () => void;
}

function PoseRow({ label, hint, min, max, step, value, changed, onChange, onReset }: PoseRowProps) {
  const [text, setText] = useState(String(value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(String(value));
  }, [value]);

  return <div className={styles.row}>
    <span title={hint} className={changed ? styles.changed : undefined}>{label}</span>
    <input type="range" aria-label={label + '滑块'} min={min} max={max} step={step} value={value}
      onChange={event => onChange(event.currentTarget.valueAsNumber)} />
    <input type="number" aria-label={label} min={min} max={max} step={step} value={text}
      onFocus={() => { focused.current = true; }}
      onChange={event => {
        setText(event.currentTarget.value);
        const number = event.currentTarget.valueAsNumber;
        if (Number.isFinite(number) && number >= min && number <= max) onChange(number);
      }}
      onBlur={event => {
        focused.current = false;
        const number = event.currentTarget.valueAsNumber;
        const next = Number.isFinite(number) ? Math.max(min, Math.min(max, number)) : value;
        setText(String(next));
        if (next !== value) onChange(next);
      }}
      onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }} />
    <Button appearance="subtle" size="small" title={'恢复 ' + label} aria-label={'恢复 ' + label}
      disabled={!changed} onClick={onReset}>↺</Button>
  </div>;
}

export function FigurePoseControl({
  sentence, targetPath, onSubmit, file, gltf,
}: Pick<ISentenceEditorProps, 'sentence' | 'targetPath' | 'onSubmit'> & { file: string; gltf: boolean }) {
  const owner = useId();
  const target = sceneMotionFigureTarget(sentence);
  const { startLine, endLine } = sentence;
  const raw = getArgByKey(sentence, 'bfxPose');
  const motion = getArgByKey(sentence, 'motion');
  const [rig, setRig] = useState<PoseModelData | null>(null);
  const [draft, setDraft] = useState(() => readPose(raw));
  const [tab, setTab] = useState<string>('左臂');
  const [query, setQuery] = useState('');
  const [partId, setPartId] = useState('');
  const [edited, setEdited] = useState(false);
  const count = Object.keys(draft.p).length + Object.keys(draft.d).length;

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let tries = 0;
    let bound = sceneMotionPreview();
    setRig(null);
    const load = () => {
      const preview = sceneMotionPreview();
      if (preview !== bound) {
        bound?.clear(owner);
        bound = preview;
      }
      const data = preview?.figurePresent(target, file) && preview.poseData?.(target);
      if (data) {
        setRig(data);
        return;
      }
      if (!tries) EditorPreviewClient.sendSyncScene({
        scenePath: targetPath, lineNumber: endLine + 1, lineCommandString: 'changeFigure:',
        force: true, settleMode: 'immediate',
      });
      if (++tries < 60) timer = setTimeout(load, 160);
    };
    load();
    return () => {
      clearTimeout(timer);
      bound?.clear(owner);
      sceneMotionPreview()?.clear(owner);
    };
  }, [owner, target, file, targetPath, endLine, motion]);

  useEffect(() => {
    setDraft(readPose(raw));
    setEdited(false);
  }, [raw, target, file]);

  useEffect(() => {
    if (!edited || !rig) return;
    const frame = requestAnimationFrame(() => {
      sceneMotionPreview()?.figure(owner, target, startLine, {
        bfxPose: { to: count ? { ...draft, ms: 0 } : draft },
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [count, draft, edited, owner, rig, startLine, target]);

  if (!rig) return <OptionCategory title={poseTitle} column>
    <small>正在读取 {target} 的参数。请在左侧预览此句。</small>
  </OptionCategory>;

  const update = (fields: Partial<FigurePose>) => {
    setDraft(current => ({ ...current, ...fields }));
    setEdited(true);
  };
  const apply = () => {
    onSubmit(poseSentence(sentence, file, draft), true);
    setEdited(false);
    sceneMotionPreview()?.clear(owner);
  };
  const cancel = () => {
    setDraft(readPose(raw));
    setEdited(false);
    sceneMotionPreview()?.clear(owner);
  };

  const term = query.trim().toLowerCase();
  const matches = (part: PosePart) => (posePartTitle(part) + ' ' + (poseParameterLabel(part.id)?.[1] ?? ''))
    .toLowerCase().includes(term);
  const parameters = rig.params.filter(parameter => parameter.min < parameter.max);
  const parameterIds = new Set(parameters.map(parameter => parameter.id));
  const groups = poseGroups.filter(group => parameters.some(parameter => poseParameterLabel(parameter.id)?.[0] === group));
  const tabs = [...groups, allParameters, ...(!gltf && rig.parts.length ? [partOffsets] : [])];
  const mode = tabs.includes(tab) ? tab : tabs[0];
  const moving = mode === partOffsets;
  const limb = /左脚|右脚|左腕|右腕|leg|arm|手|足/i;
  const parts = moving ? rig.parts.filter(matches)
    .sort((a, b) => Number(limb.test(posePartTitle(b))) - Number(limb.test(posePartTitle(a)))) : [];
  const selected = parts.find(part => part.id === partId) ?? parts[0];
  const offset: PoseOffset = draft.d[selected?.id] ?? [0, 0, true];
  const setOffset = (index: 0 | 1 | 2, value: number | boolean) => {
    if (!selected) return;
    const next: PoseOffset = [...offset];
    if (index === 2) next[index] = Boolean(value);
    else next[index] = Number(value);
    const d = { ...draft.d };
    if (next[0] || next[1] || index === 2) d[selected.id] = next;
    else delete d[selected.id];
    update({ d });
  };
  const parameterRows = parameters.filter(parameter => {
    if (mode === allParameters) return matches(parameter);
    if (/^ParamArm[LR]02$/.test(parameter.id) && parameterIds.has('p' + parameter.id.slice(1))) return false;
    return poseParameterLabel(parameter.id)?.[0] === mode;
  });

  return <OptionCategory title={poseTitle} column>
    <div className={styles.panel}>
      {gltf && <small>姿势仅在播放 Live2D 动作或静止时生效。原生 3D 动作（含默认动作）不受影响。</small>}
      <div className={styles.tabs} role="group" aria-label="姿势参数分类">
        {tabs.map(group => <Button key={group} size="small" appearance={mode === group ? 'primary' : 'subtle'}
          aria-pressed={mode === group} onClick={() => { setTab(group); setQuery(''); }}>{group}</Button>)}
      </div>
      {(moving || mode === allParameters) && <input className={styles.search} aria-label="搜索模型原名或 ID"
        placeholder="搜索模型原名或 ID" value={query} onChange={event => setQuery(event.currentTarget.value)} />}
      <div className={styles.controls}>
        {moving ? <>
          <select aria-label="模型部件" className={styles.parts} value={selected?.id ?? ''}
            onChange={event => setPartId(event.currentTarget.value)}>
            {parts.map(part => <option key={part.id} value={part.id}>{posePartTitle(part)}</option>)}
          </select>
          {selected && <>
            {(['横向位移 %', '纵向位移 %'] as const).map((label, index) => {
              const axis = index as 0 | 1;
              return <PoseRow key={selected.id + label} label={label} hint="相对模型画布高度，右、下为正"
                min={-15} max={15} step={0.1} value={offset[axis]} changed={Boolean(offset[axis])}
                onChange={value => setOffset(axis, value)} onReset={() => setOffset(axis, 0)} />;
            })}
            <Switch label="固定上端，适合手臂和腿" checked={offset[2]}
              onChange={(_, data) => setOffset(2, data.checked)} />
            <small>位移按模型高度计算。想整体平移部件，可关闭固定上端。</small>
          </>}
        </> : parameterRows.map(parameter => {
          const { id, min, max, value } = parameter;
          const title = posePartTitle(parameter);
          const label = mode === allParameters ? title : poseParameterLabel(id)?.[1] ?? title;
          const step = Number(Math.min(0.1, (max - min) / 200).toPrecision(2));
          const set = (number?: number) => {
            const p = { ...draft.p };
            if (number === undefined) delete p[id];
            else p[id] = number;
            update({ p });
          };
          return <PoseRow key={id} label={label} hint={title + '  ' + min + ' ～ ' + max}
            min={min} max={max} step={step} value={draft.p[id] ?? Number(value.toFixed(4))}
            changed={Object.hasOwn(draft.p, id)} onChange={set} onReset={() => set()} />;
        })}
        {!moving && !parameters.length && <small>当前模型和动作没有可编辑的 Live2D 参数。</small>}
      </div>
      <PoseRow label="过渡时间（毫秒）" hint="从原动作或上一姿势过渡"
        min={0} max={5000} step={10} value={draft.ms} changed={Boolean(draft.ms)}
        onChange={ms => update({ ms })} onReset={() => update({ ms: 0 })} />
      <div className={styles.footer}>
        <small>{!count && (edited || raw)
          ? draft.ms ? '跟随原动作 · ' + draft.ms + ' 毫秒' : '立即跟随原动作'
          : '只改变已调项 · ' + count + ' 项'}</small>
        <Button size="small" onClick={() => update({ p: {}, d: {}, ms: 600 })}>跟随原动作</Button>
        <Button size="small" disabled={!edited} onClick={cancel}>取消试调</Button>
        <Button size="small" appearance="primary" disabled={!edited} onClick={apply}>应用姿势到本句</Button>
      </div>
    </div>
  </OptionCategory>;
}

