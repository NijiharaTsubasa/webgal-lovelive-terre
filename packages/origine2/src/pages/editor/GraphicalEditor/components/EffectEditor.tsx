import React, { useState, useEffect, useMemo, useCallback, useRef, memo } from 'react';
import { ColorPicker, IColor } from '@fluentui/react';
import { Button, Checkbox, Input, Slider, Switch } from '@fluentui/react-components';
import { t } from '@lingui/macro';
import { debounce } from 'lodash';
import { logger } from '@/utils/logger';
import { OptionCategory } from '@/pages/editor/GraphicalEditor/components/OptionCategory';
import CommonOptions from '@/pages/editor/GraphicalEditor/components/CommonOption';
import styles from './effectEditor.module.scss';
import { useEffectEditorConfig } from '@/pages/editor/GraphicalEditor/utils/useEffectEditorConfig';
import type {
  EffectKey,
  EffectFields,
  EffectSliderConfig,
} from '@/pages/editor/GraphicalEditor/utils/useEffectEditorConfig';
import {
  createEffectFieldsFromObject,
  mergeVisibleEffectFields,
  createEffectObjectFromFields,
} from '@/pages/editor/GraphicalEditor/utils/effectEditorFields';
import { rgbToColor } from '@/pages/editor/GraphicalEditor/utils/rgbToColor';
import WheelDropdown from './WheelDropdown';
import useEditorStore from '@/store/useEditorStore';
import { eventBus } from '@/utils/eventBus';
import { ISentence } from 'webgal-parser/src/interface/sceneInterface';
import { createPortal } from 'react-dom';
import TransformableBox from '@/pages/editor/TransformableBox/TransformableBox';
import { resolveTransformTarget } from '../../TransformableBox/referenceBoxGeometry';
import { useValue } from '@/hooks/useValue';
import type { Container, DisplayObject, Renderer } from 'pixi.js';

interface TonePreview extends Window {
  PIXI: typeof import('pixi.js');
  PIXIapp?: {
    currentApp?: { renderer: Renderer };
    stageWidth: number;
    stageHeight: number;
    getStageObjByKey(key: string): { pixiContainer: Container } | undefined;
  };
  BeifengSceneMotionPreview?: { figurePresent(key: string, file: string): boolean };
}

/**
 * 效果输入框字段
 */
const EffectInputField = memo(
  (props: {
    effectFields: EffectFields;
    fieldKey: EffectKey;
    updateField: (key: EffectKey, value: number | undefined) => void;
    submit: () => void;
    slider?: EffectSliderConfig;
    update?: () => void;
  }) => {
    const { effectFields, fieldKey, submit, updateField, slider, update } = props;
    const { effectConfig } = useEffectEditorConfig();
    const val = effectFields[fieldKey];
    let [innerVal, setInnerVal] = useState((val ?? '').toString());
    useEffect(() => {
      setInnerVal((val ?? '').toString());
    }, [val]);
    const config = effectConfig[fieldKey];
    const handleChange = useCallback(
      (value: string) => {
        let newVal: number | undefined;
        setInnerVal((value ?? '').toString());
        if (value === '') {
          newVal = undefined;
        } else {
          const num = Number(value);
          if (!Number.isFinite(num)) return;
          newVal = num;
        }
        updateField(fieldKey, newVal);
      },
      [fieldKey, updateField],
    );
    const toFixedNumber = useCallback(
      (value: number | undefined) => {
        if (typeof value !== 'number') {
          return 0;
        } else {
          if (!slider?.toFixed) {
            return value;
          } else {
            return Number(value.toFixed(slider.toFixed));
          }
        }
      },
      [slider],
    );
    return (
      <CommonOptions title={config.label ?? fieldKey} key={fieldKey}>
        <Input
          style={{ width: '140px' }}
          value={innerVal}
          placeholder={config.placeholder}
          onChange={(_, data) => handleChange(data.value)}
          onBlur={submit}
          onKeyDown={(e) => e.key === 'Enter' && submit()}
        />
        {slider && (
          <Slider
            // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
            style={{ '--fui-Slider--steps-percent': '100.00%', width: '180px' } as React.CSSProperties}
            min={slider.min}
            max={slider.max}
            step={slider.toFixed ? Math.pow(10, -slider.toFixed) : 1}
            value={toFixedNumber(innerVal ? Number(innerVal) : slider.defaultValue)}
            onChange={(_, data) => {
              const num = typeof data.value === 'number' ? data.value : Number(data.value);
              handleChange(toFixedNumber(num).toString());
              update?.();
            }}
            onMouseUp={submit}
          />
        )}
      </CommonOptions>
    );
  },
);
/**
 * 效果复选框字段
 */
