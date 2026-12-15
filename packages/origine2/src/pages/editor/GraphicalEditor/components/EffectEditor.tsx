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
  updateEffectObjectFromFields,
} from '@/pages/editor/GraphicalEditor/utils/effectEditorFields';
import { rgbToColor } from '@/pages/editor/GraphicalEditor/utils/rgbToColor';
import WheelDropdown from './WheelDropdown';
import useEditorStore from '@/store/useEditorStore';
import { eventBus } from '@/utils/eventBus';
import { ISentence } from 'webgal-parser/src/interface/sceneInterface';
import { createPortal } from 'react-dom';
import TransformableBox from '@/pages/editor/TransformableBox/TransformableBox';
import { resolveTransformTarget } from '../../TransformableBox/referenceBoxGeometry';
import { matchFigureTone } from '../utils/matchFigureTone';
import { parseTransformObject } from '../utils/cinematicFilters';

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
  const readTransform = useCallback((json: string) => {
    try {
      return parseTransformObject(json);
    } catch (error) {
      logger.error('EffectEditor JSON.parse error', error);
      return {};
    }
  }, []);
  const [draft, setDraftState] = useState(() => readTransform(props.json));
  const [baseline, setBaselineState] = useState<Record<string, unknown>>({});
  const pendingFrame = useRef<number>();
  const live = useRef({
    draft, baseline, effectConfig,
    onUpdate: props.onUpdate, onChange: props.onChange,
  });
  Object.assign(live.current, {
    effectConfig, onUpdate: props.onUpdate, onChange: props.onChange,
  });

  const setDraft = useCallback((next: Record<string, unknown>) => {
    live.current.draft = next;
    setDraftState(next);
  }, []);
  useEffect(() => {
    setDraft(readTransform(props.json));
  }, [props.json, readTransform, setDraft]);

  const explicitFields = useMemo(() => createEffectFieldsFromObject(draft, effectConfig), [draft, effectConfig]);
  const visibleEffectFields = useMemo(() => mergeVisibleEffectFields(
    explicitFields,
    createEffectFieldsFromObject(baseline, effectConfig),
  ), [explicitFields, baseline, effectConfig]);
  const update = useCallback(() => {
    if (pendingFrame.current !== undefined) return;
    pendingFrame.current = window.requestAnimationFrame(() => {
      pendingFrame.current = undefined;
      const { draft, baseline, effectConfig: config, onUpdate } = live.current;
      const fields = mergeVisibleEffectFields(
        createEffectFieldsFromObject(draft, config),
        createEffectFieldsFromObject(baseline, config),
      );
      onUpdate?.({ ...baseline, ...updateEffectObjectFromFields(draft, fields, config) });
    });
  }, []);

  const changeFields = useCallback((fields: EffectFields) => {
    const current = live.current;
    setDraft(updateEffectObjectFromFields(current.draft, fields, current.effectConfig));
    update();
  }, [setDraft, update]);
  const updateField = useCallback((key: EffectKey, value: number | undefined) => {
    changeFields({ [key]: value });
  }, [changeFields]);

  const submit = useMemo(() => debounce(() => {
    const current = live.current;
    const serialized = JSON.stringify(current.draft);
    current.onChange(serialized === '{}' ? '' : serialized);
  }, 100), []);

  useEffect(() => () => {
    submit.flush();
    if (pendingFrame.current !== undefined) window.cancelAnimationFrame(pendingFrame.current);
    pendingFrame.current = undefined;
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
  const toneAuto = useRef<EffectFields>({});
  const matchTone = (level: 1 | 2 | 3) => {
    const key = resolveTransformTarget({ lineContent, lineSentence: props.sentence });
    if (!key) return;
    const fields = createEffectFieldsFromObject(live.current.draft, effectConfig);
    const result = matchFigureTone(level, key, props.sentence.content, fields, toneAuto.current);
    setToneNote(result.note);
    if (result.fields) {
      toneAuto.current = result.added;
      changeFields(result.fields);
      submit();
    }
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
            live.current.baseline = { ...transform };
            setBaselineState(live.current.baseline);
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
