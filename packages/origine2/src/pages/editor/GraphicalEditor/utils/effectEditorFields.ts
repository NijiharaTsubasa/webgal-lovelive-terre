import type {
  EffectConfig,
  EffectFields,
  EffectKey,
} from './useEffectEditorConfig';

function getValueByPath(obj: Record<string, any>, path: string) {
  let value = obj;
  for (const key of path.split('.')) {
    if (value === undefined || value === null) {
      return undefined;
    }
    value = value[key];
  }
  return value;
}

export function createEffectFieldsFromObject(
  effectObject: Record<string, any>,
  effectConfig: Record<EffectKey, EffectConfig>,
): EffectFields {
  const effectFields: EffectFields = {};
  for (const key of Object.keys(effectConfig) as EffectKey[]) {
    const value = getValueByPath(effectObject, effectConfig[key].path);
    effectFields[key] = typeof value === 'number' ? value : undefined;
  }
  return effectFields;
}

export function updateEffectObjectFromFields(
  original: Record<string, unknown>,
  fields: EffectFields,
  config: Record<EffectKey, EffectConfig>,
): Record<string, unknown> {
  const result = { ...original };
  for (const key of Object.keys(fields) as EffectKey[]) {
    const [property, axis] = config[key].path.split('.');
    const value = fields[key];
    if (!axis) {
      if (value === undefined) delete result[property];
      else result[property] = value;
      continue;
    }
    const originalVector = result[property];
    const vector = originalVector && typeof originalVector === 'object' && !Array.isArray(originalVector)
      ? { ...originalVector as Record<string, unknown> }
      : {};
    if (value === undefined) delete vector[axis];
    else vector[axis] = value;
    if (Object.keys(vector).length) result[property] = vector;
    else delete result[property];
  }
  return result;
}

export function mergeVisibleEffectFields(
  explicitFields: Partial<EffectFields>,
  baselineFields: Partial<EffectFields>,
): EffectFields {
  const result: EffectFields = { ...baselineFields };
  for (const key of Object.keys(explicitFields) as EffectKey[]) {
    const value = explicitFields[key];
    if (value !== undefined) {
      result[key] = value;
    }
  }
  return result;
}
