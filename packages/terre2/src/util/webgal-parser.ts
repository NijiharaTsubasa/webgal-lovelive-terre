import SceneParser, {
  ADD_NEXT_ARG_LIST,
  sceneTextPreProcess,
  SCRIPT_CONFIG,
} from 'webgal-parser/build/cjs/index.cjs';
import { commandType } from '../Modules/lsp/completion/commandArgs';
import type { commandType as ParserCommandType } from 'webgal-parser/build/types/interface/sceneInterface';
import { parseCameraSceneText } from '@webgal/editor-preview-protocol';

const baseParser = new SceneParser(() => {}, file => file, ADD_NEXT_ARG_LIST, SCRIPT_CONFIG);
export const webgalParser = new SceneParser(
  (assetList) => {
    return;
  },
  (fileName, assetType) => {
    return fileName;
  },
  ADD_NEXT_ARG_LIST,
  [
    ...SCRIPT_CONFIG,
    { scriptString: 'setCamera', scriptType: commandType.setCamera as number as ParserCommandType },
    { scriptString: 'setLighting', scriptType: commandType.setLighting as number as ParserCommandType },
    { scriptString: 'setHandheld', scriptType: commandType.setHandheld as number as ParserCommandType },
    { scriptString: 'setWind', scriptType: commandType.setWind as number as ParserCommandType },
  ],
);

export const parseWebgalScene = (source: string, name: string, uri: string, extended = true) =>
  !extended ? baseParser.parse(source, name, uri) : parseCameraSceneText(source, text => webgalParser.parse(text, name, uri), sceneTextPreProcess);