const EffectCheckboxField = memo(
  (props: {
    effectFields: EffectFields;
    fieldKey: EffectKey;
    updateField: (key: EffectKey, value: number | undefined) => void;
    submit: () => void;
  }) => {
    const { effectFields, fieldKey, updateField, submit } = props;
    const { effectConfig } = useEffectEditorConfig();
    const val = effectFields[fieldKey];
    const config = effectConfig[fieldKey];
    const handleChange = useCallback(
      (value: boolean | string) => {
        let newVal = value ? 1 : undefined;
        updateField(fieldKey, newVal);
        submit();
      },
      [fieldKey, updateField, submit],
    );
    return (
      <Checkbox
        key={fieldKey}
        label={config.label ?? fieldKey}
        checked={val === 1}
        onChange={(_, data) => handleChange(data.checked)}
      />
    );
  },
);
/**
 * 效果下拉菜单字段
 */
const EffectDropdownField = memo(
  (props: {
    effectFields: EffectFields;
    fieldKey: EffectKey;
    updateField: (key: EffectKey, value: number | undefined) => void;
    submit: () => void;
    options: Map<string, string>;
  }) => {
    const { effectFields, fieldKey, updateField, submit, options } = props;
    const { effectConfig } = useEffectEditorConfig();
    const val = effectFields[fieldKey];
    const config = effectConfig[fieldKey];
    const handleChange = useCallback(
      (value: string | undefined) => {
        let newVal: number | undefined;
        if (value === undefined || value === '') {
          newVal = undefined;
        } else {
          const num = Number(value);
          newVal = isNaN(num) ? undefined : num;
        }
        updateField(fieldKey, newVal);
        submit();
      },
      [fieldKey, updateField, submit],
    );
    return (
      <CommonOptions title={config.label ?? fieldKey} key={fieldKey}>
        <WheelDropdown options={options} value={(val ?? '').toString()} onValueChange={handleChange} />
      </CommonOptions>
    );
  },
);
/**
 * 通用效果字段
 */
const EffectField = memo(
  (props: {
    type?: string;
    effectFields: EffectFields;
    fieldKey: EffectKey;
    updateField: (key: EffectKey, value: number | undefined) => void;
    submit: () => void;
    options?: Map<string, string>;
    slider?: EffectSliderConfig;
    update?: () => void;
  }) => {
    const { type, effectFields, fieldKey, updateField, submit, options, slider } = props;
    switch (type) {
    case 'checkbox':
      return (
        <EffectCheckboxField
          key={fieldKey}
          fieldKey={fieldKey}
          effectFields={effectFields}
          updateField={updateField}
          submit={submit}
        />
      );
    case 'dropdown':
      return (
        <EffectDropdownField
          key={fieldKey}
          fieldKey={fieldKey}
          effectFields={effectFields}
          updateField={updateField}
          submit={submit}
          options={options!}
        />
      );
    default:
      return (
        <EffectInputField
          key={fieldKey}
          fieldKey={fieldKey}
          effectFields={effectFields}
          updateField={updateField}
          submit={submit}
          slider={slider}
          update={props.update}
        />
      );
    }
  },
);

/**
 * 效果编辑器
 */
