import assert from 'node:assert/strict';
import test from 'node:test';
import {
  compareSemver,
  engineDisplayName,
  engineFamily,
  parseSemver,
  pickNewestEngine,
} from '../src/utils/derivativeEngine.ts';

// 内测用户覆盖解压后的真实目录布局：目录名与 webgal-engine.json 版本号不一致。
const installedEngines = [
  { dir: 'MyGO 3.2.1', id: 'webgal-mygo.mygo', version: '3.2.1' },
  { dir: 'LoveLive 0.1.0-beta1', id: 'webgal-lovelive.lovelive', version: '0.1.0-beta1' },
  { dir: 'LoveLive 0.2.0', id: 'webgal-lovelive.lovelive', version: '0.2.0-RC' },
  { dir: 'LoveLive', id: 'webgal-lovelive.lovelive', version: '0.2.0' },
];

test('parses semver including prerelease and build metadata', () => {
  assert.deepEqual(parseSemver('0.2.0'), { core: [0, 2, 0], pre: [] });
  assert.deepEqual(parseSemver('0.1.0-beta1'), { core: [0, 1, 0], pre: ['beta1'] });
  assert.deepEqual(parseSemver('0.2.0-RC'), { core: [0, 2, 0], pre: ['RC'] });
  assert.deepEqual(parseSemver('1.0.0+build.5'), { core: [1, 0, 0], pre: [] });
  assert.equal(parseSemver('LoveLive'), null);
  assert.equal(parseSemver(''), null);
  assert.equal(parseSemver('0.2'), null);
});

test('compareSemver ranks stable above its own prerelease', () => {
  assert.equal(compareSemver('0.2.0', '0.2.0-RC'), 1);
  assert.equal(compareSemver('0.2.0-RC', '0.2.0'), -1);
  assert.equal(compareSemver('0.2.0', '0.1.0-beta1'), 1);
  assert.equal(compareSemver('0.2.0-RC', '0.1.0-beta1'), 1);
  assert.equal(compareSemver('0.10.0', '0.2.0'), 1);
  assert.equal(compareSemver('1.0.0', '1.0.0'), 0);
  // 无版本号排在有版本号之后，两者皆无时保持稳定字符串顺序。
  assert.equal(compareSemver('', '0.1.0'), -1);
  assert.equal(compareSemver('0.1.0', ''), 1);
  assert.equal(compareSemver('b', 'a'), 1);
});

test('picks the rolling LoveLive directory instead of the old RC directory', () => {
  const loveLive = installedEngines.filter((engine) => engineFamily(engine) === 'lovelive');
  assert.deepEqual(loveLive.map((engine) => engine.dir), [
    'LoveLive 0.1.0-beta1',
    'LoveLive 0.2.0',
    'LoveLive',
  ]);
  // 目录名不含版本号时仍能靠真实版本胜出，修复默认选中 0.2.0-RC 的问题。
  assert.equal(pickNewestEngine(loveLive), 'LoveLive');
});

test('engine family separates LoveLive from MyGO by id or directory', () => {
  assert.equal(engineFamily({ dir: '任意名字', id: 'webgal-lovelive.lovelive' }), 'lovelive');
  assert.equal(engineFamily({ dir: '任意名字', id: 'webgal-mygo.mygo' }), 'mygo');
  assert.equal(engineFamily({ dir: 'LoveLive' }), 'lovelive');
  assert.equal(engineFamily({ dir: 'MyGO 3.2.1' }), 'mygo');
  assert.equal(engineFamily({ dir: 'Other', id: 'webgal.mygo' }), 'mygo');
  assert.equal(engineFamily({ dir: 'Other' }), null);
  const mygo = installedEngines.filter((engine) => engineFamily(engine) === 'mygo');
  assert.equal(pickNewestEngine(mygo), 'MyGO 3.2.1');
});

test('display name appends the real version, and degrades when metadata is missing', () => {
  assert.equal(engineDisplayName({ dir: 'LoveLive', version: '0.2.0' }), 'LoveLive (0.2.0)');
  assert.equal(engineDisplayName({ dir: 'LoveLive 0.2.0', version: '0.2.0-RC' }), 'LoveLive 0.2.0 (0.2.0-RC)');
  assert.equal(engineDisplayName({ dir: 'LoveLive 旧版' }), 'LoveLive 旧版');
});

test('pickNewestEngine keeps directories without metadata last and rejects empty input', () => {
  const engines = [
    { dir: '无元数据' },
    { dir: 'LoveLive', version: '0.2.0' },
  ];
  assert.equal(pickNewestEngine(engines), 'LoveLive');
  assert.equal(pickNewestEngine([{ dir: '只有无元数据' }]), '只有无元数据');
  assert.throws(() => pickNewestEngine([]), /没有可用的引擎目录/);
});

test('equal versions fall back to directory name so the rolling directory wins', () => {
  // 升级后 LoveLive 与某个带版本后缀的目录同版本时，仍选滚动目录。
  const engines = [
    { dir: 'LoveLive 0.2.0', version: '0.2.0' },
    { dir: 'LoveLive', version: '0.2.0' },
  ];
  assert.equal(pickNewestEngine(engines), 'LoveLive');
});
