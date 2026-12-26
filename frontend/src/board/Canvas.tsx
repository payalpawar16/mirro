import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Arrow, Ellipse, Group, Layer, Line, Rect, Stage, Text, Transformer } from "react-konva";
import type Konva from "konva";
import type * as Y from "yjs";
import {
  SIZES, addObject, connectorPoints, removeObject, updateObject,
  type BoardObject, type ObjectType,
} from "./model";
import type { Peer } from "./useBoardSession";

export type Tool = "select" | ObjectType;

export interface View {
  x: number;
  y: number;
  scale: number;
}

interface Props {
  doc: Y.Doc;
  awareness: { setLocalStateField(field: string, value: unknown): void };
  objects: BoardObject[];
  peers: Peer[];
  editable: boolean;
  tool: Tool;
  setTool(tool: Tool): void;
  selectedId: string | null;
  setSelectedId(id: string | null): void;
  view: View;
  setView(view: View): void;
  size: { width: number; height: number };
}

const MIN_SCALE = 0.05;
const MAX_SCALE = 5;

export function Canvas(props: Props) {
  const { doc, awareness, objects, peers, editable, tool, setTool, selectedId, setSelectedId, view, setView, size } = props;
  const stageRef = useRef<Konva.Stage>(null);
  const transformerRef = useRef<Konva.Transformer>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [connectFrom, setConnectFrom] = useState<string | null>(null);
  const lastCursor = useRef(0);
  const lastDrag = useRef(0);

  const byId = useMemo(() => new Map(objects.map((o) => [o.id, o])), [objects]);
  // drawing order: frames at the bottom, then connectors, then everything else on top
  const ordered = useMemo(
    () => [
      ...objects.filter((o) => o.type === "frame"),
      ...objects.filter((o) => o.type === "connector"),
      ...objects.filter((o) => o.type !== "frame" && o.type !== "connector"),
    ],
    [objects],
  );

  // --- attach the resize handles to the selected shape ---
  useEffect(() => {
    const transformer = transformerRef.current;
    const stage = stageRef.current;
    if (!transformer || !stage) return;
    const selected = selectedId ? byId.get(selectedId) : undefined;
    const node = selected && selected.type !== "connector" && editable ? stage.findOne(`#obj-${selectedId}`) : null;
    transformer.nodes(node ? [node] : []);
    transformer.getLayer()?.batchDraw();
  }, [selectedId, byId, editable, objects]);

  useEffect(() => {
    if (tool !== "connector") setConnectFrom(null);
  }, [tool]);

  // --- zoom around the mouse pointer ---
  const onWheel = useCallback(
    (event: Konva.KonvaEventObject<WheelEvent>) => {
      event.evt.preventDefault();
      const stage = stageRef.current;
      const pointer = stage?.getPointerPosition();
      if (!stage || !pointer) return;
      const factor = event.evt.deltaY > 0 ? 1 / 1.1 : 1.1;
      const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, view.scale * factor));
      const worldX = (pointer.x - view.x) / view.scale;
      const worldY = (pointer.y - view.y) / view.scale;
      setView({ scale, x: pointer.x - worldX * scale, y: pointer.y - worldY * scale });
    },
    [view, setView],
  );

  const worldPointer = (): { x: number; y: number } | null => {
    const stage = stageRef.current;
    const p = stage?.getRelativePointerPosition();
    return p ? { x: p.x, y: p.y } : null;
  };

  // --- creating objects: click on empty canvas with a creation tool ---
  const onStageClick = (event: Konva.KonvaEventObject<MouseEvent | TouchEvent>) => {
    const onEmpty = event.target === stageRef.current;
    if (tool === "select") {
      if (onEmpty) setSelectedId(null);
      return;
    }
    if (!editable || tool === "connector" || !onEmpty) return;
    const point = worldPointer();
    if (!point) return;
    const [w, h] = SIZES[tool];
    const id = addObject(doc, {
      type: tool,
      x: Math.round(point.x - w / 2),
      y: Math.round(point.y - h / 2),
      w,
      h,
      text: "",
      ...(tool === "sticky" ? { color: "#ffe066" } : {}),
    });
    setTool("select");
    setSelectedId(id);
    if (tool === "sticky" || tool === "text" || tool === "rect" || tool === "ellipse" || tool === "frame") setEditingId(id);
  };

  const onObjectClick = (o: BoardObject) => {
    if (tool === "connector" && editable) {
      if (o.type === "connector") return;
      if (!connectFrom) {
        setConnectFrom(o.id);
      } else if (connectFrom !== o.id) {
        const a = byId.get(connectFrom);
        if (a) {
          const [x1, y1, x2, y2] = connectorPoints(
            { id: "", type: "connector", x: 0, y: 0, w: 0, h: 0, text: "", fromId: a.id, toId: o.id },
            byId,
          );
          addObject(doc, {
            type: "connector", fromId: a.id, toId: o.id, text: "",
            x: Math.round(x1), y: Math.round(y1), w: Math.round(x2 - x1), h: Math.round(y2 - y1),
          });
        }
        setConnectFrom(null);
        setTool("select");
      }
      return;
    }
    if (tool === "select") setSelectedId(o.id);
  };

  // --- keyboard ---
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (target.tagName === "TEXTAREA" || target.tagName === "INPUT") return;
      if ((event.key === "Delete" || event.key === "Backspace") && selectedId && editable) {
        removeObject(doc, selectedId);
        setSelectedId(null);
        event.preventDefault();
      } else if (event.key === "Escape") {
        setTool("select");
        setSelectedId(null);
        setConnectFrom(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [doc, selectedId, editable, setSelectedId, setTool]);

  // --- cursor sharing (throttled) ---
  const onMouseMove = () => {
    const now = performance.now();
    if (now - lastCursor.current < 40) return;
    lastCursor.current = now;
    const point = worldPointer();
    if (point) awareness.setLocalStateField("cursor", point);
  };

  const editing = editingId ? byId.get(editingId) : undefined;

  return (
    <div className="canvas-wrap" style={{ width: size.width, height: size.height }}>
      <Stage
        ref={stageRef}
        width={size.width}
        height={size.height}
        x={view.x}
        y={view.y}
        scaleX={view.scale}
        scaleY={view.scale}
        draggable={tool === "select"}
        onDragEnd={(e) => {
          if (e.target === stageRef.current) setView({ ...view, x: e.target.x(), y: e.target.y() });
        }}
        onWheel={onWheel}
        onClick={onStageClick}
        onTap={onStageClick}
        onMouseMove={onMouseMove}
        onMouseLeave={() => awareness.setLocalStateField("cursor", null)}
        style={{ cursor: tool === "select" ? "default" : "crosshair" }}
      >
        <Layer>
          {ordered.map((o) => (
            <ObjectNode
              key={o.id}
              o={o}
              byId={byId}
              draggable={editable && tool === "select" && o.type !== "connector"}
              highlighted={o.id === connectFrom}
              onClick={() => onObjectClick(o)}
              onDblClick={() => editable && o.type !== "connector" && setEditingId(o.id)}
              onMove={(x, y, final) => {
                const now = performance.now();
                if (!final && now - lastDrag.current < 50) return;
                lastDrag.current = now;
                updateObject(doc, o.id, { x: Math.round(x), y: Math.round(y) });
              }}
            />
          ))}
          <Transformer
            ref={transformerRef}
            rotateEnabled={false}
            keepRatio={false}
            boundBoxFunc={(oldBox, newBox) => (newBox.width < 20 || newBox.height < 12 ? oldBox : newBox)}
            onTransformEnd={() => {
              const node = transformerRef.current?.nodes()[0];
              const id = selectedId;
              if (!node || !id) return;
              const o = byId.get(id);
              if (!o) return;
              const w = Math.max(20, Math.round(o.w * node.scaleX()));
              const h = Math.max(12, Math.round(o.h * node.scaleY()));
              node.scaleX(1);
              node.scaleY(1);
              updateObject(doc, id, { x: Math.round(node.x()), y: Math.round(node.y()), w, h });
            }}
          />
        </Layer>
        <Layer listening={false}>
          {peers.map((p) =>
            p.cursor ? (
              <Group key={p.clientId} x={p.cursor.x} y={p.cursor.y} scaleX={1 / view.scale} scaleY={1 / view.scale}>
                <Line points={[0, 0, 0, 16, 4, 12, 9, 12]} closed fill={p.color} stroke="white" strokeWidth={1} />
                <Rect x={12} y={14} width={Math.max(30, p.name.length * 7 + 10)} height={18} fill={p.color} cornerRadius={4} />
                <Text x={17} y={18} text={p.name} fontSize={11} fill="white" />
              </Group>
            ) : null,
          )}
        </Layer>
      </Stage>
      {editing && editable && (
        <TextEditor
          key={editing.id}
          o={editing}
          view={view}
          onDone={(text) => {
            if (text !== null && text !== editing.text) updateObject(doc, editing.id, { text });
            setEditingId(null);
          }}
        />
      )}
      {tool === "connector" && (
        <div className="hint">{connectFrom ? "Now click the second shape" : "Click the first shape"}</div>
      )}
    </div>
  );
}

