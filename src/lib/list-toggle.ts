/**
 * Alternancia de listas (viñetas / numerada) restringida a la selección.
 *
 * Los comandos `toggleBulletList`/`toggleOrderedList` de TipTap trabajan por
 * bloques completos: al seleccionar parte de un párrafo lo convierten entero,
 * al cambiar el tipo modifican toda la lista padre y al quitar la lista
 * levantan el ítem completo. Este módulo divide los bordes de la selección,
 * extrae solo los ítems seleccionados y envuelve únicamente los bloques
 * seleccionados, devolviendo una sola transacción (un solo paso de deshacer).
 */
import { EditorState, TextSelection } from "@tiptap/pm/state";
import type { Transaction } from "@tiptap/pm/state";
import { Fragment } from "@tiptap/pm/model";
import type { Node as ProseMirrorNode, ResolvedPos } from "@tiptap/pm/model";
import { canJoin } from "@tiptap/pm/transform";

export type ListToggleKind = "bulletList" | "orderedList";

interface InlineRange {
  start: number | null;
  end: number | null;
}

interface RangePiece {
  from: number;
  to: number;
}

interface ListItemInfo {
  index: number;
  node: ProseMirrorNode;
  pos: number;
}

interface OrderedSplitInfo {
  listPos: number;
  itemIndex: number;
  seq: number[];
}

interface SelectedItem {
  pos: number;
  node: ProseMirrorNode;
  start: number;
}

function ancestorListType(doc: ProseMirrorNode, pos: number): string | null {
  const $pos = doc.resolve(pos);
  for (let depth = $pos.depth; depth >= 1; depth--) {
    const name = $pos.node(depth).type.name;
    if (name === "bulletList" || name === "orderedList") return name;
  }
  return null;
}

/** ¿Todo el texto seleccionado está ya dentro de listas del tipo indicado? */
function selectionAllInList(
  doc: ProseMirrorNode,
  from: number,
  to: number,
  target: string,
): boolean {
  let count = 0;
  let all = true;
  doc.nodesBetween(from, to, (node, pos) => {
    if (!all) return false;
    if (node.isTextblock) {
      const contentStart = pos + 1;
      const contentEnd = pos + node.nodeSize - 1;
      if (from < contentEnd && to > contentStart) {
        count++;
        const listType = ancestorListType(doc, Math.max(from, contentStart));
        if (listType !== target) all = false;
      }
      return false;
    }
    return true;
  });
  return count > 0 && all;
}

/** Posiciones absolutas del primer y último bloque con contenido en línea. */
function nodeInlineRange(node: ProseMirrorNode, nodePos: number): InlineRange {
  if (node.isTextblock) {
    return { start: nodePos + 1, end: nodePos + 1 + node.content.size };
  }
  let start: number | null = null;
  let end: number | null = null;
  node.descendants((child, rel) => {
    if (child.isTextblock) {
      const absStart = nodePos + 2 + rel;
      const absEnd = absStart + child.content.size;
      if (start === null) start = absStart;
      end = absEnd;
      return false;
    }
    return true;
  });
  return { start, end };
}

function nextInlineStart(doc: ProseMirrorNode, pos: number): number | null {
  let result: number | null = null;
  doc.descendants((node, p) => {
    if (result !== null) return false;
    if (node.isTextblock) {
      const contentStart = p + 1;
      if (contentStart > pos) {
        result = contentStart;
        return false;
      }
      return false;
    }
    return true;
  });
  return result;
}

function previousInlineEnd(doc: ProseMirrorNode, pos: number): number | null {
  let result: number | null = null;
  doc.descendants((node, p) => {
    if (node.isTextblock) {
      const contentStart = p + 1;
      const contentEnd = contentStart + node.content.size;
      if (contentStart < pos && contentEnd <= pos) {
        if (result === null || contentEnd > result) result = contentEnd;
      }
      return false;
    }
    return true;
  });
  return result;
}

/**
 * Divide la selección en tramos que no cruzan los límites de una cita: cada
 * cita se procesa en su propio contenedor y el texto de fuera en el suyo.
 */
