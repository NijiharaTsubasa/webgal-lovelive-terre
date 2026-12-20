import { hasExtendedStageFeatures } from '@/utils/projectEngine';
import SceneParser, { SCRIPT_CONFIG, sceneTextPreProcess } from "webgal-parser";
import { logger } from "../../../utils/logger";
import { IScene } from "webgal-parser/src/interface/sceneInterface";
import { editorScriptConfig } from '@/webgalscript/commands';
import { parseCameraSceneText } from '@webgal/editor-preview-protocol';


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
  if (import.meta.env.DEV) {
    logger.info(`解析场景：${'editing'}，语句数：`, parsedScene.sentenceList.length);
  }
  return parsedScene;
};
