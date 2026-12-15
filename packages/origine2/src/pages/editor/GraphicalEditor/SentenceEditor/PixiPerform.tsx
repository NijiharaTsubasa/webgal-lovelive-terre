import CommonOptions from "../components/CommonOption";
import { ISentenceEditorProps } from "./index";
import styles from "./sentenceEditor.module.scss";
import { useValue } from "../../../../hooks/useValue";
import TerreToggle from "../../../../components/terreToggle/TerreToggle";
import { commandType } from "webgal-parser/src/interface/sceneInterface";
import {t} from "@lingui/macro";
import WheelDropdown from "@/pages/editor/GraphicalEditor/components/WheelDropdown";
import { combineSubmitString } from "@/utils/combineSubmitString";
import { useExtendedStageFeatures } from "@/utils/projectEngine";
import PixiPerformOptions from "./PixiPerformOptions";

export default function PixiPerform(props: ISentenceEditorProps) {
  const extended = useExtendedStageFeatures();

  const effects = new Map([
    ["snow", t`雪`],
    ["heavySnow", t`大雪`],
    ["rain", t`雨`],
    ["cherryBlossoms", t`櫻花`],
    ["bfDownpour", "瓢泼大雨"],
    ["bfDownpour2", "瓢泼大雨2"],
    ["bfSunDust", "晨光浮尘"],
    ["bfLeafShade", "树影斑驳"],
    ["bfSunFlare", "夕阳镜头光晕"],
    ["bfFog", "流动薄雾"],
    ["bfWindowRain", "窗上雨痕"],
    ["bfFireflies", "金色萤火"],
    ["bfAutumnLeaves", "秋叶飘落"],
    ["bfRosePetals", "玫瑰花雨"],
    ["bfOldFilm", "旧胶片回忆"],
    ["bfStardust", "梦幻星尘"],
    ["bfHearts", "怦然心动"],
    ["bfFocusLines", "漫画集中线"],
    ["bfPressure", "紧张压迫"],
    ["bfPenlights", "演唱会荧光棒"],
    ["bfGoldenStage", "黄金舞台·华丽"],
    ["bfConfetti", "缤纷彩纸"],
    ["bfFireworks", "绚彩烟花"],
    ["bfSignal", "信号故障"],
    ["bfThunderstorm", "雷暴降临·华丽"],
    ["bfDandelion", "蒲公英轻舞"],
    ["bfBubbles", "水色气泡"],
    ["bfBlueButterflies", "蓝蝶飞舞"],
    ["bfEmbers", "余烬升腾"],
    ["bfShootingStars", "流星划夜"],
    ["bfPrismBokeh", "炫彩光海·华丽"],
    ["bfMeteorStorm", "流星暴雨·华丽"],
    ["bfButterflyDream", "蝶群幻境·华丽"],
    ["bfPetalVortex", "玫瑰风暴·华丽"],
    ["bfAuroraCurtain", "极光天幕·华丽"],
    ["bfGalaxyVortex", "星河旋涡·华丽"],
    ["bfArcaneCircle", "魔法阵展开·华丽"],
    ["bfWarpTunnel", "时空跃迁·华丽"],
  ]);

  const isSetEffectsOff = useValue(props.sentence.command === commandType.pixiInit);
  const effectName = useValue(props.sentence.content);
  const isUsePreset = useValue(effects.has(effectName.value));
  if (!extended) {
    for (const name of effects.keys()) if (name.startsWith('bf')) effects.delete(name);
  }
  const usePreset = isUsePreset.value && (extended || effects.has(effectName.value));
  const presetLabel = effects.get(effectName.value);

  const submit = () => {
    const submitString = combineSubmitString(
      isSetEffectsOff.value ? "pixiInit" : "pixiPerform",
      isSetEffectsOff.value ? "" : effectName.value,
      props.sentence.args,
      [],
      props.sentence.inlineComment,
    );
    props.onSubmit(submitString);
  };

  return <div className={styles.sentenceEditorContent}>
    <div className={styles.editItem}>
      <CommonOptions title={t`特效状态`} key="1">
        <TerreToggle title="" onChange={(newValue) => {
          isSetEffectsOff.set(newValue);
          if (!newValue) {
            effectName.set("snow");
          }
          submit();
        }} onText={t`清除特效`} offText={t`使用特效`} isChecked={isSetEffectsOff.value} />
      </CommonOptions>
      {!isSetEffectsOff.value && <CommonOptions key="2" title={t`特效来源`}>
        <TerreToggle title="" onChange={(newValue) => {
          isUsePreset.set(newValue);
          if (!extended && newValue && !effects.has(effectName.value)) {
            effectName.set('snow');
            submit();
          }
        }}
        onText={t`使用引擎内置的特效`} offText={t`使用自定义特效`} isChecked={usePreset} />
      </CommonOptions>}
      {usePreset && <CommonOptions title={t`使用预制特效`} key="3">
        <WheelDropdown
          options={effects}
          value={effectName.value}
          {...(extended && {
            positioning: { autoSize: 'width' as const },
            listbox: { 'aria-label': '预制特效列表，可上下滚动', className: styles.pixiPresetList },
            style: { minWidth: 160, maxWidth: '100%' },
          })}
          onValueChange={(newValue) => {
            effectName.set(newValue?.toString() ?? "");
            submit();
          }}
        />
      </CommonOptions>}
      {extended && usePreset && !isSetEffectsOff.value && presetLabel !== undefined &&
        <PixiPerformOptions key={effectName.value} id={effectName.value} label={presetLabel}
          sentence={props.sentence} onSubmit={props.onSubmit} />}
      {!usePreset && !isSetEffectsOff.value && < CommonOptions title={t`自定义特效名称`} key="3">
        <input value={effectName.value}
          onChange={(ev) => {
            const newValue = ev.target.value;
            effectName.set(newValue ?? "");
          }}
          onBlur={submit}
          className={styles.sayInput}
          placeholder={t`自定义特效名称`}
          style={{ width: "100%" }}
        />
      </CommonOptions>}
      {props.extraOptions}
    </div>
  </div>;
}