function collectPieces(doc: ProseMirrorNode, from: number, to: number): RangePiece[] {
  const pieces: RangePiece[] = [];

  function walk(container: ProseMirrorNode, contentStart: number, rangeFrom: number, rangeTo: number) {
    let currentStart: number | null = null;
    let currentEnd: number | null = null;
    let offset = contentStart;
    const flush = () => {
      if (currentStart !== null && currentEnd !== null && currentStart < currentEnd) {
        pieces.push({ from: currentStart, to: currentEnd });
      }
      currentStart = null;
      currentEnd = null;
    };

    for (let i = 0; i < container.childCount; i++) {
      const child = container.child(i);
      const childPos = offset;
      const childEnd = childPos + child.nodeSize;
      offset = childEnd;

      if (child.type.name === "blockquote") {
        const inline = nodeInlineRange(child, childPos);
        if (inline.start === null || inline.end === null) continue;
        const quoteFrom = Math.max(rangeFrom, inline.start);
        const quoteTo = Math.min(rangeTo, inline.end);
        if (quoteFrom < quoteTo) {
          flush();
          walk(child, childPos + 1, quoteFrom, quoteTo);
        }
        continue;
      }

      const overlaps = rangeFrom < childEnd && rangeTo > childPos;
      if (!overlaps) {
        if (childPos >= rangeTo) flush();
        continue;
      }

      const inline = nodeInlineRange(child, childPos);
      if (inline.start === null || inline.end === null) continue;
      const segStart = rangeFrom > childPos ? rangeFrom : inline.start;
      const segEnd = rangeTo < childEnd ? rangeTo : inline.end;
      if (segStart >= segEnd) continue;

      if (currentStart === null) {
        currentStart = segStart;
        currentEnd = segEnd;
      } else {
        if (segStart < currentStart) currentStart = segStart;
        if (currentEnd === null || segEnd > currentEnd) currentEnd = segEnd;
      }
    }
    flush();
  }

  walk(doc, 0, from, to);
  return pieces;
}

