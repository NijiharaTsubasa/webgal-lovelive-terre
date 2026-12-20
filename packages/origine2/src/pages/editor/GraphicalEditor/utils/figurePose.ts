import type { ISentence } from 'webgal-parser/src/interface/sceneInterface';
import { combineFigureString as combineSubmitString } from '@/utils/combineSubmitString';

export type PoseOffset = [x: number, y: number, pinTop: boolean];
export interface FigurePose {
  p: Record<string, number>;
  d: Record<string, PoseOffset>;
  ms: number;
}
export interface PosePart {
  id: string;
  name: string;
}
export interface PoseParameter extends PosePart {
  min: number;
  max: number;
  value: number;
}
export interface PoseModelData {
  params: PoseParameter[];
  parts: PosePart[];
}

export function readPose(raw: boolean | number | string): FigurePose {
  let saved: Partial<FigurePose> | undefined;
  if (typeof raw === 'string' && raw && raw !== 'off') {
    try {
      saved = JSON.parse(decodeURIComponent(raw));
    } catch { /* An invalid script value can be replaced in the editor. */ }
  }
  return {
    ...saved,
    p: saved?.p && typeof saved.p === 'object' ? saved.p : {},
    d: saved?.d && typeof saved.d === 'object' ? saved.d : {},
    ms: saved?.ms ?? 0,
  };
}

export function poseSentence(sentence: ISentence, file: string, draft: FigurePose) {
  const value = draft.ms || Object.keys(draft.p).length || Object.keys(draft.d).length
    ? JSON.stringify(draft) : 'off';
  return combineSubmitString(sentence.commandRaw, file, sentence.args, [{ key: 'bfxPose', value }], sentence.inlineComment);
}

export const poseGroups = ['左臂', '右臂', '腿脚', '身体', '头脸'] as const;
type Group = typeof poseGroups[number];
type Label = [Group, string];
const labels = new Map<string, Label>();

function addLabels(group: Group, names: Record<string, string>) {
  for (const [id, label] of Object.entries(names)) labels.set(id.toLowerCase(), [group, label]);
}

addLabels('身体', {
  bodyanglex: '身体转向', bodyangley: '身体俯仰', bodyanglez: '身体侧倾',
  bodyangley2: '身体前后', bodyangleupdown: '上身升降', bodypositionx: '身体平移',
  positionx: '整体横移', positiony: '整体升降', rotationz: '整体转动',
  upperbody: '上身探收', breath: '呼吸',
});
addLabels('头脸', {
  anglex: '转头', angley: '抬头低头', anglez: '歪头',
  eyeballx: '视线左右', eyebally: '视线上下',
  eyescale: '虹膜大小', eyehighlight: '眼球高光', eyeform: '附加眼型', eyebrows: '额外眉部图案',
  mouthform: '嘴角', mouthform01: '嘴型', mouthopeny: '嘴部开合', mouthformy: '嘴部高度',
  mouthscale: '嘴部大小', mouthswitch: '口部图案切换', mouthopenymanual: '口部切换开合',
  cheek: '脸红', cheek2: '脸红 2', tear: '眼泪',
});
for (const side of ['l', 'r']) {
  const prefix = side === 'l' ? '左' : '右';
  const arm = prefix === '左' ? '左臂' : '右臂';
  const armNames = {
    ['shoulder' + side]: '肩高低',
    ['arm' + side + '01']: '上臂', ['arm' + side + '02']: '前臂',
    ['arm' + side + '03']: '手腕', ['arm' + side + '04']: '手部',
    ['arm' + side + '01contraction']: '上臂伸缩', ['arm' + side + '02contraction']: '前臂伸缩',
    ['arm' + side + '01001']: '上臂', ['arm' + side + '01002']: '前臂',
    ['arm' + side + '01003']: '手腕', ['arm' + side + 'change']: '手臂前后层次',
  };
  const handLabels = ['自然手', '曲指张手', '手背朝前张手', '手掌朝前张手', '握拳', '侧面张手', '半松拳'];
  handLabels.forEach((label, index) => {
    const suffix = index === 6 && side === 'r' ? '09' : '0' + (index + 1);
    armNames['hand' + side + suffix + '001'] = label;
  });
  addLabels(arm, Object.fromEntries(Object.entries(armNames).map(([key, label]) => [key, prefix + label])));
  addLabels('腿脚', {
    ['posleg' + side + 'x']: prefix + '腿横移', ['posleg' + side + 'y']: prefix + '腿升降',
    ['leg' + side + 'x']: prefix + '腿转向', ['flexionleg' + side]: prefix + '腿屈伸',
    ['foot' + side]: prefix + '脚踝', ['foot' + side + 'tip']: prefix + '脚尖',
  });
  addLabels('头脸', {
    ['eye' + side + 'open']: prefix + '眼开合', ['eye' + side + 'smile']: prefix + '眼笑眼',
    ['eyelid' + side]: prefix + '眼皮位置', ['brow' + side + 'x']: prefix + '眉横移',
    ['brow' + side + 'y']: prefix + '眉高低', ['brow' + side + 'angle']: prefix + '眉倾角',
    ['brow' + side + 'form']: prefix + '眉形',
  });
}

export function poseParameterLabel(id: string) {
  return labels.get(id.replace(/^param_?/i, '').replace(/_/g, '').toLowerCase());
}

export function posePartTitle(part: PosePart) {
  return part.name && part.name !== part.id ? part.name + ' · ' + part.id : part.id;
}

