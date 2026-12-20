import {
  CompletionItem,
  CompletionItemKind,
  CompletionParams,
  TextDocumentChangeEvent,
} from 'vscode-languageserver';
import { TextDocument } from 'vscode-languageserver-textdocument';
import {
  IScene,
  ISentence,
} from 'webgal-parser/build/types/interface/sceneInterface';
import { cameraPayload, handheldPayload, lightingPayload, windPayload } from '@webgal/editor-preview-protocol';
import { parseWebgalScene } from '../../../util/webgal-parser';
import {
  handleAnimationFileSuggestions,
  handleFileSuggestions,
} from './fileSuggestion';
import { commandType } from './commandArgs';
import { getCommands } from '../suggestionRules/getCommands';
import { getArgsKey } from '../suggestionRules/getArgsKey';
import { findSentenceByLine, parseSentences } from '../sentenceLocator';

/**
 * Cache the last document lines
 */
let lastDocumentLines = [];
const variableList: Map<string, number> = new Map<string, number>();

export function checkTriggerCompletion(
  params: TextDocumentChangeEvent<TextDocument>,
  triggerCompletionCallback: () => void,
) {
  const currentDocumentLines: string[] = [];
  let changedLine = -1;

  variableList.clear();
  variableList.set('Game_name', -1);
  variableList.set('Game_key', -1);
  variableList.set('Title_img', -1);
  variableList.set('Title_bgm', -1);
  variableList.set('Game_Logo', -1);

  for (let i = 0; i < params.document.lineCount; i++) {
    const line = params.document
      .getText({
        start: { line: i, character: 0 },
        end: { line: i + 1, character: 0 },
      })
      .replace('\n', '');

    currentDocumentLines[i] = line;

    if (lastDocumentLines && lastDocumentLines[i] !== line) {
      lastDocumentLines[i] = line;
      changedLine = i;
    }

    const variable = line.match('(?<=setVar:\\s*)\\w*');
    if (variable) {
      variableList.set(variable[0], i);
    }

    const userInput = line.match('(?<=getUserInput:\\s*)\\w*');
    if (userInput) {
      variableList.set(userInput[0], i);
    }
  }
  if (!lastDocumentLines) {
    lastDocumentLines = currentDocumentLines;
  }

  if (changedLine > 0) {
    const line = currentDocumentLines[changedLine];
    if (line.trimEnd().endsWith(':')) {
      triggerCompletionCallback();
    }
  }
}

function suggestVariables(params: CompletionParams) {
  const result = [];

  variableList.forEach((v, k) => {
    if (v <= params.position.line) {
      result.push({
        label: k,
        insertText: k,
        kind: CompletionItemKind.Variable,
      });
    }
  });

  return result;
}

/**
 * 取出光标所在的语句。
 *
 * 光标落在多行语句的续行上时，这一行单独看既没有命令也不成句，必须回到整条语句
 * 的解析结果，参数建议才会对应正确的命令。其余情况仍然只解析光标之前的这一段，
 * 这样对还没写完的语句（例如刚敲下 `changeFigure:`）也能给出建议。
 */
function resolveSentencesAtCursor(
  params: CompletionParams,
  sentence: ISentence | undefined,
  linePrefix: string,
  extended: boolean,
): ISentence[] {
  if (sentence && sentence.startLine !== params.position.line) {
    return [sentence];
  }

  const scene: IScene = parseWebgalScene(
    linePrefix,
    'scene.txt',
    params.textDocument.uri,
    extended,
  );
  return scene.sentenceList;
}

const structuredPayloads: Partial<Record<commandType, typeof cameraPayload>> = {
  [commandType.setCamera]: cameraPayload,
  [commandType.setLighting]: lightingPayload,
  [commandType.setHandheld]: handheldPayload,
  [commandType.setWind]: windPayload,
};

