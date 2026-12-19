import { useEffect, useSyncExternalStore } from 'react';
import useEditorStore from '@/store/useEditorStore';
import { cameraCommandType, handheldCommandType, lightingCommandType, windCommandType } from '@/webgalscript/commands';

let project = '';
type ProjectEngine = 'lovelive' | 'beifeng' | 'other';
let engine: ProjectEngine = 'other';
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
export const hasExtendedStageFeatures = () => project === useEditorStore.getState().subPage && engine !== 'other';
const isBeifeng = () => project === useEditorStore.getState().subPage && engine === 'beifeng';

export function useBeifengEngine() {
  return useSyncExternalStore(subscribe, isBeifeng);
}

// WebVideo+ uses the same active-project decision as Terre's native menus.
Object.assign(window, { WebGALProjectEngine: { subscribe, getSnapshot: hasExtendedStageFeatures } });

function setEngine(game: string, next: ProjectEngine) {
  if (project === game && engine === next) return;
  project = game;
  engine = next;
  listeners.forEach(listener => listener());
}

export function useLoadProjectEngine() {
  const game = useEditorStore.use.subPage();
  useEffect(() => {
    setEngine(game, 'other');
    if (!game) return;
    const controller = new AbortController();
    fetch(`/api/manageGame/projectEngine/${encodeURIComponent(game)}`, {
      cache: 'no-store',
      signal: controller.signal,
    }).then(response => response.ok ? response.json() : null).then(result => {
      if (!controller.signal.aborted) {
        setEngine(game, result?.engine === 'lovelive' || result?.engine === 'beifeng' ? result.engine : 'other');
      }
    }).catch(() => {});
    return () => {
      controller.abort();
      setEngine('', 'other');
    };
  }, [game]);
}

export function useExtendedStageFeatures() {
  return useSyncExternalStore(subscribe, hasExtendedStageFeatures);
}

export function isAvailableStageCommand(type: number, extended: boolean) {
  return extended || ![cameraCommandType, lightingCommandType, handheldCommandType, windCommandType].includes(type);
}
