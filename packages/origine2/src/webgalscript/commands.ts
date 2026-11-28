import { SCRIPT_CONFIG } from 'webgal-parser/src/config/scriptConfig';
import type { commandType } from 'webgal-parser/src/interface/sceneInterface';

export const cameraCommandType = 9002 as commandType;
export const lightingCommandType = 9001 as commandType;
export const handheldCommandType = 9011 as commandType;
export const windCommandType = 9012 as commandType;
export const extendedStageCommands = new Set(['setCamera', 'setLighting', 'setHandheld', 'setWind']);
export const editorScriptConfig = [
  ...SCRIPT_CONFIG,
  { scriptString: 'setCamera', scriptType: cameraCommandType },
  { scriptString: 'setLighting', scriptType: lightingCommandType },
  { scriptString: 'setHandheld', scriptType: handheldCommandType },
  { scriptString: 'setWind', scriptType: windCommandType },
];
