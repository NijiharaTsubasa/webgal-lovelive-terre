// Beifeng MyGO preview controls, mounted in Terre's existing preview toolbar.
export function installPreviewPerformanceControl(game, getHost, getFrame) {
  if (!game) return () => {};
  const menu = document.createElement('details'),
    trigger = document.createElement('summary');
  menu.id = 'wvp-preview-menu';
  menu.open = false;
  Object.assign(menu.style, { display: 'inline-block', margin: '0 8px', flex: '0 0 auto', fontSize: '12px' });
  trigger.textContent = '减负预览';
  trigger.setAttribute('aria-label', '减负预览');
  Object.assign(trigger.style, {
    cursor: 'pointer',
    padding: '4px 9px',
    border: '1px solid var(--colorNeutralStroke1,#b7b7b7)',
    borderRadius: '5px',
    lineHeight: '20px',
    userSelect: 'none',
  });
  const row = document.createElement('div'),
    button = document.createElement('button'),
    profile = document.createElement('select'),
    warning = document.createElement('small'),
    status = document.createElement('span');
  row.id = 'wvp-preview-performance-control';
  row.dataset.wvpPreviewPerformance = '1';
  Object.assign(row.style, {
    position: 'fixed',
    zIndex: '2147483000',
    width: '440px',
    maxWidth: 'calc(100vw - 24px)',
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '8px',
    padding: '12px',
    boxSizing: 'border-box',
    textAlign: 'left',
    whiteSpace: 'normal',
    background: 'var(--colorNeutralBackground1,#fff)',
    color: 'var(--colorNeutralForeground1,#242424)',
    border: '1px solid var(--colorNeutralStroke1,#b7b7b7)',
    borderRadius: '6px',
    boxShadow: '0 4px 16px #0003',
  });
  menu.append(trigger, row);
  button.type = 'button';
  button.setAttribute('role', 'switch');
  button.setAttribute('aria-label', '低负载预览');
  button.setAttribute('aria-describedby', 'wvp-preview-performance-warning wvp-preview-performance-status');
  Object.assign(button.style, {
    flex: '0 0 auto',
    minHeight: '28px',
    padding: '3px 9px',
    border: '1px solid var(--colorNeutralStroke1,#b7b7b7)',
    borderRadius: '5px',
    fontSize: '12px',
    fontFamily: 'inherit',
    lineHeight: '20px',
    color: 'inherit',
    background: 'transparent',
  });
  profile.id = 'wvp-preview-performance-profile';
  profile.setAttribute('aria-label', '低负载预览档位');
  Object.assign(profile.style, {
    flex: '0 0 auto',
    minHeight: '28px',
    maxWidth: '100%',
    padding: '3px 7px',
    border: '1px solid var(--colorNeutralStroke1,#b7b7b7)',
    borderRadius: '5px',
    fontSize: '12px',
    fontFamily: 'inherit',
    lineHeight: '20px',
    color: 'inherit',
    background: 'var(--colorNeutralBackground1,#fff)',
  });
  for (const [value, label] of [
    ['auto', '均衡（优先流畅）'],
    ['30', '节能（最高30FPS）'],
    ['15', '强减负（最高15FPS）'],
  ]) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    profile.append(option);
  }
  warning.id = 'wvp-preview-performance-warning';
  warning.textContent = '保持画质；均衡档优先流畅，可选择更低刷新率减负；导出不受影响。';
  Object.assign(warning.style, {
    flex: '1 1 260px',
    fontSize: '11px',
    lineHeight: '1.45',
    color: 'var(--colorNeutralForeground2,#616161)',
  });
  status.id = 'wvp-preview-performance-status';
  status.setAttribute('role', 'status');
  Object.assign(status.style, {
    flexBasis: '100%',
    fontSize: '11px',
    lineHeight: '1.35',
    color: 'var(--colorNeutralForeground2,#616161)',
  });
  row.append(button, profile, warning, status);
  const qualityRow = document.createElement('div'),
    qualityButton = document.createElement('button'),
    qualityProfile = document.createElement('select'),
    qualityWarning = document.createElement('small'),
    gpuLabel = document.createElement('small');
  Object.assign(qualityRow.style, {
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '4px 8px',
    flexBasis: '100%',
  });
  qualityButton.id = 'wvp-preview-quality';
  qualityButton.type = 'button';
  qualityButton.setAttribute('role', 'switch');
  qualityButton.setAttribute('aria-label', '减负预览（降画质）');
  qualityButton.style.cssText = button.style.cssText;
  qualityProfile.id = 'wvp-preview-quality-profile';
  qualityProfile.setAttribute('aria-label', '减负预览精度');
  qualityProfile.style.cssText = profile.style.cssText;
  for (const [value, label] of [
    ['half', '简化灯光'],
    ['quarter', '强力简化灯光'],
    ['legacy', '旧版流畅（窗口精度）'],
    ['extreme', '极限灯光（优先流畅）'],
  ]) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    qualityProfile.append(option);
  }
  qualityProfile.value = 'half';
  qualityWarning.textContent =
    '仅降低灯光、阴影的计算精度，画面始终铺满预览窗口；视频、网页和可执行文件导出保持原质量。';
  qualityWarning.style.cssText = warning.style.cssText;
  gpuLabel.id = 'wvp-preview-gpu';
  gpuLabel.style.flexBasis = '100%';
  gpuLabel.style.fontSize = '11px';
  qualityRow.append(qualityButton, qualityProfile, qualityWarning, gpuLabel);
  row.append(qualityRow);
  let selectedQuality = 'half',
    qualityRequested = false;
  let disposed = false,
    requested = false,
    selectedProfile = 'auto',
    frame = null,
    runtimeWindow = null,
    runtimeDocument = null,
    runtimeApi = null,
    appliedApi = null,
    waitingApi = null,
    timer = null,
    attempts = 0,
    applying = false;
  function text(node, value) {
    if (node.textContent !== value) node.textContent = value;
  }
  function paint(ready, message = '') {
    button.disabled = !ready;
    button.setAttribute('aria-checked', String(requested));
    button.title = message || '保持画质；均衡档优先流畅，可选择更低刷新率减负；导出不受影响。';
    profile.disabled = !ready || typeof runtimeApi?.setPreviewPerformanceProfile !== 'function';
    profile.value = selectedProfile;
    button.style.cursor = ready ? 'pointer' : 'not-allowed';
    button.style.opacity = ready ? '1' : '.6';
    button.style.background = requested ? 'var(--colorBrandBackground,#0f6cbd)' : 'transparent';
    button.style.color = requested ? '#fff' : 'inherit';
    text(button, requested ? '低负载预览 · 开' : '低负载预览 · 关');
    text(status, message);
    status.hidden = !message;
    qualityWarning.textContent = ['legacy', 'extreme'].includes(selectedQuality)
      ? '按窗口像素简化灯光及相关滤镜的中间计算，保留光色、明暗和画面尺寸；柔光边缘与投影会变粗，导出保持原质量。'
      : '仅降低灯光、阴影的计算精度，画面始终铺满预览窗口；视频、网页和可执行文件导出保持原质量。';
    const quality = runtimeWindow?.BeifengPreviewQuality,
      qs = quality?.status?.();
    qualityButton.disabled = !ready || !quality;
    qualityProfile.disabled = qualityButton.disabled;
    qualityButton.setAttribute('aria-checked', String(qualityRequested));
    qualityButton.title = qualityWarning.textContent;
    text(qualityButton, qualityRequested ? '减负预览（降画质）· 开' : '减负预览（降画质）· 关');
    text(gpuLabel, '实际渲染设备：' + (qs?.gpu || '等待预览就绪'));
  }
  function currentFrame() {
    const candidate = getFrame();
    if (!candidate) return null;
    try {
      const url = new URL(candidate.contentWindow.location.href),
        path = decodeURIComponent(url.pathname);
      if (
        url.origin !== window.location.origin ||
        !(path === '/games/' + game || path.startsWith('/games/' + game + '/'))
      )
        return null;
      return candidate;
    } catch {
      return null;
    }
  }
  function cancelRetry() {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }
  function schedule() {
    if (disposed || timer !== null || attempts >= 120) return;
    timer = setTimeout(() => {
      timer = null;
      attempts++;
      probe();
    }, 250);
  }
  function detachWindow() {
    if (runtimeWindow) {
      try {
        runtimeWindow.removeEventListener('hermes-lighting-status', onRuntimeStatus);
        runtimeWindow.removeEventListener('beifeng-preview-quality', onRuntimeStatus);
      } catch {}
    }
    runtimeWindow = null;
    runtimeDocument = null;
    runtimeApi = null;
    appliedApi = null;
    waitingApi = null;
  }
  function onRuntimeStatus() {
    if (!disposed && !applying) probe();
  }
  function probe() {
    if (disposed) return;
    const candidate = currentFrame();
    if (!candidate || candidate !== frame) {
      paint(false, frame ? '预览正在加载，稍后可用' : '请先打开预览窗口');
      if (frame) schedule();
      return;
    }
    try {
      const target = candidate.contentWindow,
        doc = candidate.contentDocument;
      if (runtimeWindow !== target || runtimeDocument !== doc) {
        detachWindow();
        runtimeWindow = target;
        runtimeDocument = doc;
        target.addEventListener('hermes-lighting-status', onRuntimeStatus);
        target.addEventListener('beifeng-preview-quality', onRuntimeStatus);
      }
      if (target.__pwClock || target.__BFT_PREVIEW || target['__WEBVIDEO_' + 'OFFLINE_EXPORT__']) {
        paint(false, '当前预览不支持低负载模式');
        cancelRetry();
        return;
      }
      const api = target.HermesLighting;
      if (!api || typeof api.setPreviewPerformanceMode !== 'function' || typeof api.status !== 'function') {
        paint(false, attempts >= 120 ? '预览尚未就绪，请刷新预览重试' : '预览正在加载，稍后可用');
        schedule();
        return;
      }
      runtimeApi = api;
      if (waitingApi !== api && api.ready?.then) {
        waitingApi = api;
        api.ready.then(
          () => {
            if (!disposed && runtimeApi === api) probe();
          },
          () => {
            if (!disposed && runtimeApi === api) paint(false, '预览未能准备完成，请刷新预览重试');
          },
        );
      }
      let state = api.status();
      if (!state.ready) {
        paint(false, attempts >= 120 ? '预览尚未就绪，请刷新预览重试' : '预览正在加载，稍后可用');
        schedule();
        return;
      }
      if (appliedApi !== api) {
        appliedApi = api;
        applying = true;
        try {
          if (typeof api.setPreviewPerformanceProfile === 'function') api.setPreviewPerformanceProfile(selectedProfile);
          state = api.setPreviewPerformanceMode(requested) || api.status();
          target.BeifengPreviewQuality?.setMode(qualityRequested ? selectedQuality : 'off');
        } finally {
          applying = false;
        }
      }
      cancelRetry();
      requested = state.previewPerformanceMode === true;
      if (['auto', '30', '15'].includes(state.previewPerformanceProfile))
        selectedProfile = state.previewPerformanceProfile;
      paint(true);
    } catch {
      paint(false, '预览暂不可用，请刷新预览重试');
      schedule();
    }
  }
  function onLoad() {
    attempts = 0;
    cancelRetry();
    detachWindow();
    paint(false, '预览正在加载，稍后可用');
    probe();
  }
  function reconcile() {
    if (disposed) return;
    const host = getHost();
    if (host && menu.parentElement !== host) host.append(menu);
    const candidate = getFrame();
    if (candidate !== frame) {
      if (frame) frame.removeEventListener('load', onLoad);
      cancelRetry();
      detachWindow();
      frame = candidate;
      attempts = 0;
      if (frame) {
        frame.addEventListener('load', onLoad);
        probe();
      } else paint(false, '请先打开预览窗口');
    }
  }
  function toggle() {
    if (disposed || button.disabled || !runtimeApi || currentFrame() !== frame) return;
    const next = !requested;
    applying = true;
    try {
      const state = runtimeApi.setPreviewPerformanceMode(next) || runtimeApi.status();
      requested = state.previewPerformanceMode === true;
      paint(true, next && !requested ? '当前预览暂不支持低负载模式' : '');
    } catch {
      paint(false, '切换失败，请刷新预览重试');
    } finally {
      applying = false;
    }
  }
  function changeProfile() {
    if (disposed || profile.disabled || !runtimeApi || currentFrame() !== frame) return;
    const next = ['auto', '30', '15'].includes(profile.value) ? profile.value : 'auto';
    applying = true;
    try {
      const state = runtimeApi.setPreviewPerformanceProfile(next) || runtimeApi.status();
      selectedProfile = ['auto', '30', '15'].includes(state.previewPerformanceProfile)
        ? state.previewPerformanceProfile
        : next;
      requested = state.previewPerformanceMode === true;
      paint(true);
    } catch {
      paint(false, '切换失败，请刷新预览重试');
    } finally {
      applying = false;
    }
  }
  button.addEventListener('click', toggle);
  profile.addEventListener('change', changeProfile);
  paint(false, '请先打开预览窗口');
  function qualityChange(toggle) {
    if (disposed || qualityButton.disabled || currentFrame() !== frame) return;
    if (toggle) qualityRequested = !qualityRequested;
    selectedQuality = ['half', 'quarter', 'legacy', 'extreme'].includes(qualityProfile.value)
      ? qualityProfile.value
      : 'half';
    applying = true;
    try {
      const s = runtimeWindow.BeifengPreviewQuality.setMode(qualityRequested ? selectedQuality : 'off');
      qualityRequested = s.mode !== 'off';
      paint(true);
    } finally {
      applying = false;
    }
  }
  const qualityToggle = () => qualityChange(true),
    qualitySelect = () => qualityChange(false);
  qualityButton.addEventListener('click', qualityToggle);
  qualityProfile.addEventListener('change', qualitySelect);
  function positionMenu() {
    if (!menu.open) return;
    const rect = trigger.getBoundingClientRect();
    row.style.left = Math.max(12, Math.min(rect.left, window.innerWidth - 452)) + 'px';
    row.style.top = rect.bottom + 6 + 'px';
    row.style.maxHeight = Math.max(80, window.innerHeight - rect.bottom - 18) + 'px';
    row.style.overflowY = 'auto';
  }
  function closeOutside(event) {
    if (menu.open && !menu.contains(event.target)) menu.open = false;
  }
  function closeEscape(event) {
    if (event.key === 'Escape') menu.open = false;
  }
  menu.addEventListener('toggle', positionMenu);
  window.addEventListener('resize', positionMenu);
  window.addEventListener('click', closeOutside);
  window.addEventListener('keydown', closeEscape);
  const observer = new MutationObserver(reconcile);
  observer.observe(document.body, { childList: true, subtree: true });
  reconcile();
  return () => {
    if (disposed) return;
    disposed = true;
    cancelRetry();
    observer.disconnect();
    button.removeEventListener('click', toggle);
    profile.removeEventListener('change', changeProfile);
    if (frame) frame.removeEventListener('load', onLoad);
    menu.removeEventListener('toggle', positionMenu);
    window.removeEventListener('resize', positionMenu);
    window.removeEventListener('click', closeOutside);
    window.removeEventListener('keydown', closeEscape);
    const api = runtimeApi;
    try {
      runtimeWindow?.BeifengPreviewQuality?.setMode('off');
    } catch {}
    qualityButton.removeEventListener('click', qualityToggle);
    qualityProfile.removeEventListener('change', qualitySelect);
    detachWindow();
    try {
      api?.setPreviewPerformanceMode(false);
    } catch {}
    menu.remove();
    frame = null;
  };
}
