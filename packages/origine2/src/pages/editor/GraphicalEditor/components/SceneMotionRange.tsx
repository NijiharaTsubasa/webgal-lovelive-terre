import { useEffect, useId, useRef, useState } from 'react';
import styles from '../SentenceEditor/sceneMotion.module.scss';

interface SceneMotionRangeProps {
  label: string;
  unit?: string;
  value: number;
  min: number;
  max: number;
  inputMin?: number;
  inputMax: number;
  emptyValue?: number;
  step: number;
  onChange: (value: number) => void;
}

export function SceneMotionRange({
  label, unit, value, min, max, inputMin = min, inputMax, emptyValue = value, step, onChange,
}: SceneMotionRangeProps) {
  const id = useId();
  const [text, setText] = useState(String(value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(String(value));
  }, [value]);

  return <div className={styles.range}>
    <label htmlFor={id}>{label}{unit && <small>{unit}</small>}</label>
    <input id={id} type="range" min={min} max={max} step={step}
      value={Math.min(max, Math.max(min, value))}
      onChange={event => onChange(event.currentTarget.valueAsNumber)} />
    <input type="number" aria-label={label} min={inputMin} max={inputMax} step={step} value={text}
      onFocus={() => { focused.current = true; }}
      onChange={event => {
        const number = event.currentTarget.valueAsNumber;
        setText(event.currentTarget.value);
        if (Number.isFinite(number) && number >= inputMin && number <= inputMax) onChange(number);
      }}
      onBlur={event => {
        focused.current = false;
        const number = event.currentTarget.valueAsNumber;
        const next = Number.isFinite(number) ? Math.min(inputMax, Math.max(inputMin, number)) : emptyValue;
        setText(String(next));
        if (next !== value) onChange(next);
      }}
      onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }} />
  </div>;
}
