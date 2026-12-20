import { readFile, realpath, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { inside } from '../gltf/gltf-files';
import { UserDataService } from '../user-data/user-data.service';

// Match the command dispatcher registration, allowing minified names to vary.
const cameraRegistration = /(?:^|[,{])\s*(?:setCamera|['"]setCamera['"])\s*:\s*[\w$]+\s*\(\s*[\w$]+\s*(?:\.\s*setCamera|\[\s*['"]setCamera['"]\s*\])\s*,\s*[\w$]+\s*\)/;

export async function identifyProjectEngine(
  root: string,
): Promise<'lovelive' | 'beifeng' | 'other' | null> {
  try {
    const source = await readFile(join(root, 'webgal-engine.json'), 'utf8').catch(error => {
      if (error.code === 'ENOENT') return undefined;
      throw error;
    });
    const manifest = source === undefined ? undefined : JSON.parse(source.replace(/^\uFEFF/, ''));
    // WebGAL 4.5.17 predates engine IDs, and earlier projects have no manifest at all.
    if (!manifest?.id) return (await stat(join(root, 'game/config.txt'))).isFile() ? 'other' : null;
    if (manifest.id === 'webgal-lovelive.lovelive') return 'lovelive';
    if (manifest.id !== 'webgal-mygo.mygo' || manifest.version !== '3.2.1') return 'other';

    const html = await readFile(join(root, 'index.html'), 'utf8');
    const src = html.match(/<script\b(?=[^>]*\stype=['"]module['"])[^>]*\ssrc=['"]([^'"]+)['"]/i)?.[1];
    if (!src || /^(?:[\w+.-]+:|[/\\]{2})/.test(src)) return null;
    const path = decodeURIComponent(new URL(src, 'https://webgal.invalid/').pathname);
    const entry = await realpath(join(root, path));
    if (!inside(await realpath(root), entry)) return null;
    return cameraRegistration.test(await readFile(entry, 'utf8')) ? 'beifeng' : 'other';
  } catch {
    return null;
  }
}

export async function getProjectEngine(gameName: string) {
  if (!gameName || /[/\\]/.test(gameName) || gameName === '.' || gameName === '..') return 'other';
  return identifyProjectEngine(UserDataService.getGameRoot(gameName));
}
