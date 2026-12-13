import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { Icon } from './icons.tsx';

/**
 * A list whose rows are reordered by dragging the grip at their left (or ArrowUp / ArrowDown on the focused grip). Only the
 * grip captures the pointer, so the rest of the page still scrolls. `onReorder` is called once, on drop.
 */
export function SortableList<T extends { id: string }>({
  items,
  label,
  render,
  onReorder,
}: {
  items: T[];
  label: (item: T) => string;
  render: (item: T) => ReactNode;
  onReorder: (ids: string[]) => void;
}) {
  const rows = useRef(new Map<string, HTMLLIElement>());
  const [drag, setDrag] = useState<{ id: string; dy: number; target: number } | null>(null);
  const start = useRef({ y: 0, index: 0 });
  const [announce, setAnnounce] = useState('');

  function targetIndex(id: string, dy: number): number {
    const index = items.findIndex((i) => i.id === id);
    const el = rows.current.get(id);
    if (!el) return index;
    const middle = el.offsetTop + el.offsetHeight / 2 + dy;
    let target = 0;
    items.forEach((other, i) => {
      if (other.id === id) return;
      const o = rows.current.get(other.id);
      if (o && o.offsetTop + o.offsetHeight / 2 < middle) target++;
    });
    return target;
  }

  function down(event: PointerEvent<HTMLButtonElement>, id: string, index: number) {
    event.currentTarget.setPointerCapture(event.pointerId);
    start.current = { y: event.clientY, index };
    setDrag({ id, dy: 0, target: index });
  }

  function move(event: PointerEvent<HTMLButtonElement>) {
    if (!drag) return;
    // Near the top or bottom of the screen the page scrolls, and the row keeps up with it.
    const edge = 80;
    const scroll = event.clientY < edge ? -12 : event.clientY > window.innerHeight - edge ? 12 : 0;
    if (scroll !== 0) {
      const before = window.scrollY;
      window.scrollBy(0, scroll);
      start.current = { ...start.current, y: start.current.y - (window.scrollY - before) };
    }
    const dy = event.clientY - start.current.y;
    setDrag({ id: drag.id, dy, target: targetIndex(drag.id, dy) });
  }

  function up() {
    if (!drag) return;
    const { id, target } = drag;
    setDrag(null);
    const from = items.findIndex((i) => i.id === id);
    if (target !== from) onReorder(moved(items, from, target));
  }

  function key(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const step = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const to = index + step;
    if (to < 0 || to >= items.length) return;
    const item = items[index]!;
    onReorder(moved(items, index, to));
    setAnnounce(`${label(item)} déplacé en position ${to + 1}`);
    // The row keeps the focus after React re-renders it at its new place.
    requestAnimationFrame(() => document.getElementById(`grip-${item.id}`)?.focus());
  }

  return (
    <>
      <ul className="list">
        {items.map((item, index) => {
          const dragging = drag?.id === item.id;
          // Rows between the start and the target make room by shifting one row's height.
          let shift = 0;
          if (drag && !dragging) {
            const from = items.findIndex((i) => i.id === drag.id);
            const height = rows.current.get(drag.id)?.offsetHeight ?? 0;
            if (from < index && index <= drag.target) shift = -height - 8;
            if (from > index && index >= drag.target) shift = height + 8;
          }
          return (
            <li
              key={item.id}
              ref={(el) => {
                if (el) rows.current.set(item.id, el);
                else rows.current.delete(item.id);
              }}
              className={`sortable-row${dragging ? ' dragging' : ''}`}
              style={{ transform: dragging ? `translateY(${drag.dy}px)` : shift ? `translateY(${shift}px)` : undefined }}
            >
              <button
                type="button"
                id={`grip-${item.id}`}
                className="drag-handle"
                aria-label={`Déplacer ${label(item)}`}
                onPointerDown={(e) => down(e, item.id, index)}
                onPointerMove={move}
                onPointerUp={up}
                onPointerCancel={() => setDrag(null)}
                onKeyDown={(e) => key(e, index)}
              >
                <Icon name="grip" />
              </button>
              <span className="sortable-label">{render(item)}</span>
            </li>
          );
        })}
      </ul>
      <p className="visually-hidden" aria-live="polite">
        {announce}
      </p>
    </>
  );
}

function moved<T extends { id: string }>(items: T[], from: number, to: number): string[] {
  const ids = items.map((i) => i.id);
  const [id] = ids.splice(from, 1);
  ids.splice(to, 0, id!);
  return ids;
}
