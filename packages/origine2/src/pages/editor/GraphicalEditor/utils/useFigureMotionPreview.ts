import { useEffect, useId, useRef, useState } from 'react';
import { EditorPreviewClient } from '@/utils/editorPreviewClient';
import type { ISentenceEditorProps } from '../SentenceEditor';
import { sceneMotionFigureTarget, sceneMotionPreview } from './sceneMotionEditor';

type FigurePreview = NonNullable<ReturnType<typeof sceneMotionPreview>>;
type FigurePreviewValues = Parameters<FigurePreview['figure']>[3];

export function useFigureMotionPreview(
  sentence: ISentenceEditorProps['sentence'], targetPath: string, file: string, values: FigurePreviewValues | null, walking: boolean,
) {
  const owner = useId();
  const target = sceneMotionFigureTarget(sentence);
  const { startLine, endLine } = sentence;
  const [status, setStatus] = useState('等待左侧预览');
  const latest = useRef(values);
  latest.current = values;
  const open = values !== null;

  useEffect(() => {
    if (!open) return;
    let bound: FigurePreview | undefined;
    const bind = () => {
      const current = sceneMotionPreview();
      if (current !== bound) {
        bound?.clear(owner);
        bound = current;
        if (current && latest.current) {
          current.figure(owner, target, startLine, latest.current);
          if (!current.figurePresent(target, file)) {
            EditorPreviewClient.sendSyncScene({
              scenePath: targetPath, lineNumber: endLine + 1, lineCommandString: 'changeFigure:',
              force: true, settleMode: 'immediate',
            });
          }
        }
      }
      setStatus(!current ? '等待左侧预览' : current.figurePresent(target, file) ? '左侧实时预览' : '等待立绘入场');
    };
    bind();
    const timer = window.setInterval(bind, 120);
    return () => {
      window.clearInterval(timer);
      bound?.clear(owner);
    };
  }, [open, walking, owner, target, file, targetPath, startLine, endLine]);

  useEffect(() => {
    if (!values) return;
    const frame = requestAnimationFrame(() => sceneMotionPreview()?.figure(owner, target, startLine, values));
    return () => cancelAnimationFrame(frame);
  }, [values, owner, target, startLine]);

  return { status, target };
}