function toggleListInRange(
  state: EditorState,
  listType: ListToggleKind,
): Transaction | null {
  if (!(state.selection instanceof TextSelection) || state.selection.empty) return null;
  const from = state.selection.from;
  const to = state.selection.to;
  const schema = state.schema;
  const targetType = schema.nodes[listType];
  if (!targetType) return null;

  const removeMode = selectionAllInList(state.doc, from, to, listType);
  const steps: Transaction["steps"][number][] = [];
  let ws = state;
  let f = from;
  let t = to;

  // Orden original de cada ítem de listas numeradas. Los cortes de un ítem
  // crean fragmentos que comparten número para no saltar la numeración.
  const ordinalMap = new Map<number, number>();

  function getListItems(listNode: ProseMirrorNode, listPos: number): ListItemInfo[] {
    const items: ListItemInfo[] = [];
    let offset = listPos + 1;
    for (let i = 0; i < listNode.childCount; i++) {
      const child = listNode.child(i);
      items.push({ index: i, node: child, pos: offset });
      offset += child.nodeSize;
    }
    return items;
  }

  function getOrdinalSeq(listNode: ProseMirrorNode, listPos: number): number[] {
    const items = getListItems(listNode, listPos);
    if (listNode.type.name !== "orderedList") return items.map((item) => item.index);
    let seq = items.map((item) => ordinalMap.get(item.pos));
    if (seq.some((value) => value === undefined)) {
      seq = items.map((_, idx) => (listNode.attrs.start ?? 1) + idx);
    }
    const result = seq.map((value, idx) => {
      const ordinal = value ?? idx + 1;
      ordinalMap.set(items[idx].pos, ordinal);
      return ordinal;
    });
    return result;
  }

  function orderedListInfoAt($resolved: ResolvedPos, pos: number): OrderedSplitInfo | null {
    let itemDepth = -1;
    for (let depth = $resolved.depth; depth >= 1; depth--) {
      if ($resolved.node(depth).type.name === "listItem") {
        itemDepth = depth;
        break;
      }
    }
    if (itemDepth < 1) return null;
    const listNode = $resolved.node(itemDepth - 1);
    if (!listNode || listNode.type.name !== "orderedList") return null;
    const listPos = $resolved.before(itemDepth - 1);
    const items = getListItems(listNode, listPos);
    const itemIndex = items.findIndex(
      (item) => pos >= item.pos && pos <= item.pos + item.node.nodeSize,
    );
    if (itemIndex < 0) return null;
    return { listPos, itemIndex, seq: getOrdinalSeq(listNode, listPos) };
  }

  function applyOrderedSplitTracker(tr: Transaction, info: OrderedSplitInfo | null) {
    if (!info) return;
    const newSeq = info.seq.slice();
    newSeq.splice(info.itemIndex + 1, 0, info.seq[info.itemIndex]);
    const oldEntries = [...ordinalMap.entries()];
    ordinalMap.clear();
    for (const [pos, ordinal] of oldEntries) {
      ordinalMap.set(tr.mapping.map(pos, 1), ordinal);
    }
    const newList = tr.doc.nodeAt(info.listPos);
    if (newList) {
      const items = getListItems(newList, info.listPos);
      items.forEach((item, idx) => {
        if (newSeq[idx] !== undefined) ordinalMap.set(item.pos, newSeq[idx]);
      });
    }
  }

  function applyTr(tr: Transaction | null): boolean {
    if (!tr || tr.steps.length === 0) return false;
    steps.push(...tr.steps);
    ws = ws.apply(tr);
    return true;
  }

  function setSelectionOn(tr: Transaction, start: number, end: number) {
    try {
      if (
        start < end &&
        start >= 0 &&
        end <= tr.doc.content.size &&
        tr.doc.resolve(start).parent.inlineContent &&
        tr.doc.resolve(end).parent.inlineContent
      ) {
        tr.setSelection(TextSelection.create(tr.doc, start, end));
      }
    } catch {
      // La selección final se fija al construir la transacción completa.
    }
  }

  function splitAt(pos: number, side: "start" | "end") {
    const $pos = ws.doc.resolve(pos);
    if (!$pos.parent.isTextblock) return;
    const offset = $pos.parentOffset;
    const size = $pos.parent.content.size;

    if (offset > 0 && offset < size) {
      let depth = 1;
      for (let d = $pos.depth - 1; d >= 1; d--) {
        if ($pos.node(d).type.name === "listItem") depth++;
        else break;
      }
      const orderedInfo = depth > 1 ? orderedListInfoAt($pos, pos) : null;
      const tr = ws.tr;
      tr.split(pos, depth);
      const nf = tr.mapping.map(f, 1);
      const nt = tr.mapping.map(t, -1);
      setSelectionOn(tr, nf, nt);
      applyOrderedSplitTracker(tr, orderedInfo);
      applyTr(tr);
      f = nf;
      t = nt;
      return;
    }

    const isStart = side === "start";
    if (isStart ? offset !== 0 : offset !== size) return;
    const boundary = isStart ? pos - 1 : pos + 1;
    if (boundary < 0 || boundary > ws.doc.content.size) return;
    const $boundary = ws.doc.resolve(boundary);
    if ($boundary.parent.type.name !== "listItem") return;
    if (isStart ? !($boundary.parentOffset > 0) : !($boundary.parentOffset < $boundary.parent.content.size)) {
      return;
    }
    const orderedInfo = orderedListInfoAt($boundary, boundary);
    const tr = ws.tr;
    tr.split(boundary, 1);
    const nf = tr.mapping.map(f, 1);
    const nt = tr.mapping.map(t, -1);
    setSelectionOn(tr, nf, nt);
    applyOrderedSplitTracker(tr, orderedInfo);
    applyTr(tr);
    f = nf;
    t = nt;
  }

  splitAt(t, "end");
  splitAt(f, "start");

  function findSelectedItem(doc: ProseMirrorNode, ff: number, tt: number): SelectedItem | null {
    let found: SelectedItem | null = null;
    doc.descendants((node, pos) => {
      if (found) return false;
      if (node.type.name === "listItem") {
        const inline = nodeInlineRange(node, pos);
        if (inline.start !== null && inline.end !== null && inline.start >= ff && inline.end <= tt) {
          found = { pos, node, start: inline.start };
          return false;
        }
      }
      return true;
    });
    return found;
  }

  /**
   * Quita un ítem de su lista moviendo sus bloques al contenedor padre y
   * dejando antes/después las listas hermanas. Funciona también en listas
   * anidadas sin alterar el ítem exterior.
   */
  function liftItem(item: SelectedItem): boolean {
    const itemPos = item.pos;
    const $p = ws.doc.resolve(itemPos + 2);
    let itemDepth = -1;
    let listDepth = -1;
    for (let d = $p.depth; d >= 1; d--) {
      const name = $p.node(d).type.name;
      if (itemDepth < 0 && name === "listItem") itemDepth = d;
      else if (itemDepth >= 0 && (name === "bulletList" || name === "orderedList")) {
        listDepth = d;
        break;
      }
    }
    if (itemDepth < 0 || listDepth < 0) return false;
    const listNode = $p.node(listDepth);
    const listPos = $p.before(listDepth);
    let offset = listPos + 1;
    let childIndex = -1;
    let itemNode: ProseMirrorNode | null = null;
    for (let i = 0; i < listNode.childCount; i++) {
      const child = listNode.child(i);
      if (offset === itemPos) {
        childIndex = i;
        itemNode = child;
        break;
      }
      offset += child.nodeSize;
    }
    if (childIndex < 0 || !itemNode) return false;

    const isOrdered = listNode.type.name === "orderedList";
    const seq = isOrdered ? getOrdinalSeq(listNode, listPos) : [];
    const itemContentOffset = itemPos - (listPos + 1);
    const beforeContent = listNode.content.cut(0, itemContentOffset);
    const afterContent = listNode.content.cut(itemContentOffset + itemNode.nodeSize);
    let beforeList: ProseMirrorNode | null = null;
    if (beforeContent.size > 0) {
      if (isOrdered) {
        const attrs = { ...listNode.attrs, start: seq[0] ?? listNode.attrs.start ?? 1 };
        beforeList = listNode.type.create(attrs, beforeContent);
      } else {
        beforeList = listNode.copy(beforeContent);
      }
    }
    let afterList: ProseMirrorNode | null = null;
    if (afterContent.size > 0) {
      if (isOrdered) {
        const nextOrdinal = seq[childIndex + 1];
        const attrs = {
          ...listNode.attrs,
          start: nextOrdinal !== undefined ? nextOrdinal : (listNode.attrs.start ?? 1) + childIndex + 1,
        };
        afterList = listNode.type.create(attrs, afterContent);
      } else {
        afterList = listNode.copy(afterContent);
      }
    }

    const replacement: ProseMirrorNode[] = [];
    if (beforeList) replacement.push(beforeList);
    for (let i = 0; i < itemNode.childCount; i++) replacement.push(itemNode.child(i));
    if (afterList) replacement.push(afterList);

    const beforeSize = beforeList ? beforeList.nodeSize : 0;
    const itemDelta = listPos + beforeSize - (itemPos + 1);
    const oldAfterStart = itemPos + itemNode.nodeSize;
    const newAfterContentStart = afterList ? listPos + beforeSize + itemNode.content.size + 1 : 0;
    const afterDelta = afterList ? newAfterContentStart - oldAfterStart : 0;
    const listEnd = listPos + listNode.nodeSize;
    const itemContentStart = itemPos + 1;
    const itemContentEnd = itemPos + itemNode.nodeSize - 1;

    const mapPos = (pos: number): number | null => {
      if (pos >= itemContentStart && pos <= itemContentEnd) return pos + itemDelta;
      if (pos > listPos && pos < itemPos) return pos;
      if (afterList && pos >= oldAfterStart && pos < listEnd) return pos + afterDelta;
      return null;
    };

    const tr = ws.tr;
    try {
      tr.replaceWith(listPos, listEnd, Fragment.fromArray(replacement));
    } catch {
      return false;
    }

    if (isOrdered) {
      const oldEntries = [...ordinalMap.entries()];
      ordinalMap.clear();
      for (const [pos, ordinal] of oldEntries) {
        if (pos >= listPos && pos < listEnd) continue;
        ordinalMap.set(tr.mapping.map(pos, 1), ordinal);
      }
      if (beforeList) {
        const beforeItems = getListItems(beforeList, listPos);
        beforeItems.forEach((entry, idx) => ordinalMap.set(entry.pos, seq[idx]));
      }
      if (afterList) {
        const afterPos = listPos + beforeSize + itemNode.content.size;
        const afterItems = getListItems(afterList, afterPos);
        const afterSeq = seq.slice(childIndex + 1);
        afterItems.forEach((entry, idx) => {
          if (afterSeq[idx] !== undefined) ordinalMap.set(entry.pos, afterSeq[idx]);
        });
      }
    }

    const mappedF = mapPos(f);
    const mappedT = mapPos(t);
    const nf = mappedF !== null ? mappedF : tr.mapping.map(f, 1);
    const nt = mappedT !== null ? mappedT : tr.mapping.map(t, -1);
    if (nf < 0 || nt > tr.doc.content.size || nf >= nt) return false;
    setSelectionOn(tr, nf, nt);
    applyTr(tr);
    f = nf;
    t = nt;
    return true;
  }

  let liftGuard = 0;
  while (liftGuard++ < 1000) {
    const item = findSelectedItem(ws.doc, f, t);
    if (!item) break;
    if (!liftItem(item)) break;
  }

  function wrapSelectedBlocks(ff: number, tt: number): boolean {
    const $f = ws.doc.resolve(ff);
    const $t = ws.doc.resolve(tt);
    if (!$f.parent.isTextblock || !$t.parent.isTextblock) return false;
    const containerDepth = $f.depth - 1;
    if ($t.depth - 1 !== containerDepth) return false;
    if (containerDepth >= 1 && $f.before(containerDepth) !== $t.before(containerDepth)) return false;
    if ($f.parentOffset !== 0 || $t.parentOffset !== $t.parent.content.size) return false;

    const container = $f.node(containerDepth);
    const blockDepth = $f.depth;
    const firstIdx = $f.index(containerDepth);
    const lastIdx = $t.index(containerDepth);
    if (firstIdx > lastIdx) return false;
    const rangeStart = $f.before(blockDepth);
    const rangeEnd = $t.after(blockDepth);
    const listItemType = schema.nodes.listItem;
    const paragraphType = schema.nodes.paragraph;
    if (!listItemType || !paragraphType) return false;

    const items: ProseMirrorNode[] = [];
    for (let i = firstIdx; i <= lastIdx; i++) {
      const block = container.child(i);
      if (block.isTextblock) {
        const inner =
          block.type.name === "paragraph"
            ? block
            : paragraphType.create(null, block.content, block.marks);
        items.push(listItemType.create(null, Fragment.from(inner)));
      } else if (items.length > 0) {
        const last = items[items.length - 1];
        items[items.length - 1] = last.copy(last.content.append(Fragment.from(block)));
      } else {
        items.push(listItemType.create(null, Fragment.from([paragraphType.create(), block])));
      }
    }
    if (items.length === 0) return false;

    let listNode: ProseMirrorNode;
    try {
      listNode = targetType.create(null, Fragment.from(items));
    } catch {
      return false;
    }

    const tr = ws.tr;
    try {
      tr.replaceWith(rangeStart, rangeEnd, listNode);
    } catch {
      return false;
    }
    const newRange = nodeInlineRange(listNode, rangeStart);
    if (newRange.start === null || newRange.end === null) return false;
    const nf = newRange.start;
    const nt = newRange.end;
    setSelectionOn(tr, nf, nt);
    applyTr(tr);
    f = nf;
    t = nt;

    // Une con listas adyacentes del mismo tipo para no dejar dos listas seguidas.
    let joined = true;
    let joinGuard = 0;
    while (joined && joinGuard++ < 10) {
      joined = false;
      const $at = ws.doc.resolve(Math.min(f, ws.doc.content.size));
      let listPos = -1;
      let listTypeName: string | null = null;
      for (let d = $at.depth; d >= 1; d--) {
        const name = $at.node(d).type.name;
        if (name === "bulletList" || name === "orderedList") {
          listPos = $at.before(d);
          listTypeName = name;
          break;
        }
      }
      if (listPos < 0 || listTypeName !== listType) break;
      const list = ws.doc.nodeAt(listPos);
      if (!list) break;
      const after = listPos + list.nodeSize;
      const $list = ws.doc.resolve(listPos);
      const parent = $list.parent;
      const idx = $list.index();
      const prev = idx > 0 ? parent.child(idx - 1) : null;
      const next = idx + 1 < parent.childCount ? parent.child(idx + 1) : null;

      if (prev && prev.type === list.type && canJoin(ws.doc, listPos)) {
        const jtr = ws.tr.join(listPos);
        const nf2 = jtr.mapping.map(f, 1);
        const nt2 = jtr.mapping.map(t, -1);
        setSelectionOn(jtr, nf2, nt2);
        applyTr(jtr);
        f = nf2;
        t = nt2;
        joined = true;
        continue;
      }
      if (next && next.type === list.type && canJoin(ws.doc, after)) {
        const jtr = ws.tr.join(after);
        const nf2 = jtr.mapping.map(f, 1);
        const nt2 = jtr.mapping.map(t, -1);
        setSelectionOn(jtr, nf2, nt2);
        applyTr(jtr);
        f = nf2;
        t = nt2;
        joined = true;
        continue;
      }
    }
    return true;
  }

  if (!removeMode) {
    if (!wrapSelectedBlocks(f, t)) return null;
  }

  const finalTr = state.tr;
  for (const step of steps) finalTr.step(step);
  setSelectionOn(finalTr, f, t);
  return finalTr.docChanged ? finalTr : null;
}

