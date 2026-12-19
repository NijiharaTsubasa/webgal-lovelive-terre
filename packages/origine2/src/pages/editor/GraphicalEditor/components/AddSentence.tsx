import { sentenceEditorConfig } from "../SentenceEditor";
import { useValue } from "../../../../hooks/useValue";
import { Button, Dialog, DialogBody, DialogContent, DialogSurface, DialogTitle, DialogTrigger } from "@fluentui/react-components";
import type { figureShortcuts } from '../utils/quickFigureContext';
import { Add } from "@icon-park/react";
import stylesAs from "./addSentence.module.scss";
import stylesGe from '../graphicalEditor.module.scss';
import { commandType } from "webgal-parser/src/interface/sceneInterface";
import { Dismiss24Filled, Dismiss24Regular, bundleIcon } from "@fluentui/react-icons";
import { isAvailableStageCommand, useExtendedStageFeatures } from "@/utils/projectEngine";

export enum addSentenceType {
  forward,
  backward
}

interface IAddSentenceButtonProps {
  titleText: string;
  type: addSentenceType;
  onClick: () => void;
}

interface IAddSentenceDialogProps {
  figureShortcuts?: ReturnType<typeof figureShortcuts>;
  open: boolean;
  titleText: string;
  onChoose: (newSentence: string) => void;
  onOpenChange: (open: boolean) => void;
}

interface IAddSentenceProps {
  titleText: string;
  type: addSentenceType;
  onChoose: (newSentence: string) => void;
}

export function AddSentenceButton(props: IAddSentenceButtonProps) {
  return <div className={stylesGe.optionButton} onClick={props.onClick}>
    <Add strokeWidth={3} style={{ padding: "2px 4px 0 0" }} theme="outline" size="16"/>
    {props.titleText}
  </div>;
}

export function AddSentenceDialog(props: IAddSentenceDialogProps) {
  const extended = useExtendedStageFeatures();
  const DismissIcon = bundleIcon(Dismiss24Filled, Dismiss24Regular);
  const entries = sentenceEditorConfig
    .filter(item => item.type !== commandType.comment && isAvailableStageCommand(item.type, extended))
    .flatMap(item => item.type === commandType.changeFigure ? [item, ...(props.figureShortcuts ?? [])] : [item]);

  const addSentenceButtons = entries.map(item => (
    <button type="button" className={stylesAs.sentenceTypeButton} key={item.type} onClick={() => {
      if ('onClick' in item) return item.onClick();
      props.onChoose(item.initialText());
      props.onOpenChange(false);
    }}>
      <span style={{ paddingTop: 1 }}>{item.icon}</span>
      <span className={stylesAs.buttonDesc}>
        <span className={stylesAs.title}>{item.title()}</span>
        <span className={stylesAs.text}>{item.descText()}</span>
      </span>
    </button>
  ));

  return <Dialog
    open={props.open}
    onOpenChange={(_, data) => props.onOpenChange(data.open)}
  >
    <DialogSurface style={{ maxWidth: "960px"}}>
      <DialogBody>
        <DialogTitle
          action={
            <DialogTrigger action="close">
              <Button
                appearance="subtle"
                aria-label="close"
                icon={<DismissIcon />}
              />
            </DialogTrigger>
          }
        >{props.titleText}</DialogTitle>
        <DialogContent>
          <div className={stylesAs.sentenceTypeButtonList}>
            {addSentenceButtons}
          </div>
        </DialogContent>
      </DialogBody>
    </DialogSurface>
  </Dialog>;
}

export default function AddSentence(props: IAddSentenceProps) {
  const isShowCallout = useValue(false);
  return <>
    <AddSentenceButton
      titleText={props.titleText}
      type={props.type}
      onClick={() => isShowCallout.set(!isShowCallout.value)}
    />
    <AddSentenceDialog
      open={isShowCallout.value}
      titleText={props.titleText}
      onChoose={props.onChoose}
      onOpenChange={(open) => isShowCallout.set(open)}
    />
  </>;
}