function TextEditor({ o, view, onDone }: { o: BoardObject; view: View; onDone(text: string | null): void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const fontSize = (o.type === "text" ? 20 : 16) * view.scale;
  return (
    <textarea
      ref={ref}
      className="text-editor"
      defaultValue={o.text}
      style={{
        left: view.x + o.x * view.scale,
        top: view.y + o.y * view.scale,
        width: Math.max(60, o.w * view.scale),
        height: Math.max(30, o.h * view.scale),
        fontSize,
      }}
      onBlur={(e) => onDone(e.currentTarget.value)}
      onKeyDown={(e) => {
        if (e.key === "Escape") onDone(null);
        if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) onDone(e.currentTarget.value);
        e.stopPropagation();
      }}
    />
  );
}

interface NodeProps {
  o: BoardObject;
  byId: Map<string, BoardObject>;
  draggable: boolean;
  highlighted: boolean;
  onClick(): void;
  onDblClick(): void;
  onMove(x: number, y: number, final: boolean): void;
}

function ObjectNode({ o, byId, draggable, highlighted, onClick, onDblClick, onMove }: NodeProps) {
  if (o.type === "connector") {
    const [x1, y1, x2, y2] = connectorPoints(o, byId);
    return (
      <Arrow
        id={`obj-${o.id}`}
        points={[x1, y1, x2, y2]}
        stroke={o.color ?? "#6d5efc"}
        fill={o.color ?? "#6d5efc"}
        strokeWidth={2}
        pointerLength={10}
        pointerWidth={10}
        hitStrokeWidth={14}
        onClick={onClick}
        onTap={onClick}
      />
    );
  }
  const outline = highlighted ? "#6d5efc" : undefined;
  return (
    <Group
      id={`obj-${o.id}`}
      x={o.x}
      y={o.y}
      draggable={draggable}
      onClick={onClick}
      onTap={onClick}
      onDblClick={onDblClick}
      onDblTap={onDblClick}
      onDragMove={(e) => onMove(e.target.x(), e.target.y(), false)}
      onDragEnd={(e) => onMove(e.target.x(), e.target.y(), true)}
    >
      {o.type === "sticky" && (
        <>
          <Rect width={o.w} height={o.h} fill={o.color ?? "#ffe066"} stroke={outline} cornerRadius={6} shadowColor="#1e1b4b" shadowBlur={12} shadowOpacity={0.2} shadowOffset={{ x: 3, y: 5 }} />
          <Text text={o.text} width={o.w} height={o.h} padding={10} fontSize={16} fill="#1f2937" />
        </>
      )}
      {o.type === "rect" && (
        <>
          <Rect width={o.w} height={o.h} fill={o.color ?? "#eef2ff"} stroke={outline ?? "#6366f1"} strokeWidth={2.5} cornerRadius={10} />
          <Text text={o.text} width={o.w} height={o.h} padding={8} fontSize={16} align="center" verticalAlign="middle" fill="#1f2937" />
        </>
      )}
      {o.type === "ellipse" && (
        <>
          <Ellipse x={o.w / 2} y={o.h / 2} radiusX={o.w / 2} radiusY={o.h / 2} fill={o.color ?? "#fce7f3"} stroke={outline ?? "#ec4899"} strokeWidth={2.5} />
          <Text text={o.text} width={o.w} height={o.h} padding={14} fontSize={16} align="center" verticalAlign="middle" fill="#1f2937" />
        </>
      )}
      {o.type === "text" && (
        <>
          <Rect width={o.w} height={o.h} stroke={outline} dash={[4, 4]} />
          <Text text={o.text || "Text"} width={o.w} height={o.h} fontSize={20} fill={o.text ? "#111827" : "#9ca3af"} />
        </>
      )}
      {o.type === "frame" && (
        <>
          <Rect width={o.w} height={o.h} fill="rgba(109,94,252,0.06)" stroke={outline ?? "#8b7dff"} strokeWidth={2} cornerRadius={12} dash={[10, 6]} />
          <Text y={-22} text={o.text || "Frame"} width={o.w} fontSize={15} fontStyle="bold" fill="#6d5efc" />
        </>
      )}
    </Group>
  );
}
