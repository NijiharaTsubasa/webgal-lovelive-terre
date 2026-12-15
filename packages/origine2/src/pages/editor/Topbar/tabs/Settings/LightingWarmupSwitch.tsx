import { Switch } from '@fluentui/react-components';
import { useState } from 'react';
import { TabItem } from '@/pages/editor/Topbar/components/TabItem';
import useEditorStore from '@/store/useEditorStore';
import { eventBus } from '@/utils/eventBus';

export function LightingWarmupSwitch() {
  const game = useEditorStore.use.subPage();
  const [enabled, setEnabled] = useState(() => localStorage.getItem('bfxLightWarmup') === 'true');

  function change(value: boolean) {
    localStorage.setItem('bfxLightWarmup', String(value));
    setEnabled(value);
    const frame = document.getElementById('gamePreviewIframe') as HTMLIFrameElement | null;
    const root = new URL(`/games/${encodeURIComponent(game)}`, window.location.origin);
    const preview = frame?.src ? new URL(frame.src) : undefined;
    if (preview?.origin === root.origin && preview.pathname === root.pathname) {
      eventBus.emit('iframe:refresh-game', null);
    }
  }

  return <TabItem title="灯光预热">
    <Switch aria-label="灯光预热" checked={enabled} label={enabled ? '开启' : '关闭'}
      title="仅此浏览器。提前准备剧本用到的灯光，减少首次开灯卡顿。"
      onChange={(_, option) => change(option.checked)} />
  </TabItem>;
}
