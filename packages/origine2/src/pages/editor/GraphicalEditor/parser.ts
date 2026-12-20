import { hasExtendedStageFeatures, isBeifeng } from '@/utils/projectEngine';
import SceneParser, { SCRIPT_CONFIG, sceneTextPreProcess } from "webgal-parser";
import { logger } from "../../../utils/logger";
import { commandType, IScene } from "webgal-parser/src/interface/sceneInterface";
import { editorScriptConfig } from '@/webgalscript/commands';
import { parseCameraSceneText, prepareCameraSceneText } from '@webgal/editor-preview-protocol';


const baseParser = new SceneParser(() => {}, file => file, [], SCRIPT_CONFIG);
export const WebgalParser = new SceneParser(() => {
}, (fileName, assetType) => {
  return fileName;
}, [], editorScriptConfig);
/**
 * 场景解析器 - 编辑器版
 * @param rawScene 原始场景
 * @return {IScene} 解析后的场景
 */
export const parseScene = (rawScene: string): IScene => {
  if (!hasExtendedStageFeatures()) return baseParser.parse(rawScene, 'editing', 'editing.txt');
  const parsedScene = parseCameraSceneText(rawScene, text => WebgalParser.parse(text, 'editing', 'editing.txt'), sceneTextPreProcess);
  // The installed parser folds both 'none' and omitted paths to ''. Restore the explicit removal in the parsed scene.
  if (isBeifeng() && rawScene.includes('none')) {
    const lines = prepareCameraSceneText(rawScene, sceneTextPreProcess).split('\n');
    for (const sentence of parsedScene.sentenceList) {
      if (sentence.command === commandType.changeFigure && !sentence.content &&
          /^[^:]*:\s*none(?=\s*(?:-|;|$))/.test(lines[sentence.startLine])) sentence.content = 'none';
    }
  }
  if (import.meta.env.DEV) {
    logger.info(`解析场景：${'editing'}，语句数：`, parsedScene.sentenceList.length);
  }
  return parsedScene;
};
