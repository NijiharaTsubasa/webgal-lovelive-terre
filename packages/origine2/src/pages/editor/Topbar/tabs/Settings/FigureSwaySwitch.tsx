import { Switch } from '@fluentui/react-components';
import { useState } from 'react';
import useSWR from 'swr';
import { api } from '@/api';
import { WebgalParser } from '@/pages/editor/GraphicalEditor/parser';
import { TabItem } from '@/pages/editor/Topbar/components/TabItem';
import useEditorStore from '@/store/useEditorStore';
import { eventBus } from '@/utils/eventBus';

export function FigureSwaySwitch() {
  const game = useEditorStore.use.subPage();
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const read = async () => String((await api.manageGameControllerGetGameConfig(game)).data);
  const { data, error, mutate } = useSWR(game ? ['figure-sway', game] : null, async () => {
    const field = WebgalParser.parseConfig(await read()).findLast(item => item.command === 'Figure_Sway');
    return field?.args[0] === 'true';
  });

  async function save(enabled: boolean) {
    setSaving(true);
    setSaveFailed(false);
    try {
      const raw = await read();
      const field = /(^|(?<=[;\n]))([ \t]*Figure_Sway[ \t]*:)[^;\r\n]*;/g;
      const updated = raw.replace(field, (_match, _start, key: string) => `${key}${enabled};`);
      const newline = raw.includes('\r\n') ? '\r\n' : '\n';
      const newConfig = field.test(raw) ? updated
        : `${raw}${raw && !raw.endsWith('\n') ? newline : ''}Figure_Sway:${enabled};${newline}`;
      await api.manageGameControllerSetGameConfig({ gameName: game, newConfig });
      await mutate(enabled, false);
    } catch {
      setSaveFailed(true);
      setSaving(false);
      return;
    }

    const root = new URL(`/games/${encodeURIComponent(game)}`, window.location.origin);
    let refreshPreview = false;
    for (const frame of document.querySelectorAll<HTMLIFrameElement>('iframe[src]')) {
      const url = new URL(frame.src);
      if (url.origin !== root.origin || (url.pathname !== root.pathname && !url.pathname.startsWith(root.pathname + '/'))) continue;
      try {
        const runtime = frame.contentWindow as (Window & { __bfxFigureSway?: boolean }) | null;
        if (runtime) runtime.__bfxFigureSway = enabled;
      } catch {
        // A sandboxed frame will read the setting when it starts again.
      }
      if (frame.id === 'gamePreviewIframe' && url.pathname === root.pathname) refreshPreview = true;
    }
    if (refreshPreview) eventBus.emit('iframe:refresh-game', null);
    setSaving(false);
  }

  return <TabItem title="立绘摆动特性">
    <Switch aria-label="立绘摆动特性" checked={data === true} disabled={data === undefined || saving}
      label={saveFailed ? '保存失败' : error ? '读取失败' : data ? '开启' : '关闭'}
      onChange={(_, option) => { void save(option.checked); }} />
  </TabItem>;
}
