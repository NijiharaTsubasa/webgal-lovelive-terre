import { hasExtendedStageFeatures } from '@/utils/projectEngine';
import SceneParser, { SCRIPT_CONFIG, sceneTextPreProcess } from "webgal-parser";
import { IScene } from "webgal-parser/src/interface/sceneInterface";
import { logger } from "./logger";
import { ADD_NEXT_ARG_LIST } from "webgal-parser/src/config/scriptConfig";
import { editorScriptConfig } from '@/webgalscript/commands';
import { parseCameraSceneText } from '@webgal/editor-preview-protocol';

const baseParser = new SceneParser(() => {}, file => file, ADD_NEXT_ARG_LIST, SCRIPT_CONFIG);
const parser = new SceneParser((assetList) => {
}, (fileName, assetType) => {
  return fileName;
}, ADD_NEXT_ARG_LIST, editorScriptConfig);

/**
 * 场景解析器
 * @param rawScene 原始场景
 * @param sceneName 场景名称
 * @param sceneUrl 场景url
 * @return {IScene} 解析后的场景
 */
export const sceneParser = (rawScene: string, sceneName: string, sceneUrl: string): IScene => {
  if (!hasExtendedStageFeatures()) return baseParser.parse(rawScene, sceneName, sceneUrl);
  const parsedScene = parseCameraSceneText(rawScene, text => parser.parse(text, sceneName, sceneUrl), sceneTextPreProcess);
  logger.info(`解析场景：${sceneName}，数据为：`, parsedScene);
  return parsedScene;
};
