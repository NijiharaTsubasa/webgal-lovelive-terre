const cameraHead = /^[^\S\r\n]*setCamera[^\S\r\n]*:[^\S\r\n]*/;
const lightingHead = /^[^\S\r\n]*setLighting[^\S\r\n]*:[^\S\r\n]*/;
const handheldHead = /^[^\S\r\n]*setHandheld[^\S\r\n]*:[^\S\r\n]*/;
const windHead = /^[^\S\r\n]*setWind[^\S\r\n]*:[^\S\r\n]*/;
interface CameraPayload {
  start: number;
  end: number;
}

/** Locate the payload independently of WebGAL argument and comment delimiters. */
export function cameraPayload(line: string): CameraPayload | undefined {
  return jsonPayload(line, cameraHead);
}

export function lightingPayload(line: string): CameraPayload | undefined {
  return jsonPayload(line, lightingHead);
}

export function handheldPayload(line: string): CameraPayload | undefined {
  return jsonPayload(line, handheldHead);
}

export function windPayload(line: string): CameraPayload | undefined {
  return jsonPayload(line, windHead);
}

const structuredCommands = [
  { command: 'setCamera', head: cameraHead, lineLimit: 256, maxSize: Infinity },
  { command: 'setLighting', head: lightingHead, lineLimit: 4096, maxSize: 1024 * 1024 },
  { command: 'setHandheld', head: handheldHead, lineLimit: 256, maxSize: Infinity },
  { command: 'setWind', head: windHead, lineLimit: 256, maxSize: Infinity },
];

function jsonPayload(line: string, command: RegExp): CameraPayload | undefined {
  const head = command.exec(line);
  if (!head) return undefined;
  const start = head[0].length;
  return { start, end: scanLightingJsonEnd(line, start) };
}

interface JsonScan {
  first?: string;
  invalid?: boolean;
  quoted?: boolean;
  escaped?: boolean;
  stack?: string[];
}

function scanLightingJsonEnd(text: string, start = 0, state?: JsonScan) {
  const first = state?.first ?? text[start];
  if (state?.invalid || first !== '{' && first !== '[' && first !== '"') return -1;
  const stack: string[] = state?.stack || [];
  let quoted = state?.quoted ?? first === '"';
  let escaped = state?.escaped || false;
  const begin = state?.first === undefined ? start + (quoted ? 1 : 0) : start;
  for (let index = begin; index < text.length; index += 1) {
    const character = text[index];
    if (quoted) {
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === '"') {
        quoted = false;
        if (first === '"' && stack.length === 0) return index + 1;
      }
      continue;
    }
    if (character === '"') quoted = true;
    else if (character === '{' || character === '[') stack.push(character);
    else if (character === '}' || character === ']') {
      const opening = stack.pop();
      if ((character === '}' && opening !== '{') || (character === ']' && opening !== '[')) { if (state) state.invalid = true; return -1; }
      if (stack.length === 0) return index + 1;
    }
  }
  if (state) Object.assign(state, {first, stack, quoted, escaped});
  return -1;
}

function splitLightingComment(text: string) {
  let escaped = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (escaped) { escaped = false; continue; }
    if (character === '\\') { escaped = true; continue; }
    if (character === ';') return [text.slice(0, index), text.slice(index + 1)];
  }
  return [text, ''];
}

let scenePreprocessSource: string | undefined;
let scenePreprocessResult: string;

export function prepareCameraSceneText(scene: string, fold: (source: string) => string): string {
  if (scene === scenePreprocessSource) return scenePreprocessResult;
  const lines = scene.replace(/\r/g, '').split('\n');
  for (const lighting of [false, true]) {
    for (let index = 0; index < lines.length; index++) {
      const command = structuredCommands.find(({ head }) => (head === lightingHead) === lighting && head.test(lines[index]));
      if (!command) continue;
      const first = lines[index].replace(command.head, '');
      const scan: JsonScan = {};
      if (!first.startsWith('{') || scanLightingJsonEnd(first, 0, scan) >= 0) continue;
      let length = first.length;
      let end = index;
      for (let next = index + 1; next < lines.length && next <= index + command.lineLimit; next++) {
        if (/^[A-Za-z_][\w]*\s*:/.test(lines[next].trim())) break;
        length += 1 + lines[next].length;
        if (length > command.maxSize) break;
        if (scanLightingJsonEnd('\n' + lines[next], 0, scan) >= 0) {
          end = next;
          break;
        }
      }
      for (let join = index; join < end; join++) {
        if (!lines[join].endsWith('\\')) lines[join] += '\\';
      }
      index = end;
    }
  }
  scenePreprocessResult = fold(lines.join('\n'));
  scenePreprocessSource = scene;
  return scenePreprocessResult;
}

/** Preserve structured bodies while the installed WebGAL parser reads arguments and line placeholders. */
export function parseCameraSceneText<T extends { sentenceList: { startLine: number; content: string; inlineComment: string }[] }>(
  scene: string,
  parse: (source: string) => T,
  fold: (source: string) => string,
): T {
  if (!structuredCommands.some(({ command }) => scene.includes(command))) return parse(scene);
  const lines = prepareCameraSceneText(scene, fold).split('\n');
  const payloads = new Map<number, { content: string; inlineComment: string }>();
  lines.forEach((line, index) => {
    // A continuation placeholder may end in a literal backslash. Avoid joining it again in the host parser.
    if (line.endsWith('\\')) lines[index] += ' ';
    const structured = structuredCommands.find(({ head }) => head.test(line));
    if (!structured) return;
    const { start, end } = jsonPayload(line, structured.head)!;
    let content = line.slice(start, end < 0 ? undefined : end).trim();
    const [remainder, comment] = splitLightingComment(end < 0 ? '' : line.slice(end));
    const args = remainder.trimStart().startsWith('-') ? remainder : '';
    if (!args && remainder.trim()) content += remainder;
    payloads.set(index, { content, inlineComment: comment.trim() });
    // The host strips one backslash before each escaped semicolon.
    lines[index] = structured.command + ':{}' + args.replace(/;/g, '\\;') + ' ';
  });
  const parsed = parse(lines.join('\n'));
  for (const sentence of parsed.sentenceList) {
    const payload = payloads.get(sentence.startLine);
    if (payload) Object.assign(sentence, payload);
  }
  return parsed;
}
