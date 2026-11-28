import { parseSentences } from './sentenceLocator';
import { collectSentenceTokens } from './sentenceTokens';
import { commandType } from './completion/commandArgs';
import { complete } from './completion';
import { TextDocument } from 'vscode-languageserver-textdocument';

jest.mock('./completion/fileSuggestion', () => ({}));

const MULTILINE_SCENE = [
  'changeFigure:stand.webp',
  '  -left',
  '  -id=fig1 -next;',
  'intro:第一段',
  '  |第二段 -hold;',
].join('\n');

const lines = MULTILINE_SCENE.split('\n');

/** 把 token 还原成它在源码里覆盖的文本，便于直观断言 */
const tokenTexts = (line: number, tokenType?: string) =>
  parseSentences(MULTILINE_SCENE, 'test')
    .flatMap((sentence) => collectSentenceTokens(sentence, lines))
    .filter(
      (token) =>
        token.line === line && (!tokenType || token.tokenType === tokenType),
    )
    .map((token) =>
      lines[token.line].substr(token.startCharacter, token.length),
    );

describe('多行语句的语义高亮', () => {
  it('续行占位不会成为独立语句', () => {
    const sentences = parseSentences(MULTILINE_SCENE, 'test');

    expect(sentences).toHaveLength(2);
    expect(sentences[0].command).toBe(commandType.changeFigure);
    expect(sentences[0].startLine).toBe(0);
    expect(sentences[0].endLine).toBe(2);
    expect(sentences[1].startLine).toBe(3);
    expect(sentences[1].endLine).toBe(4);
  });

  it('续行上的参数同样能被着色', () => {
    expect(tokenTexts(1)).toEqual(['left']);
    expect(tokenTexts(2)).toEqual(['id', 'fig1', 'next']);
  });

  it('intro 续行上的文字按字符串着色', () => {
    expect(tokenTexts(3, 'string')).toEqual(['第一段']);
    expect(tokenTexts(4, 'string')).toEqual(['第二段']);
  });
});

describe('便捷运镜脚本', () => {
  const uri = 'file:///test.txt';
  const cameraLines = [
    '\ufeff  setCamera \t: {',
    '  "target": "figure ; -name=\\\"a\\\"",',
    '  "points": [{"x": -1, "y": 0.4}]',
    '} -keep',
    '  -continue; 运镜注释',
    'changeBg:stage.png;',
  ];

  it('保留引号内的参数和注释分隔符，匹配折叠前的行范围', () => {
    const [camera, background] = parseSentences(cameraLines.join('\r\n'), uri);
    expect(camera).toMatchObject({ command: commandType.setCamera, startLine: 0, endLine: 4,
      args: [{ key: 'keep', value: true }, { key: 'continue', value: true }], inlineComment: '运镜注释' });
    expect(JSON.parse(camera.content)).toEqual({ target: 'figure ; -name="a"', points: [{ x: -1, y: .4 }] });
    expect(background.startLine).toBe(5);
  });

  it('给缩进中的命令和已闭合 JSON 后的执行参数提示', async () => {
    const labels = async (lines: string[], extended = true) => {
      const document = TextDocument.create(uri, 'webgal', 1, lines.join('\n'));
      const items = await complete({ textDocument: { uri }, position: { line: lines.length - 1, character: lines.at(-1).length } }, document, '', extended);
      return items.map(item => item.label);
    };
    expect(await labels(['\ufeff   setCam'])).toContain('setCamera');
    const baseCommands = await labels([''], false);
    expect(baseCommands).not.toContain('setCamera');
    expect(baseCommands).not.toContain('setLighting');
    expect(baseCommands).toContain('changeFigure');
    expect(await labels(['  setCamera: {} -'], false)).toEqual([]);
    expect(await labels([...cameraLines.slice(0, 4), '  -'])).toContain('keep');
    expect(await labels(['  setCamera: {"target": "x; -skip"} -'])).toContain('continue');
    expect(await labels(['  setCamera: {"target": "x; -'])).toEqual([]);
    expect(await labels(['  setCamera: {} ; -'])).toEqual([]);
  });
});

describe('灯光脚本', () => {
  const uri = 'file:///lighting.txt';
  const lightingLines = [
    '\ufeff  setLighting : {',
    '  "id": "左 ; -next=\\\"a\\\"",',
    '  "lights": [{"x": -0.3, "targets":{"figures":["special/角色"]}}]',
    '} -parallel',
    '  -keep; 灯光注释',
    'changeBg:stage.png;',
  ];

  it('保留多行灯组、JSON 字符串分隔符和脚本参数', () => {
    const [lighting, background] = parseSentences(lightingLines.join('\r\n'), uri);
    expect(lighting).toMatchObject({
      command: commandType.setLighting, startLine: 0, endLine: 4,
      args: [{ key: 'parallel', value: true }, { key: 'keep', value: true }], inlineComment: '灯光注释',
    });
    expect(JSON.parse(lighting.content)).toEqual({
      id: '左 ; -next="a"', lights: [{ x: -.3, targets: { figures: ['special/角色'] } }],
    });
    expect(background.startLine).toBe(5);
  });

  it('只在 JSON 结束后提示灯光执行参数', async () => {
    const labels = async (source: string) => {
      const document = TextDocument.create(uri, 'webgal', 1, source);
      const position = document.positionAt(source.length);
      const items = await complete({ textDocument: { uri }, position }, document, '', true);
      return items.map(item => item.label);
    };
    expect(await labels('  setLight')).toContain('setLighting');
    expect(await labels('setLighting: {"id":"; -x","lights":[]} -')).toEqual(expect.arrayContaining(['next', 'keep', 'parallel']));
    expect(await labels('setLighting: {"id":"-')).toEqual([]);
  });
});
