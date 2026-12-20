import type { FC } from 'react';
import type { ISentenceEditorProps } from './index';

declare const SetCamera: FC<ISentenceEditorProps>;
export default SetCamera;
export function initialCameraSentence(): string;
export declare const CameraNumber: FC<{
  label: string; value: number; min: number; max: number; step?: number; disabled?: boolean;
  onChange(value: number): void;
}>;
