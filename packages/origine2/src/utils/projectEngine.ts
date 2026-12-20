import { useEffect, useSyncExternalStore } from 'react';
import useEditorStore from '@/store/useEditorStore';
import { cameraCommandType, handheldCommandType, lightingCommandType, windCommandType } from '@/webgalscript/commands';

let project = '';
type ProjectEngine = 'lovelive' | 'beifeng' | 'other';
let engine: ProjectEngine | undefined;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
export const hasExtendedStageFeatures = () => project === useEditorStore.getState().subPage && (engine === 'lovelive' || engine === 'beifeng');
const canQuickEdit = () => project === useEditorStore.getState().subPage && (engine === 'other' || engine === 'lovelive');

export function useQuickFigureEditing() {
  return useSyncExternalStore(subscribe, canQuickEdit);
}

const isBeifeng = () => project === useEditorStore.getState().subPage && engine === 'beifeng';

export function useBeifengEngine() {
  return useSyncExternalStore(subscribe, isBeifeng);
}

// WebVideo+ uses the same active-project decision as Terre's native menus.
const stageCommandTypes = [cameraCommandType, handheldCommandType, windCommandType, lightingCommandType];
Object.assign(window, { WebGALProjectEngine: { subscribe, getSnapshot: hasExtendedStageFeatures, stageCommandTypes } });

function setEngine(game: string, next?: ProjectEngine) {
  if (project === game && engine === next) return;
  project = game;
  engine = next;
  listeners.forEach(listener => listener());
}

export function useLoadProjectEngine() {
  const game = useEditorStore.use.subPage();
  useEffect(() => {
    setEngine(game);
    if (!game) return;
    const controller = new AbortController();
    fetch(`/api/manageGame/projectEngine/${encodeURIComponent(game)}`, {
      cache: 'no-store',
      signal: controller.signal,
    }).then(response => response.ok ? response.json() : null).then(result => {
      if (!controller.signal.aborted && ['lovelive', 'beifeng', 'other'].includes(result?.engine)) {
        setEngine(game, result.engine);
      }
    }).catch(() => {});
    return () => {
      controller.abort();
      setEngine('');
    };
  }, [game]);
}

export function useExtendedStageFeatures() {
  return useSyncExternalStore(subscribe, hasExtendedStageFeatures);
}

export function isAvailableStageCommand(type: number, extended: boolean) {
  return extended || !stageCommandTypes.includes(type);
}
