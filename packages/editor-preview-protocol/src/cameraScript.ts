const cameraHead = /^[^\S\r\n]*setCamera[^\S\r\n]*:[^\S\r\n]*/;
const lightingHead = /^[^\S\r\n]*setLighting[^\S\r\n]*:[^\S\r\n]*/;
const handheldHead = /^[^\S\r\n]*setHandheld[^\S\r\n]*:[^\S\r\n]*/;
const windHead = /^[^\S\r\n]*setWind[^\S\r\n]*:[^\S\r\n]*/;
const nextCommand = /^[^\S\r\n]*[A-Za-z_][\w]*[^\S\r\n]*:/;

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
  const first = line[start];
  if (first !== '{' && first !== '[' && first !== '"') return { start, end: -1 };
  const stack: string[] = [];
  let quoted = first === '"';
  let escaped = false;
  for (let index = start + (quoted ? 1 : 0); index < line.length; index += 1) {
    const char = line[index];
    if (quoted) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') {
        quoted = false;
        if (first === '"' && stack.length === 0) return { start, end: index + 1 };
      }
    } else if (char === '"') quoted = true;
    else if (char === '{' || char === '[') stack.push(char);
    else if (char === '}' || char === ']') {
      if (stack.pop() !== (char === '}' ? '{' : '[')) break;
      if (stack.length === 0) return { start, end: index + 1 };
    }
  }
  return { start, end: -1 };
}

/** Delegate script arguments and line placeholders to the host parser. */
export function parseCameraSceneText<T extends { sentenceList: { startLine: number; content: string }[] }>(
  scene: string,
  parse: (source: string) => T,
): T {
  if (!structuredCommands.some(({ command }) => scene.includes(command))) return parse(scene);
  const lines = scene.split(/\r\n|\n|\r/);
  const payloads = new Map<number, string>();
  for (let index = 0; index < lines.length; index += 1) {
    const first = lines[index];
    let raw = first;
    const structured = structuredCommands.find(({ head }) => head.test(first));
    if (!structured) continue;
    const { command, head, lineLimit, maxSize } = structured;
    let payload = jsonPayload(raw, head)!;
    let lastLine = index;
    if (raw[payload.start] === '{' && payload.end < 0) {
      for (let next = index + 1; next < lines.length && next <= index + lineLimit; next += 1) {
        if (nextCommand.test(lines[next])) break;
        raw = `${raw.replace(/\\$/, '')}\n${lines[next]}`;
        if (raw.length > maxSize) break;
        payload = jsonPayload(raw, head)!;
        if (payload.end >= 0) {
          lastLine = next;
          break;
        }
      }
      if (lastLine === index) {
        raw = first;
        payload = jsonPayload(first, head)!;
      }
    }
    let content = raw.slice(payload.start, payload.end < 0 ? undefined : payload.end);
    let tail = payload.end < 0 ? '' : raw.slice(payload.end);
    const suffix = /^(.*?)(?<!\\)(;.*)?$/.exec(tail);
    if (suffix?.[1].trim() && !suffix[1].trimStart().startsWith('-')) {
      content += suffix[1];
      tail = suffix[2] ?? '';
    }
    payloads.set(index, content.trim());
    // Compact only the substitute. Restore the authored payload after parsing so quotes, spaces and delimiters survive.
    if (lastLine === index) lines[index] = `${command}:{}${tail}`;
    else {
      lines[index] = `${command}:{}\\`;
      for (let next = index + 1; next < lastLine; next += 1) lines[next] = '\\';
      // Leading space plus '-' already marks a continuation in the host parser.
      lines[lastLine] = tail.trimStart().startsWith('-') ? `\t${tail.trimStart()}` : tail;
    }
    index = lastLine;
  }
  const parsed = parse(lines.join('\n'));
  for (const sentence of parsed.sentenceList) {
    const payload = payloads.get(sentence.startLine);
    if (payload !== undefined) sentence.content = payload;
  }
  return parsed;
}