/**
 * Devuelve una transacción que aplica el toggle de lista solo al texto
 * seleccionado, o null si la selección está vacía/no es de texto o no se
 * puede resolver con esta estrategia (el llamador usa el comando estándar).
 */
export function toggleListInSelection(
  state: EditorState,
  listType: ListToggleKind,
): Transaction | null {
  if (!(state.selection instanceof TextSelection) || state.selection.empty) return null;
  if (!state.schema.nodes[listType]) return null;

  let from = state.selection.from;
  let to = state.selection.to;

  // Una selección que acaba en el inicio del bloque siguiente (o empieza en el
  // fin del anterior) no debe arrastrar ese bloque vecino.
  const $from = state.doc.resolve(from);
  if ($from.parent.isTextblock && $from.parentOffset === $from.parent.content.size) {
    const next = nextInlineStart(state.doc, from);
    if (next !== null && next <= to) from = next;
  }
  const $to = state.doc.resolve(to);
  if ($to.parent.isTextblock && $to.parentOffset === 0) {
    const prev = previousInlineEnd(state.doc, to);
    if (prev !== null && prev >= from && prev < to) to = prev;
  }
  if (from >= to) return null;
  try {
    if (!state.doc.resolve(from).parent.inlineContent || !state.doc.resolve(to).parent.inlineContent) {
      return null;
    }
  } catch {
    return null;
  }

  const pieces = collectPieces(state.doc, from, to);
  if (pieces.length === 0) return null;

  let workingDoc = state.doc;
  const allSteps: Transaction["steps"][number][] = [];
  let overallStart: number | null = null;
  let overallEnd = 0;

  // De derecha a izquierda: editar un tramo no invalida las posiciones de los
  // tramos que quedan a su izquierda.
  for (let i = pieces.length - 1; i >= 0; i--) {
    const piece = pieces[i];
    if (piece.from >= piece.to) continue;
    let tempState: EditorState;
    try {
      tempState = EditorState.create({
        doc: workingDoc,
        selection: TextSelection.create(workingDoc, piece.from, piece.to),
      });
    } catch {
      return null;
    }
    const pieceTr = toggleListInRange(tempState, listType);
    if (!pieceTr || !pieceTr.docChanged) return null;
    const afterState = tempState.apply(pieceTr);
    const pieceStart = afterState.selection.from;
    const pieceEnd = afterState.selection.to;
    if (overallStart === null) {
      overallStart = pieceStart;
      overallEnd = pieceEnd;
    } else {
      overallEnd = pieceTr.mapping.map(overallEnd, 1);
      overallStart = pieceStart;
    }
    allSteps.push(...pieceTr.steps);
    workingDoc = afterState.doc;
  }

  if (overallStart === null) return null;
  const finalTr = state.tr;
  for (const step of allSteps) finalTr.step(step);
  if (!finalTr.docChanged) return null;
  try {
    if (
      overallStart < overallEnd &&
      finalTr.doc.resolve(overallStart).parent.inlineContent &&
      finalTr.doc.resolve(overallEnd).parent.inlineContent
    ) {
      finalTr.setSelection(TextSelection.create(finalTr.doc, overallStart, overallEnd));
    }
  } catch {
    // Sin selección explícita: ProseMirror la mapea a partir de la original.
  }
  return finalTr;
}
