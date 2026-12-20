import { Button } from '@fluentui/react-components';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { EditorPreviewClient } from '@/utils/editorPreviewClient';
import { windCommandType } from '@/webgalscript/commands';
import { SceneMotionRange } from '../components/SceneMotionRange';
import { getArgByKey } from '../utils/getArgByKey';
import {
  defaultHandheldConfig, defaultWindConfig, handheldPresets, readSceneMotionConfig, sceneMotionPreview,
  sceneMotionSentence, windPresets, windTargets,
} from '../utils/sceneMotionEditor';
import type { SceneMotionConfig, SceneMotionNumberKey } from '../utils/sceneMotionEditor';
import type { ISentenceEditorProps } from './index';
import styles from './sceneMotion.module.scss';

export default function SetSceneMotion({ sentence, onSubmit, targetPath, extraOptions, onDismiss }: ISentenceEditorProps & { onDismiss?: () => void }) {
  const isWind = sentence.command === windCommandType;
  const kind = isWind ? 'setWind' : 'setHandheld';
  const name = isWind ? '风场动效' : '晃动镜头';
  const defaults = isWind ? defaultWindConfig : defaultHandheldConfig;
  const presets = isWind ? windPresets : handheldPresets;
  const owner = useId();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<SceneMotionConfig>(defaults);
  const [advance, setAdvance] = useState(true);
  const [status, setStatus] = useState('');
  const [targets, setTargets] = useState<string[]>([]);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const { startLine } = sentence;
  const next = getArgByKey(sentence, 'next') === true;
  const saved = useMemo(() => {
    try { return readSceneMotionConfig(kind, sentence.content); }
    catch { return undefined; }
  }, [kind, sentence.content]);
  const savedConfig = saved ?? defaults;

  useEffect(() => {
    if (!open) return;
    EditorPreviewClient.sendSyncScene({
      scenePath: targetPath, lineNumber: startLine + 1, lineCommandString: 'wait:0;',
      force: true, settleMode: 'immediate', stopBeforeTarget: true,
    });
    let previous: ReturnType<typeof sceneMotionPreview>;
    let targetSignature = '';
    let tries = 0;
    const bind = () => {
      if (isWind) {
        const currentTargets = windTargets();
        const signature = JSON.stringify(currentTargets);
        if (signature !== targetSignature) {
          targetSignature = signature;
          setTargets(currentTargets);
        }
      }
      const current = sceneMotionPreview();
      if (++tries === 12 && !current) setStatus('请开启左侧预览，或使用含此功能的探索版 MyGO 工程');
      if (current === previous) return;
      previous?.clear(owner);
      previous = current;
      current?.set(owner, kind, draftRef.current);
      setStatus(current ? '左侧预览已联动' : '等待左侧预览');
    };
    bind();
    const timer = window.setInterval(bind, 250);
    return () => {
      window.clearInterval(timer);
      previous?.clear(owner);
    };
  }, [open, owner, startLine, targetPath, kind, isWind]);

  useEffect(() => {
    if (open) sceneMotionPreview()?.set(owner, kind, draft);
  }, [draft, kind, open, owner]);

  const cancel = () => {
    sceneMotionPreview()?.clear(owner);
    setOpen(false);
    onDismiss?.();
    EditorPreviewClient.sendSyncScene({
      scenePath: targetPath, lineNumber: startLine + 1,
      lineCommandString: sceneMotionSentence(kind, savedConfig, next, sentence),
      force: true, settleMode: 'immediate',
    });
  };
  const save = (config: SceneMotionConfig, goNext: boolean) => {
    const line = sceneMotionSentence(kind, config, goNext, sentence);
    onSubmit(line);
    EditorPreviewClient.sendSyncScene({
      scenePath: targetPath, lineNumber: startLine + 1, lineCommandString: line,
      force: true, settleMode: 'immediate',
    });
  };
  const presetConfig = (overrides: Partial<SceneMotionConfig>, base: SceneMotionConfig) => {
    if ('target' in base) return { ...defaultWindConfig, ...overrides, target: base.target, direction: base.direction };
    return { ...defaultHandheldConfig, ...overrides };
  };
  const openEditor = () => {
    setDraft({ ...savedConfig });
    setAdvance(next);
    setStatus('等待左侧预览');
    setOpen(true);
  };
  useEffect(() => {
    if (onDismiss) openEditor();
  }, []);

  const wind = 'target' in draft ? draft : undefined;
  const camera = 'horizontal' in draft ? draft : undefined;
  const setTarget = (target: string) => setDraft(current => 'target' in current ? { ...current, target } : current);
  const selectedTargets = wind?.target.split(/[,，]/).map(target => target.trim()).filter(Boolean) ?? [];
  const range = (key: SceneMotionNumberKey, value: number, label: string, min: number, max: number, step = 1, unit?: string) =>
    <SceneMotionRange key={key} label={label} unit={unit} min={min} max={max} inputMax={max * 10}
      step={step} value={value}
      onChange={value => setDraft(current => ({ ...current, [key]: value }))} />;
  const savedTarget = 'target' in savedConfig ? `${savedConfig.direction < 0 ? '向左' : '向右'} · ${savedConfig.target || '全部立绘'}` : '持续至关闭';

  return <div>
    {!onDismiss && <>
    <div className={styles.actions}>
      <Button appearance="primary" onClick={openEditor}>编辑{name}</Button>
      {presets.map(([label, preset]) =>
        <Button key={label} size="small" onClick={() => save(presetConfig(preset, savedConfig), next)}>{label}</Button>)}
      <Button size="small" onClick={() => save({ ...savedConfig, enabled: false }, next)}>关闭{name}</Button>
    </div>
    <small className={styles.summary}>{!saved ? '本句参数无效，编辑后可重新保存。'
      : savedConfig.enabled ? `强度 ${savedConfig.strength} · ${savedTarget}` : `关闭 · ${savedConfig.fade} 毫秒收稳`}</small>
    </>}
    {open && <section className={styles.handheld} role="dialog" aria-label={name}
      onKeyDown={event => { if (event.key === 'Escape') cancel(); }}>
      <strong>{name}</strong>
      <small className={styles.summary} role="status">{status} · 数值框可输入至滑块上限的 10 倍</small>
      <div className={styles.actions}>
        <Button size="small" aria-pressed={draft.enabled} appearance={draft.enabled ? 'primary' : 'secondary'}
          onClick={() => setDraft(current => ({ ...current, enabled: true }))}>开启</Button>
        <Button size="small" aria-pressed={!draft.enabled} appearance={draft.enabled ? 'secondary' : 'primary'}
          onClick={() => setDraft(current => ({ ...current, enabled: false }))}>关闭</Button>
      </div>
      {draft.enabled && <>
        <p>{wind ? '同一股风影响在场和后来入场的立绘。' : '从当前构图上叠加细微摇晃，换句和切景时延续。'}</p>
        <div className={styles.actions}>
          {presets.map(([label, preset]) =>
            <Button key={label} size="small" onClick={() => setDraft(current => presetConfig(preset, current))}>{label}</Button>)}
        </div>
        {range('strength', draft.strength, '强度', 0, 100)}
        {wind && <div className={styles.actions}>
          风向
          {([-1, 1] as const).map(direction => <Button key={direction} size="small"
            aria-pressed={wind.direction === direction} appearance={wind.direction === direction ? 'primary' : 'secondary'}
            onClick={() => setDraft(current => ({ ...current, direction }))}>{direction < 0 ? '向左吹' : '向右吹'}</Button>)}
        </div>}
        {range('period', draft.period, wind ? '阵风周期' : '摇晃周期', 0.5, 18, 0.1, '秒')}
        {wind && range('gust', wind.gust, '阵风起伏', 0, 100)}
        <details className={styles.adjustments}>
          <summary>{wind ? '精调材质与作用对象' : '精调方向与画面边缘'}</summary>
          {wind ? <>
            {range('hair', wind.hair, '头发', 0, 100)}
            {range('lift', wind.lift, '扬发', 0, 100)}
            {range('cloth', wind.cloth, '衣物', 0, 100)}
            {range('accessory', wind.accessory, '饰带与配件', 0, 100)}
            {range('flat', wind.flat, '平面图片轻摆', 0, 100)}
            <small>头发、衣物和配件分别控制模型可活动的部位。扩展数值会继续放大发梢或衣摆的位移。</small>
            <label className={styles.windTarget}>
              受风立绘 ID
              <input value={wind.target} placeholder="留空表示全部，多个 ID 用逗号分隔"
                onChange={event => setTarget(event.target.value)} />
            </label>
            {targets.length > 0 && <div className={styles.actions} role="group" aria-label="在场受风立绘">
              {targets.map(target => {
                const selected = selectedTargets.includes(target);
                return <Button key={target} size="small" aria-pressed={selected} appearance={selected ? 'primary' : 'secondary'}
                  onClick={() => setTarget((selected ? selectedTargets.filter(id => id !== target)
                    : [...selectedTargets, target]).join(','))}>{target}</Button>;
              })}
            </div>}
          </> : camera && <>
            {range('horizontal', camera.horizontal, '水平摇幅', 0, 100)}
            {range('vertical', camera.vertical, '垂直摇幅', 0, 100)}
            {range('roll', camera.roll, '倾斜幅度', 0, 100)}
            {range('cover', camera.cover, '边缘补偿', 0, 6, 0.1, '%')}
          </>}
        </details>
      </>}
      {range('fade', draft.fade, draft.enabled ? '渐入或调节时长' : '收稳时长', 0, 5000, 50, '毫秒')}
      <label><input type="checkbox" checked={advance} onChange={event => setAdvance(event.target.checked)} /> 立即执行下一句</label>
      <div className={`${styles.actions} ${styles.handheldFooter}`}>
        <Button size="small" onClick={() => sceneMotionPreview()?.set(owner, kind, draft, true)}>试看渐变</Button>
        <Button onClick={cancel}>取消</Button>
        <Button appearance="primary" onClick={() => {
          sceneMotionPreview()?.clear(owner);
          save(draft, advance);
          setOpen(false);
        }}>{onDismiss ? '插入风场动效' : '应用到本句'}</Button>
      </div>
    </section>}
    {extraOptions}
  </div>;
}
