export function installPreviewPerformanceControl(
  game: string,
  host: HTMLElement,
  getFrame: () => HTMLIFrameElement | null,
): () => void;