export function EffectEditor(props: {
  json: string;
  onChange: (newJson: string) => void;
  onUpdate?: (transform: any) => void;
  sentence: ISentence;
  index: number;
  targetPath: string;
}) {
  const { effectConfig, fieldGroups } = useEffectEditorConfig();
  const readFields = useCallback((json: string) => {
    try {
      return createEffectFieldsFromObject(json ? JSON.parse(json) : {}, effectConfig);
    } catch (error) {
      logger.error('EffectEditor JSON.parse error', error);
      return {};
    }
  }, [effectConfig]);
  const fields = useValue<EffectFields>(readFields(props.json));
  const baseline = useValue<EffectFields>({});
  const explicitFields = fields.value;
  const visibleEffectFields = useMemo(() => mergeVisibleEffectFields(explicitFields, baseline.value),
    [explicitFields, baseline.value]);
  const live = useRef({ fields, baseline, effectConfig, props, frame: null as number | null, toneAuto: {} as EffectFields });
  Object.assign(live.current, { fields, baseline, effectConfig, props });
  useEffect(() => {
    fields.set(readFields(props.json));
  }, [props.json, readFields]);

  const update = useCallback(() => {
    if (live.current.frame !== null) return;
    live.current.frame = window.requestAnimationFrame(() => {
      live.current.frame = null;
      const latest = live.current;
      const visible = mergeVisibleEffectFields(latest.fields.value, latest.baseline.value);
      latest.props.onUpdate?.(createEffectObjectFromFields(visible, latest.effectConfig));
    });
  }, []);

  const changeFields = useCallback((changes: EffectFields) => {
    const current = live.current;
    current.fields.set({ ...current.fields.value, ...changes });
    update();
  }, [update]);
  const updateField = useCallback((key: EffectKey, value: number | undefined) => {
    changeFields({ [key]: value });
  }, [changeFields]);

  const submit = useMemo(() => debounce(() => {
    const current = live.current;
    const serialized = JSON.stringify(createEffectObjectFromFields(current.fields.value, current.effectConfig));
    current.props.onChange(serialized === '{}' ? '' : serialized);
  }, 100), []);

  useEffect(() => () => {
    submit.flush();
    if (live.current.frame !== null) window.cancelAnimationFrame(live.current.frame);
    live.current.frame = null;
  }, [submit]);

  const color = useMemo(
    () => rgbToColor(visibleEffectFields.colorRed, visibleEffectFields.colorGreen, visibleEffectFields.colorBlue),
    [visibleEffectFields.colorRed, visibleEffectFields.colorGreen, visibleEffectFields.colorBlue],
  );
  const bevelColor = useMemo(
    () => rgbToColor(visibleEffectFields.bevelRed, visibleEffectFields.bevelGreen, visibleEffectFields.bevelBlue),
    [visibleEffectFields.bevelRed, visibleEffectFields.bevelGreen, visibleEffectFields.bevelBlue],
  );
  const handleLocalColorChange = useCallback((_event: React.SyntheticEvent<HTMLElement>, next: IColor) => {
    changeFields({ colorRed: next.r, colorGreen: next.g, colorBlue: next.b });
  }, [changeFields]);
  const handleLocalBevelColorChange = useCallback((_event: React.SyntheticEvent<HTMLElement>, next: IColor) => {
    changeFields({ bevelRed: next.r, bevelGreen: next.g, bevelBlue: next.b });
  }, [changeFields]);
  const toggleOptions = useMemo(() => new Map<string, string>([
    ['', t`默认`], ['1', t`开启`], ['0', t`关闭`],
  ]), []);

  const isWindowAdjustment = useEditorStore.use.isWindowAdjustment();
  const updateIsWindowAdjustment = useEditorStore.use.updateIsWindowAdjustment();
  const [isDragSupported, setIsDragSupported] = useState(false);

  // 将 sentence 对象转换回原始命令行字符串
  const sentenceToRawLine = useCallback((sentence: ISentence): string => {
    let base = sentence.commandRaw;
    if (sentence.content) {
      base += ':' + sentence.content;
    }
    if (sentence.args && sentence.args.length > 0) {
      for (const arg of sentence.args) {
        let value = arg.value;
        if (typeof value === 'object') {
          value = JSON.stringify(value);
        }
        base += ` -${arg.key}=${value}`;
      }
    }
    return base;
  }, []);
  const lineContent = useMemo(() => sentenceToRawLine(props.sentence), [props.sentence, sentenceToRawLine]);
  // Preview stops after the command's last source line, including continuation lines.
  const previewLineNumber = Number.isInteger(props.sentence.endLine) ? props.sentence.endLine + 1 : props.index + 1;
  const transformableBoxKey = useMemo(
    () => [props.targetPath, props.index, lineContent, props.json].join('\n'),
    [props.targetPath, props.index, lineContent, props.json],
  );

  // 挂载时关闭拖拽框，卸载时也关闭
  useEffect(() => {
    updateIsWindowAdjustment(false);
    return () => {
      updateIsWindowAdjustment(false);
    };
  }, []);

  // 当 sentence 变化时，同步拖拽框状态
  useEffect(() => {
    if (lineContent.startsWith('changeFigure') || lineContent.startsWith('setTransform')) {
      eventBus.emit('editor:pixi-sync-command', {
        targetPath: props.targetPath,
        lineNumber: previewLineNumber,
        lineContent,
        lineSentence: props.sentence,
      });
    }
  }, [lineContent, props.sentence, previewLineNumber, props.targetPath]);
  // // 当立绘变换改变时，同步拖拽框与 input
  useEffect(() => {
    eventBus.emit('editor:sync-dragger', {
      x: explicitFields.x,
      y: explicitFields.y,
      scaleX: explicitFields.scaleX,
      scaleY: explicitFields.scaleY,
      rotation: explicitFields.rotation,
    });
  }, [
    explicitFields.x,
    explicitFields.y,
    explicitFields.scaleX,
    explicitFields.scaleY,
    explicitFields.rotation,
  ]);
  const [toneNote, setToneNote] = useState('');
  const matchTone = (level: 1 | 2 | 3) => {
    const key = resolveTransformTarget({ lineContent, lineSentence: props.sentence })!;
    const win = (document.getElementById('gamePreviewIframe') as HTMLIFrameElement | null)
      ?.contentWindow as TonePreview | null;
    const s = win?.PIXIapp,
      P = win?.PIXI,
      r = s?.currentApp?.renderer;
    const bg = s?.getStageObjByKey('bg-main')?.pixiContainer,
      fig = s?.getStageObjByKey(key)?.pixiContainer?.children[0];
    if (
      !s ||
      !r ||
      !P ||
      !bg?.children.length ||
      !fig ||
      win.BeifengSceneMotionPreview?.figurePresent(key, props.sentence.content) === false
    )
      return setToneNote('请先在预览中显示背景和当前立绘');
    const width = 192,
      height = Math.round((width * s.stageHeight) / s.stageWidth),
      tex = P.RenderTexture.create({ width, height }),
      transform = new P.Matrix().scale(width / s.stageWidth, height / s.stageHeight);
    const read = (obj: DisplayObject) => {
      r.render(obj, { renderTexture: tex, transform, skipUpdateTransform: true, clear: true });
      return r.extract.pixels(tex);
    };
    let back, actor;
    try {
      back = read(bg);
      actor = read(fig);
    } finally {
      r.renderTexture.bind();
      tex.destroy(true);
    }
    const measure = (pixels: ArrayLike<number>, mask?: ArrayLike<number>) => {
      let n = 0,
        R = 0,
        G = 0,
        B = 0,
        L = 0,
        L2 = 0,
        C = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 3] < 32 || (mask && mask[i + 3] < 32)) continue;
        const a = pixels[i] / 255,
          b = pixels[i + 1] / 255,
          c = pixels[i + 2] / 255,
          y = 0.2126 * a + 0.7152 * b + 0.0722 * c;
        n++;
        R += a;
        G += b;
        B += c;
        L += y;
        L2 += y * y;
        C += Math.max(a, b, c) - Math.min(a, b, c);
      }
      if (n) return [R / n, G / n, B / n, L / n, Math.sqrt(Math.max(0, L2 / n - (L / n) ** 2)), C / n];
    };
    const all = measure(back),
      near = measure(back, actor),
      person = measure(actor);
    if (!all || !near || !person) return setToneNote('请让当前立绘和背景在预览中重叠');
    const [red, green, blue, light, spread, chroma] = all.map((x, i) => 0.45 * x + 0.55 * near[i]),
      peak = Math.max(red, green, blue);
    const limit = (x: number, min: number, max: number) => +Math.max(min, Math.min(max, x)).toFixed(3),
      channel = (x: number) => Math.round(255 * Math.max(0.76, 1 - (0.48 * (peak - x)) / Math.max(0.42, peak)));

    const adjusted = {
      brightness: limit(1 + (light + 0.08 - person[3]) * 0.53, 0.68, 1.1),
      contrast: limit(1 + (spread - person[4]) * 0.4, 0.91, 1.07),
      saturation: limit(1 + (chroma - person[5]) * 0.4 + (light - 0.5) * 0.14, 0.8, 1.1),
      gamma: limit(1 + (light - 0.5) * 0.24, 0.89, 1.08),
      colorRed: channel(red),
      colorGreen: channel(green),
      colorBlue: channel(blue),
    };
    const previous = live.current.toneAuto;
    const next: EffectFields = { ...live.current.fields.value, ...adjusted };
    const added: EffectFields = {},
      notes = ['已调色'];
    let rim, glow;
    if (level > 1) {
      let x = 0,
        y = 0,
        n = 0,
        top = height,
        bottom = 0;
      for (let i = 0; i < actor.length; i += 4)
        if (actor[i + 3] >= 32) {
          const row = Math.floor(i / 4 / width);
          x += (i / 4) % width;
          y += row;
          n++;
          top = Math.min(top, row);
          bottom = Math.max(bottom, row);
        }
      x /= n;
      y /= n;
      const threshold = Math.max(0.44, light + 0.6 * spread),
        radius = height * 0.65;
      let dx = 0,
        dy = 0,
        total = 0,
        area = 0,
        R = 0,
        G = 0,
        B = 0;
      for (let i = 0; i < back.length; i += 4) {
        if (back[i + 3] < 32) continue;
        const u = ((i / 4) % width) - x,
          v = Math.floor(i / 4 / width) - y,
          d = Math.hypot(u, v);
        if (d < 1) continue;
        const a = back[i],
          b = back[i + 1],
          c = back[i + 2],
          l = (0.2126 * a + 0.7152 * b + 0.0722 * c) / 255;
        const weight = 1 / (1 + (d / radius) ** 2),
          w = weight * Math.max(0, l - threshold) ** 2 * (1 - (0.48 * v) / d);
        area += weight;
        total += w;
        dx += (u / d) * w;
        dy += (v / d) * w;
        R += a * w;
        G += b * w;
        B += c * w;
      }
      const coherence = total ? Math.hypot(dx, dy) / total : 0,
        power = total ? Math.min(1, Math.sqrt(total / area) * 9 * coherence) : 0;
      if (coherence > 0.2 && power > 0.08) {
        const angle = Math.round((Math.atan2(-dy, -dx) * 180) / Math.PI),
          size = ((bottom - top + 1) * s.stageHeight) / height;
        rim = {
          bevel: limit(0.09 + 0.62 * power, 0.12, 0.52),
          bevelThickness: Math.round(size * 0.009) || 1,
          bevelRotation: angle,
          bevelSoftness: limit(0.96 - 0.5 * coherence, 0.45, 0.85),
          bevelRed: Math.round(R / total),
          bevelGreen: Math.round(G / total),
          bevelBlue: Math.round(B / total),
        };
        if (level === 3 && power > 0.14 && (0.2126 * R + 0.7152 * G + 0.0722 * B) / total > 150) {
          const strength = limit(0.035 + 0.17 * power, 0.05, 0.13),
            gain = (adjusted.brightness * (1 + Math.min(adjusted.colorRed, adjusted.colorGreen, adjusted.colorBlue) / 255)) / 2;
          glow = {
            bloom: strength,
            bloomBrightness: limit(1 - strength * 0.2, 0.96, 1),
            bloomBlur: Math.round(size * 0.006) || 1,
            bloomThreshold: limit((person[3] + 0.55 * person[4]) * gain, 0.54, 0.88),
          };
        }
      }
    }
    const apply = (key: 'bevel' | 'bloom', label: string, enabled: boolean, values?: EffectFields) => {
      const keys = (Object.keys(next) as EffectKey[]).filter((k) => k.startsWith(key));
      if (
        keys.some((k) => next[k] !== previous[k]) ||
        (previous[key] === void 0 && ((fig.parent as Container & EffectFields)[key] ?? 0) > 0)
      ) {
        if (enabled) notes.push('保留原' + label);
        return;
      }
      for (const k of keys) next[k] = undefined;
      if (values) {
        Object.assign(next, values);
        Object.assign(added, values);
        notes.push('已加' + label);
      } else if (enabled) notes.push(key === 'bevel' ? '光向不明，未加倒角' : '未加泛光');
    };
    apply('bevel', '倒角', level > 1, rim);
    apply('bloom', '泛光', level === 3, glow);
    live.current.toneAuto = added;
    live.current.fields.set(next);
    update();
    submit();
    setToneNote(level === 1 ? '已按当前背景调色，可继续微调' : notes.join('，'));
  };
  const previewControl = document.getElementById('gamePreviewControl');
  return (
    <>
      <Switch
        checked={isWindowAdjustment}
        disabled={!isDragSupported}
        onChange={(_, checked) => {
          updateIsWindowAdjustment(checked.checked);
        }}
        label={t`拖拽调整变换（编辑时实时预览）`}
      />
      {previewControl && createPortal(
        <TransformableBox
          key={transformableBoxKey}
          parent={previewControl}
          sentenceInfo={{
            scenePath: props.targetPath,
            lineNumber: previewLineNumber,
            lineContent,
            lineSentence: props.sentence,
            transform: props.json,
          }}
          onSupportChange={(supported) => {
            setIsDragSupported(supported);
            if (!supported) updateIsWindowAdjustment(false);
          }}
          onDragging={(transform) => {
            const fields: EffectFields = {};
            if (Object.hasOwn(transform, 'position')) {
              fields.x = transform.position?.x;
              fields.y = transform.position?.y;
            }
            if (Object.hasOwn(transform, 'scale')) {
              fields.scaleX = transform.scale?.x;
              fields.scaleY = transform.scale?.y;
            }
            if (Object.hasOwn(transform, 'rotation')) {
              fields.rotation = transform.rotation;
            }
            changeFields(fields);
          }}
          onDragEnd={() => {
            submit();
          }}
          onBaselineChange={(transform) => {
            live.current.baseline.set(createEffectFieldsFromObject(transform ?? {}, effectConfig));
          }}
        />,
        previewControl,
      )}
      {fieldGroups.map((group, index) => (
        <OptionCategory key={index + 1} title={index === 2 && lineContent.startsWith('changeFigure:') && props.sentence.content !== 'none' ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {group.title}
            <Button type="button" size="small" appearance="primary" title="按当前背景重算立绘颜色，保留位置和缩放" onClick={() => matchTone(1)}>立绘溶图</Button>
            <Button type="button" size="small" title="调色并按来光方向添加轮廓光，保留手调倒角" onClick={() => matchTone(2)}>溶图二档（加倒角）</Button>
            <Button type="button" size="small" title="调色并按环境光添加倒角和泛光，保留手调效果" onClick={() => matchTone(3)}>溶图三档（加泛光）</Button>
            <small role="status" style={{ fontWeight: 400 }}>{toneNote || '根据预览背景自动调色'}</small>
          </div>
        ) : group.title}>
          {index === 2 || index === 4 ? ( // 有拾色器的组
            <>
              <ColorPicker
                color={index === 2 ? color : bevelColor}
                alphaType="none"
                onChange={index === 2 ? handleLocalColorChange : handleLocalBevelColorChange}
              />
              <div style={{ display: 'flex', flexDirection: 'column', alignSelf: 'stretch' }}>
                {group.keys.map((key) => (
                  <EffectField
                    type={effectConfig[key].type}
                    key={key}
                    fieldKey={key}
                    effectFields={visibleEffectFields}
                    updateField={updateField}
                    submit={submit}
                    slider={effectConfig[key].slider}
                    update={update}
                  />
                ))}
                <div style={{ flexGrow: 1 }} />
                <div style={{ color: 'var(--text-weak)' }}>{t`*设置拾色器后，点击此按钮以保存更改`}</div>
                <Button style={{ marginBottom: '14px' }} onClick={submit}>
                  {t`应用颜色变化`}
                </Button>
              </div>
            </>
          ) : index === 5 ? ( // 滤镜的组
            group.keys.map((key) => (
              <EffectField
                type={effectConfig[key].type}
                key={key}
                fieldKey={key}
                effectFields={visibleEffectFields}
                updateField={updateField}
                submit={submit}
                options={toggleOptions}
                slider={effectConfig[key].slider}
                update={update}
              />
            ))
          ) : (
            // 其他的组
            group.keys.map((key) => (
              <EffectField
                type={effectConfig[key].type}
                key={key}
                fieldKey={key}
                effectFields={visibleEffectFields}
                updateField={updateField}
                submit={submit}
                slider={effectConfig[key].slider}
                update={update}
              />
            ))
          )}
        </OptionCategory>
      ))}
    </>
  );
}
