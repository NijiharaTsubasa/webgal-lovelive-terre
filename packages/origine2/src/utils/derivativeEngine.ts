/**
 * 衍生版引擎的选择与版本比较。
 *
 * 0.2.0 起引擎目录名不再携带版本号（保证覆盖解压后路径稳定），
 * 因此真实版本以引擎自带的 webgal-engine.json 为准，不再从目录名推断。
 */

import type { DerivativeEngineInfoDto } from '@/api/Api';

export { type DerivativeEngineInfoDto };

const semverPattern =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([\da-zA-Z-]+(?:\.[\da-zA-Z-]+)*))?(?:\+[\da-zA-Z-]+(?:\.[\da-zA-Z-]+)*)?$/;

export const parseSemver = (value: string) => {
  const match = semverPattern.exec(value.trim());
  if (!match) return null;
  return { core: match.slice(1, 4).map(Number), pre: match[4]?.split('.') ?? [] };
};

/**
 * 按 semver 优先级比较两个版本号，返回 1 / 0 / -1。
 * 预发布版低于同版本号的正式版（0.2.0-rc < 0.2.0）。
 * 无法解析的版本号排在有版本号的之后；两者都无法解析时按字符串比较，保证排序稳定。
 */
export const compareSemver = (left: string, right: string): number => {
  const a = parseSemver(left);
  const b = parseSemver(right);
  if (!a || !b) {
    if (a) return 1;
    if (b) return -1;
    return left.localeCompare(right);
  }
  for (let i = 0; i < 3; i++) {
    if (a.core[i] !== b.core[i]) return a.core[i] > b.core[i] ? 1 : -1;
  }
  if (!a.pre.length || !b.pre.length) return Number(!a.pre.length) - Number(!b.pre.length);
  for (let i = 0; i < Math.max(a.pre.length, b.pre.length); i++) {
    if (a.pre[i] === undefined) return -1;
    if (b.pre[i] === undefined) return 1;
    if (a.pre[i] === b.pre[i]) continue;
    const aNumeric = /^\d+$/.test(a.pre[i]);
    const bNumeric = /^\d+$/.test(b.pre[i]);
    if (aNumeric && bNumeric) return Number(a.pre[i]) > Number(b.pre[i]) ? 1 : -1;
    if (aNumeric !== bNumeric) return aNumeric ? -1 : 1;
    return a.pre[i] > b.pre[i] ? 1 : -1;
  }
  return 0;
};

/**
 * 挑选应默认选中的引擎目录。
 *
 * 目录名已不再携带版本号，故按 webgal-engine.json 的真实版本排序：
 * 版本高者优先；同版本时优先目录名不携带版本后缀的滚动更新目录（如 `LoveLive`），
 * 其次按目录名排序，使结果稳定；完全无版本信息的目录排最后。
 */
export const pickNewestEngine = (engines: DerivativeEngineInfoDto[]): string => {
  if (!engines.length) throw new Error('没有可用的引擎目录');
  const hasVersionSuffix = (dir: string) => /(?:^|[\s_-])v?\d+\.\d+\.\d+/.test(dir);
  const ranked = [...engines].sort((a, b) => {
    const byVersion = compareSemver(a.version ?? '', b.version ?? '');
    if (byVersion !== 0) return -byVersion;
    const aSuffix = hasVersionSuffix(a.dir);
    const bSuffix = hasVersionSuffix(b.dir);
    if (aSuffix !== bSuffix) return aSuffix ? 1 : -1;
    return a.dir.localeCompare(b.dir);
  });
  return ranked[0].dir;
};

/**
 * 引擎属于哪个衍生版族，用于把 LoveLive 与 MyGO 分开。
 *
 * 以引擎 id 的命名空间为准（`webgal-lovelive.*` / `webgal-mygo.*`）；
 * 缺少 id 时才回落到目录名。
 */
export const engineFamily = (engine: DerivativeEngineInfoDto): 'lovelive' | 'mygo' | null => {
  const id = (engine.id ?? '').toLocaleLowerCase();
  if (/webgal-lovelive(?:[.\-_]|$)/.test(id)) return 'lovelive';
  if (/webgal-mygo(?:[.\-_]|$)/.test(id)) return 'mygo';
  const dir = engine.dir.toLocaleLowerCase();
  if (dir.includes('lovelive')) return 'lovelive';
  if (dir.includes('mygo')) return 'mygo';
  return null;
};

/** 下拉框展示文案：目录名后附真实版本号。 */
export const engineDisplayName = (engine: DerivativeEngineInfoDto): string =>
  engine.version ? `${engine.dir} (${engine.version})` : engine.dir;