export async function complete(
  params: CompletionParams,
  document: TextDocument,
  basePath: string,
  extendedStageFeatures = false,
) {
  const position = params.position;
  const line = document.getText({
    start: { line: position.line, character: 0 },
    end: position,
  });

  const sentence = findSentenceByLine(parseSentences(document.getText(), params.textDocument.uri, extendedStageFeatures), position.line);
  if ((!sentence || sentence.startLine === position.line) && /^\s*\w*$/.test(line)) return getCommands();
  const locatePayload = structuredPayloads[sentence?.command];
  if (sentence && locatePayload) {
    if (!extendedStageFeatures) return [];
    const prefix = document.getText({ start: { line: sentence.startLine, character: 0 }, end: position });
    const payload = locatePayload(prefix);
    if (payload && payload.end >= 0) {
      const tail = prefix.slice(payload.end);
      if (!/(?<!\\);/.test(tail) && /\s-\w*$/.test(tail)) return getArgsKey(tail, sentence.command);
    }
    return [];
  }

  // If cursor after comment region, disable completion
  if (line.includes(';') && position.character > line.indexOf(';')) {
    return [];
  }

  if (line.endsWith('{')) {
    return suggestVariables(params);
  }

  let suggestions: CompletionItem[] = [];

  // FIXME: Known bug: `getUserInput` returns commandType 0 (say)
  // FIXME: Known bug: `setTransition` returns commandType 0 (say)
  const sentences = resolveSentencesAtCursor(params, sentence, line, extendedStageFeatures);

  // Currently, there SHOULD be only one sentence. But we still handle
  // potential modifications to the language specification.
  for (const sentence of sentences) {
    let newSuggestions: CompletionItem[] = [];

    if (line.includes(' -')) {
      if (line.match('\\s\\-(\\w*?)$')) {
        newSuggestions = getArgsKey(line, sentence.command, extendedStageFeatures);
      } else if (
        line.match('\\s\\-(enter|exit)=[^\\s;]*$') &&
        [
          commandType.changeBg,
          commandType.changeFigure,
          commandType.setTransition,
        ].includes(sentence.command)
      ) {
        newSuggestions = await handleAnimationFileSuggestions(basePath, line);
      }
    } else {
      switch (sentence.command) {
        case commandType.say: {
          break;
        }
        case commandType.changeBg: {
          newSuggestions = await handleFileSuggestions(
            sentence,
            basePath,
            line,
          );
          break;
        }
        case commandType.changeFigure: {
          newSuggestions = await handleFileSuggestions(
            sentence,
            basePath,
            line,
          );
          break;
        }
        case commandType.bgm: {
          newSuggestions = await handleFileSuggestions(
            sentence,
            basePath,
            line,
          );
          break;
        }
        case commandType.video: {
          newSuggestions = await handleFileSuggestions(
            sentence,
            basePath,
            line,
          );
          break;
        }
        case commandType.playEffect: {
          newSuggestions = await handleFileSuggestions(
            sentence,
            basePath,
            line,
          );
          break;
        }
        case commandType.miniAvatar: {
          newSuggestions = await handleFileSuggestions(
            sentence,
            basePath,
            line,
          );
          break;
        }
        case commandType.changeScene: {
          newSuggestions = await handleFileSuggestions(
            sentence,
            basePath,
            line,
          );
          break;
        }
        case commandType.callScene: {
          newSuggestions = await handleFileSuggestions(
            sentence,
            basePath,
            line,
          );
          break;
        }
        case commandType.unlockCg: {
          newSuggestions = await handleFileSuggestions(
            sentence,
            basePath,
            line,
          );
          break;
        }
        case commandType.unlockBgm: {
          newSuggestions = await handleFileSuggestions(
            sentence,
            basePath,
            line,
          );
          break;
        }
        case commandType.choose: {
          newSuggestions = await handleFileSuggestions(
            sentence,
            basePath,
            line,
          );
          break;
        }
      }
    }

    suggestions = suggestions.concat(newSuggestions);
  }

  return suggestions;
}
