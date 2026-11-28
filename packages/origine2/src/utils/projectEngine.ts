import { useEffect, useSyncExternalStore } from 'react';
import useEditorStore from '@/store/useEditorStore';
import { cameraCommandType, handheldCommandType, lightingCommandType, windCommandType } from '@/webgalscript/commands';

let project = '';
let enabled = false;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
export const hasExtendedStageFeatures = () => project === useEditorStore.getState().subPage && enabled;

// WebVideo+ uses the same active-project decision as Terre's native menus.
Object.assign(window, { WebGALProjectEngine: { subscribe, getSnapshot: hasExtendedStageFeatures } });

function setEngine(game: string, available: boolean) {
  if (project === game && enabled === available) return;
  project = game;
  enabled = available;
  listeners.forEach(listener => listener());
}

export function useLoadProjectEngine() {
  const game = useEditorStore.use.subPage();
  useEffect(() => {
    setEngine(game, false);
    if (!game) return;
    const controller = new AbortController();
    fetch(`/api/manageGame/projectEngine/${encodeURIComponent(game)}`, {
      cache: 'no-store',
      signal: controller.signal,
    }).then(response => response.ok ? response.json() : null).then(result => {
      if (!controller.signal.aborted) {
        setEngine(game, result?.engine === 'lovelive' || result?.engine === 'beifeng');
      }
    }).catch(() => {});
    return () => {
      controller.abort();
      setEngine('', false);
    };
  }, [game]);
}

export function useExtendedStageFeatures() {
  return useSyncExternalStore(subscribe, hasExtendedStageFeatures);
}

export function isAvailableStageCommand(type: number, extended: boolean) {
  return extended || ![cameraCommandType, lightingCommandType, handheldCommandType, windCommandType].includes(type);
}
