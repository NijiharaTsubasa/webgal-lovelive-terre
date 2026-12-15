import type { Container, DisplayObject, Renderer } from 'pixi.js';
import type { EffectFields, EffectKey } from './useEffectEditorConfig';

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

// 北风 1.2 立绘溶图。对预览中的背景和人物分别取样，只写入普通效果参数。
export function matchFigureTone(
  level: 1 | 2 | 3,
  key: string,
  file: string,
  fields: EffectFields,
  previous: EffectFields,
) {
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
    win.BeifengSceneMotionPreview?.figurePresent(key, file) === false
  )
    return { note: '请先在预览中显示背景和当前立绘' };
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
  if (!all || !near || !person) return { note: '请让当前立绘和背景在预览中重叠' };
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
  const next: EffectFields = { ...fields, ...adjusted };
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
  return { fields: next, added, note: level === 1 ? '已按当前背景调色，可继续微调' : notes.join('，') };
}
