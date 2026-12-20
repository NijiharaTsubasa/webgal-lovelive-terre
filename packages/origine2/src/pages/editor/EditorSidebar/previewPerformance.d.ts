export function installPreviewPerformanceControl(
  game: string,
  getHost: () => HTMLElement | null,
  getFrame: () => HTMLIFrameElement | null,
): () => void;
