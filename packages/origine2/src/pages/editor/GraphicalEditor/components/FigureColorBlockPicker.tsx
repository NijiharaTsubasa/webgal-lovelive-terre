import { Button, Dialog, DialogSurface } from '@fluentui/react-components';
import { useLayoutEffect, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import styles from '../SentenceEditor/sceneMotion.module.scss';
import { sceneMotionPreview } from '../utils/sceneMotionEditor';
import type { FigureColorPart, FigureColorParts, FigureColorVisiblePart } from '../utils/sceneMotionEditor';

const labels = { hair: '头发', brow: '眉毛' };
const eligible = (part: FigureColorPart) => part.value === 'hair' || part.value === 'brow';

function readBlocks(models: FigureColorParts['models'], region: string) {
  const saved = region.split('~');
  const blocks = new Set<FigureColorPart>();
  models.forEach((model, slot) => {
    const prefix = `${slot}.${model.shape}.`;
    const indexes = new Set(saved.find(value => value.startsWith(prefix))?.slice(prefix.length).split('.'));
    for (const row of model.rows) {
      if (eligible(row) && indexes.has(String(row.i))) blocks.add(row);
    }
  });
  return blocks;
}

interface PickerProps {
  data: FigureColorParts;
  target: string;
  region: string;
  onClose: () => void;
  onSelect: (region: string) => void;
}

interface View {
  zoom: number;
  x: number;
  y: number;
}

const centered: View = { zoom: 1, x: .5, y: .5 };

export function FigureColorBlockPicker({ data, target, region, onClose, onSelect }: PickerProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<View>({ ...centered });
  const scale = useRef(1);
  const drag = useRef<{ x: number; y: number; u: number; v: number; moved?: boolean }>();
  const tiles = useRef(new WeakMap<FigureColorVisiblePart, { current: boolean; canvas: HTMLCanvasElement }>());
  const [blocks, setBlocks] = useState(() => readBlocks(data.models, region));
  const [undo, setUndo] = useState<Set<FigureColorPart>[]>([]);
  const [zoom, setZoom] = useState(1);
  const [plain, setPlain] = useState(false);
  const [reveal, setReveal] = useState(false);
  const [selection, setSelection] = useState({ hits: [] as FigureColorVisiblePart[], at: 0, focusX: .5, focusY: .5 });
  const [error, setError] = useState(region && !blocks.size ? '原选块与当前立绘不匹配，请重新点选。' :
    data.stale ? '模型结构已变化，未套用不匹配的校准。' : '');
  const selected = selection.hits[selection.at];

  function toggleBlocks(items: FigureColorPart[]) {
    const next = new Set(blocks);
    const remove = items.every(row => blocks.has(row));
    for (const row of items) {
      if (remove) next.delete(row);
      else next.add(row);
    }
    setBlocks(next);
    setUndo([...undo, blocks]);
    setReveal(false);
    setPlain(false);
    setError('');
  }

  function paint() {
    const c = canvas.current;
    const context = c?.getContext('2d');
    if (!c || !context) return;
    const { image, parts } = data;
    const { zoom, x, y } = view.current;
    c.width = c.clientWidth * 2;
    c.height = c.clientHeight * 2;
    const k = Math.min(c.width / image.width, c.height / image.height) * zoom;
    scale.current = k;
    context.translate(c.width / 2, c.height / 2);
    context.scale(k, k);
    context.translate(-image.width * x, -image.height * y);
    context.drawImage(image, 0, 0);

    const overlay = (part: FigureColorVisiblePart, current: boolean) => {
      const { x0, y0, w, mask, visible } = part.hit;
      const saved = tiles.current.get(part);
      if (saved?.current === current) {
        context.drawImage(saved.canvas, x0, y0);
        return;
      }
      const tile = document.createElement('canvas');
      tile.width = w;
      tile.height = mask.length / w;
      const t = tile.getContext('2d');
      if (!t) return;
      const imageData = t.createImageData(w, tile.height);
      const pixels = new Uint32Array(imageData.data.buffer);
      for (let i = 0; i < mask.length; i++) {
        const alpha = current ? mask[i] : visible[i];
        if (alpha > 25) pixels[i] = ((alpha * (current ? .78 : .56)) << 24) | (current ? 0x3cafff : 0x4cda39);
      }
      tiles.current.set(part, { current, canvas: tile });
      t.putImageData(imageData, 0, 0);
      context.drawImage(tile, x0, y0);
    };
    if (!plain) for (const part of parts) if (blocks.has(part)) overlay(part, false);
    if (selected && !plain && reveal) overlay(selected, true);
  }

  useLayoutEffect(() => {
    paint();
    window.addEventListener('resize', paint);
    return () => window.removeEventListener('resize', paint);
  });

  function zoomBy(factor: number) {
    const next = Math.min(12, Math.max(1, view.current.zoom * factor));
    view.current.zoom = next;
    if (next === 1) view.current = { ...centered };
    else if (selected && factor > 1) {
      view.current.x = selection.focusX;
      view.current.y = selection.focusY;
    }
    setZoom(next);
    paint();
  }

  function startDrag(event: PointerEvent<HTMLCanvasElement>) {
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, y: event.clientY, u: view.current.x, v: view.current.y };
  }

  function moveDrag(event: PointerEvent<HTMLCanvasElement>) {
    const start = drag.current;
    if (!start || view.current.zoom <= 1) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (!start.moved && Math.abs(dx) + Math.abs(dy) < 5) return;
    start.moved = true;
    view.current.x = Math.max(0, Math.min(1, start.u - 2 * dx / scale.current / data.image.width));
    view.current.y = Math.max(0, Math.min(1, start.v - 2 * dy / scale.current / data.image.height));
    paint();
  }

  function finishPick(event: PointerEvent<HTMLCanvasElement>) {
    const start = drag.current;
    drag.current = undefined;
    if (!start || start.moved) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const { image, parts } = data;
    const x = Math.floor((event.clientX - rect.left - rect.width / 2) * 2 / scale.current + view.current.x * image.width);
    const y = Math.floor((event.clientY - rect.top - rect.height / 2) * 2 / scale.current + view.current.y * image.height);
    const hits = parts.filter(part => {
      const { x0, y0, x1, y1, w, mask } = part.hit;
      return eligible(part) && x >= x0 && x < x1 && y >= y0 && y < y1 && mask[(y - y0) * w + x - x0] > 25;
    });
    const hit = hits[0]?.hit;
    if (!hit || !hit.visible[(y - hit.y0) * hit.w + x - hit.x0]) {
      setSelection({ hits: [], at: 0, focusX: .5, focusY: .5 });
      setError('请点击可见的头发或眉毛。');
      return;
    }
    const at = selected && hits[selection.at] === selected ? selection.at : 0;
    toggleBlocks([hits[at]]);
    setSelection({ hits, at, focusX: x / image.width, focusY: y / image.height });
  }

  function applyBlocks() {
    if (!sceneMotionPreview()?.figurePresent(target, data.source)) {
      setError('当前立绘已切换，请返回重新选块。');
      return;
    }
    onSelect(data.models.map((model, slot) => {
      const ids = model.rows.filter(row => blocks.has(row)).map(row => row.i);
      return ids.length ? [slot, model.shape, ...ids].join('.') : '';
    }).filter(Boolean).join('~'));
  }

  return <Dialog modalType="non-modal" open onOpenChange={(_, state) => { if (!state.open) onClose(); }}>
    <DialogSurface aria-label="发色选块" className={styles.colorBlockPicker}>
      <header className={styles.walkHeader}>
        <div><h2>发色选块</h2><small title={data.source}>{data.source.split('/figure/').pop()}</small></div>
        <span role="status" className={styles.status}>已选 {blocks.size} 块</span>
      </header>
      <div className={styles.colorBlockBody}>
        <div className={styles.colorBlockStage}>
          <canvas ref={canvas} aria-label="点击立绘选择部位" onPointerDown={startDrag} onPointerMove={moveDrag}
            onPointerCancel={() => { drag.current = undefined; }} onPointerUp={finishPick} />
          <div className={styles.colorBlockZoom}>
            <Button size="small" onClick={() => zoomBy(.5)}>缩小</Button>
            <Button size="small" aria-label="重置缩放" onClick={() => zoomBy(0)}>{Math.round(zoom * 100)}%</Button>
            <Button size="small" onClick={() => zoomBy(2)}>放大</Button>
            <Button size="small" onClick={() => setPlain(!plain)}>{plain ? '显示标记' : '查看原图'}</Button>
          </div>
        </div>
        <div className={styles.colorBlockOptions}>
          <strong>点击发束或眉毛</strong>
          <small>绿色为选中范围，再点一次取消。可以连选多块，放大后拖动查看细节。</small>
          <div className={styles.colorBlockGroups}>
            {(['hair', 'brow'] as const).map(key => {
              const items = data.models.flatMap(model => model.rows.filter(row => row.value === key));
              const all = items.length && items.every(row => blocks.has(row));
              return <Button key={key} disabled={!items.length} onClick={() => toggleBlocks(items)}>
                {all ? '取消' : '全选'}{labels[key]}
              </Button>;
            })}
          </div>
          {selected && <div className={styles.colorBlockArea}>
            <strong>{selected.value === 'hair' ? labels.hair : labels.brow} · {blocks.has(selected) ? '已选中' : '未选中'}</strong>
            {selection.hits.length > 1 && <>
              <small>发束重叠时，换一层查看橙色范围，再决定是否选中。</small>
              <Button size="small" onClick={() => {
                setSelection({ ...selection, at: (selection.at + 1) % selection.hits.length });
                setReveal(true);
                setPlain(false);
              }}>换一层 {selection.at + 1} / {selection.hits.length}</Button>
            </>}
            <Button onClick={() => toggleBlocks([selected])}>{blocks.has(selected) ? '取消这一块' : '选中这一块'}</Button>
          </div>}
          <div className={styles.colorBlockGroups}>
            <Button disabled={!undo.length} onClick={() => {
              setBlocks(undo[undo.length - 1]);
              setUndo(undo.slice(0, -1));
              setReveal(false);
              setPlain(false);
              setError('');
            }}>撤销</Button>
            <Button disabled={!blocks.size} onClick={() => toggleBlocks([...blocks])}>清空选块</Button>
          </div>
          {error && <small role="alert">{error}</small>}
        </div>
      </div>
      <footer className={styles.walkFooter}>
        <small>选块随本句发色保存，未选部分保留原色。</small>
        <Button onClick={onClose}>返回</Button>
        <Button disabled={!blocks.size} appearance="primary" onClick={applyBlocks}>使用选块</Button>
      </footer>
    </DialogSurface>
  </Dialog>;
}
