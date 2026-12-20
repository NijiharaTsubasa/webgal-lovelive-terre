import { useEffect, useState } from 'react';
import {
  Button, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle, Field, Input, Select, Textarea,
} from '@fluentui/react-components';
import { t } from '@lingui/macro';
import { createId } from '@/utils/createId';
import CommonOptions from './CommonOption';
import {
  cinematicFilterPresets, matchCinematicFilter, mergeCinematicFilter, parseFilterInput, parseTransformObject,
  pickCinematicFilter, projectFilterFile, projectFilterStore, loadProjectFilters, writeProjectFilters,
} from '../utils/cinematicFilters';
import type { CinematicFilterPreset, FilterCategory } from '../utils/cinematicFilters';

export function CinematicFilterControl({ value, category, targetPath, onChange }: {
  value: string;
  category: FilterCategory;
  targetPath: string;
  onChange: (transform: string) => void;
}) {
  // Scene editor paths are logical paths containing the literal project name.
  const project = /^\/?games\/([^/\\]+)\/game\/scene\//.exec(targetPath)?.[1] ?? '';
  // Terre's static file controller applies decodeURI after Express parses the route.
  const url = `/games/${encodeURIComponent(project.replaceAll('%', '%25'))}/game/${projectFilterFile}`;
  const [saved, setSaved] = useState<CinematicFilterPreset[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [readError, setReadError] = useState('');
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [presetCategory, setPresetCategory] = useState<FilterCategory>(category);
  const [editing, setEditing] = useState('');
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    let cancelled = false;
    setLoaded(false);
    setSaved([]);
    setError('');
    setReadError('');
    if (!project) return;
    const store = projectFilterStore(url);
    const listener = (items: CinematicFilterPreset[]) => { if (!cancelled) setSaved(items); };
    store.listeners.add(listener);
    loadProjectFilters(url).then(() => {
      if (!cancelled) setLoaded(true);
    }).catch(reason => { if (!cancelled) setReadError(reason.message); });
    return () => {
      cancelled = true;
      store.listeners.delete(listener);
    };
  }, [url, project, open]);
  const categories = { background: t`背景`, figure: t`立绘`, both: t`通用` };
  let currentFilter: ReturnType<typeof pickCinematicFilter> | undefined;
  try {
    currentFilter = pickCinematicFilter(parseTransformObject(value));
  } catch {
    // Keep the original command available for correction in the script editor.
  }
  const selected = matchCinematicFilter(value, [...cinematicFilterPresets, ...saved]);

  const readCurrent = () => {
    if (!currentFilter) {
      setError(t`当前效果参数无法解析，请先修正`);
      return;
    }
    setEditing('');
    setName('');
    setPresetCategory(category);
    setInput(Object.keys(currentFilter).length ? JSON.stringify(currentFilter, null, 2) : '');
    setError('');
  };

  const edit = (preset?: CinematicFilterPreset) => {
    setEditing(preset?.id ?? '');
    setName(preset?.name ?? '');
    setPresetCategory(preset?.category ?? category);
    setError('');
    setNotice('');
    setInput(preset ? JSON.stringify(preset.transform, null, 2) : '');
  };

  const save = async (action: 'new' | 'update' | 'delete') => {
    if (!canSave) return;
    setBusy(true);
    setError('');
    try {
      const label = name.trim();
      if (action !== 'delete' && !label) throw new Error(t`请填写预设名称`);
      const filter = action === 'delete' ? undefined : parseFilterInput(input);
      const id = action === 'new' ? `project-${createId()}` : editing;
      await writeProjectFilters(project, url, (latest) => {
        if (!filter) return latest.filter((preset) => preset.id !== id);
        if (latest.some((preset) => preset.name === label && preset.category === presetCategory && preset.id !== id)) {
          throw new Error(t`同一分类下已有这个名称，请改名或更新原预设`);
        }
        if (action === 'update' && !latest.some((preset) => preset.id === id)) {
          throw new Error(t`该预设已被删除，请重新选择`);
        }
        const preset = { id, name: label, category: presetCategory, transform: filter };
        return action === 'new' ? [...latest, preset] : latest.map((entry) => entry.id === id ? preset : entry);
      });
      if (action === 'delete') {
        edit();
        setNotice(t`已删除工程预设，已套用的句子参数保持原值`);
      } else {
        setEditing(id);
        setNotice(t`已保存到当前工程`);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  };

  const option = (preset: CinematicFilterPreset) =>
    <option key={preset.id} value={preset.id}>{preset.name} · {categories[preset.category]}</option>;
  const choice = (presets: CinematicFilterPreset[]) => presets.map(option);
  const group = (label: string, presets: CinematicFilterPreset[], category: FilterCategory) => {
    const entries = presets.filter((preset) => preset.category === category);
    return entries.length ? <optgroup label={label}>{choice(entries)}</optgroup> : null;
  };
  const canSave = Boolean(project) && loaded && !readError && !busy;
  const projectError = readError || (!project ? t`无法识别当前工程目录` : '');
  const changeOpen = (next: boolean) => {
    if (busy) return;
    if (!next) setError('');
    setOpen(next);
  };

  return <CommonOptions title={t`电影感滤镜`}>
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
      <Select
        aria-label={t`电影感滤镜`}
        title={category === 'both'
          ? t`默认/不填入时按 WebGAL 规则继承效果。套用预设会保留位置、缩放等变换。`
          : t`默认/不填入时沿用现有效果。调整已在场的同一资源时，请使用设置变换。`}
        value={selected}
        disabled={!currentFilter || busy}
        onChange={(_, { value: id }) => {
          const preset = [...cinematicFilterPresets, ...saved].find((entry) => entry.id === id);
          if (id && !preset) return;
          onChange(mergeCinematicFilter(value, preset?.transform ?? {}));
          setError('');
        }}
      >
        <option value="">{t`默认/不填入`}</option>
        {selected === '__custom' && <option value="__custom" disabled>{t`自定义（当前句子）`}</option>}
        {group(t`内置 · 背景`, cinematicFilterPresets, 'background')}
        {group(t`内置 · 立绘`, cinematicFilterPresets, 'figure')}
        {group(t`本工程 · 背景`, saved, 'background')}
        {group(t`本工程 · 立绘`, saved, 'figure')}
        {group(t`本工程 · 通用`, saved, 'both')}
      </Select>
      <Button onClick={() => {
        readCurrent();
        setNotice('');
        changeOpen(true);
      }}>{t`预设管理`}</Button>
    </div>
    {!open && projectError && <div role="alert">{projectError}</div>}
    <Dialog open={open} onOpenChange={(_, data) => changeOpen(data.open)}>
      <DialogSurface>
        <DialogBody>
          <DialogTitle>{t`电影感滤镜 · 本工程预设`}</DialogTitle>
          <DialogContent style={{ display: 'grid', gap: 8 }}>
            <p>{t`背景和立绘都能调用全部预设。套用预设会保留位置、缩放等变换。`}</p>
            <Field label={t`编辑项目预设`}>
              <Select disabled={busy} value={editing} onChange={(_, { value: id }) => edit(saved.find((preset) => preset.id === id))}>
                <option value="">{t`新建预设`}</option>
                {choice(saved)}
              </Select>
            </Field>
            <Field label={t`预设名称`}>
              <Input value={name} maxLength={80} disabled={busy} placeholder={t`例如：我的暖色夜景`}
                onChange={(_, data) => setName(data.value)} />
            </Field>
            <Field label={t`分类（仅作标注）`}>
              <Select value={presetCategory} disabled={busy} onChange={(_, data) => setPresetCategory(data.value as FilterCategory)}>
                <option value="background">{categories.background}</option>
                <option value="figure">{categories.figure}</option>
                <option value="both">{categories.both}</option>
              </Select>
            </Field>
            <Button disabled={busy} onClick={readCurrent}>{t`读取当前句子滤镜`}</Button>
            <Field label={t`滤镜参数`}>
              <Textarea rows={7} value={input} disabled={busy} spellCheck={false}
                placeholder={t`粘贴 JSON、setTransform 代码或 -transform={…}`}
                onChange={(_, data) => setInput(data.value)} />
            </Field>
            <p>{t`可先在效果编辑器里调好效果，再读取当前句子滤镜保存。`}</p>
            {(error || projectError) && <div role="alert">{error || projectError}</div>}
            {notice && <div role="status">{notice}</div>}
          </DialogContent>
          <DialogActions>
            <Button disabled={busy} onClick={() => changeOpen(false)}>{t`关闭`}</Button>
            {editing && <Button disabled={!canSave} onClick={() => void save('delete')}>{t`删除预设`}</Button>}
            {editing && <Button disabled={!canSave} onClick={() => void save('update')}>{t`更新预设`}</Button>}
            <Button appearance="primary" disabled={!canSave} onClick={() => void save('new')}>{busy ? t`保存中…` : t`保存为新预设`}</Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  </CommonOptions>;
}
