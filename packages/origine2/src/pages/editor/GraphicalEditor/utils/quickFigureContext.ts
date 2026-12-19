import { PeoplePlus, PeopleMinus, Exchange } from '@icon-park/react';
import { createContext, createElement } from 'react';
import type { QuickFigure } from './quickFigureState';

export const quickTitles = { enter: '角色入场', action: '切换动作', exit: '角色离场' };
export type QuickEntry = keyof typeof quickTitles;
export type QuickMode = QuickEntry | 'full';
export const quickEntries = Object.keys(quickTitles) as QuickEntry[];

export function figureShortcuts(onChoose: (mode: QuickEntry) => void) {
  const icons = { enter: PeoplePlus, exit: PeopleMinus, action: Exchange };
  const tips = { enter: '选择文件并设置初始站位', action: '更换动作、表情、服装或位置', exit: '让在场角色退场' };
  return quickEntries.map(mode => {
    const Icon = icons[mode];
    return {
      type: mode,
      title: () => quickTitles[mode],
      descText: () => tips[mode],
      icon: createElement(Icon, { theme: 'multi-color', size: 24 }),
      onClick: () => onChoose(mode),
    };
  });
}

export interface FigureContext {
  mode: QuickMode;
  figures: ReadonlyMap<string, QuickFigure>;
  expand: () => void;
  wind: (id: string) => void;
}

export const QuickFigureContext = createContext<FigureContext | null>(null);
