import dagre from "@dagrejs/dagre";
import type { DiagramPayload } from "@infra-plane/contracts";
import {
  type Edge as FlowEdge,
  type Node as FlowNode,
  Handle,
  MarkerType,
  type NodeProps,
  Position,
  ReactFlow,
} from "@xyflow/react";
import "@xyflow/react/dist/base.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { StatePill } from "./display-blocks";

type Node = DiagramPayload["nodes"][number];
type Direction = DiagramPayload["direction"];

const NODE_W = 168;
const NODE_H = 52;
/** Below this frame width the graph runs top to bottom. */
export const DIAGRAM_NARROW_PX = 520;

/** The layout direction for a frame width: the payload's own above the breakpoint, top to bottom below. */
export const directionFor = (width: number | null, preferred: Direction): Direction =>
  width !== null && width < DIAGRAM_NARROW_PX ? "TB" : preferred;

/** Automatic layered layout (dagre) of the structured graph; the page decides every position. */
export function layoutDiagram(payload: DiagramPayload, direction: Direction) {
  const g = new dagre.graphlib.Graph();
  g.setGraph({ rankdir: direction, nodesep: 24, ranksep: 56, marginx: 12, marginy: 12 });
  g.setDefaultEdgeLabel(() => ({}));
  for (const n of payload.nodes) g.setNode(n.id, { width: NODE_W, height: NODE_H });
  const ids = new Set(payload.nodes.map((n) => n.id));
  const edges = payload.edges.filter((e) => ids.has(e.from) && ids.has(e.to));
  for (const e of edges) g.setEdge(e.from, e.to);
  dagre.layout(g);
  const pos = (id: string) => {
    const p = g.node(id);
    return { x: p.x - NODE_W / 2, y: p.y - NODE_H / 2 };
  };
  const graph = g.graph();
  return {
    positions: new Map(payload.nodes.map((n) => [n.id, pos(n.id)])),
    edges,
    width: Math.ceil(graph.width ?? NODE_W),
    height: Math.ceil(graph.height ?? NODE_H),
  };
}

function EntityNode({ data }: NodeProps<FlowNode<{ node: Node; direction: Direction }>>) {
  const { node, direction } = data;
  const [target, source] =
    direction === "TB" ? [Position.Top, Position.Bottom] : [Position.Left, Position.Right];
  return (
    <div
      data-slot="diagram-node"
      className="flex h-[52px] w-[168px] flex-col justify-center gap-0.5 rounded-md border border-border-strong bg-bg-panel px-2 text-sm"
    >
      <Handle type="target" position={target} className="!opacity-0" />
      <span className="mono truncate font-semibold">{node.label}</span>
      <span className="flex items-center gap-1.5">
        <span className="text-fg-muted">{node.kind}</span>
        {node.state ? <StatePill state={node.state} /> : null}
      </span>
      <Handle type="source" position={source} className="!opacity-0" />
    </div>
  );
}
const nodeTypes = { entity: EntityNode };

/** The graph as a list: the accessible form, the fallback, and what the server renders. */
export function DiagramTextList({ payload }: { payload: DiagramPayload }) {
  const byId = new Map(payload.nodes.map((n) => [n.id, n]));
  return (
    <div data-slot="diagram-text" className="grid gap-2 px-2.5 py-2 text-sm">
      <ul className="m-0 grid list-none gap-1 p-0">
        {payload.nodes.map((n) => (
          <li key={n.id} className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="mono font-semibold [overflow-wrap:anywhere]">{n.label}</span>
            <span className="text-fg-muted">{n.kind}</span>
            {n.state ? <StatePill state={n.state} /> : null}
          </li>
        ))}
      </ul>
      {payload.edges.length > 0 ? (
        <ul aria-label="Relations" className="m-0 grid list-none gap-1 p-0 text-fg-muted">
          {payload.edges.map((e) => (
            <li key={`${e.from}>${e.to}:${e.label}`} className="[overflow-wrap:anywhere]">
              {`${byId.get(e.from)?.label ?? e.from} ${e.label} ${byId.get(e.to)?.label ?? e.to}`}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function Flow({ payload, direction }: { payload: DiagramPayload; direction: Direction }) {
  const { nodes, edges, width, height } = useMemo(() => {
    const l = layoutDiagram(payload, direction);
    const flowNodes: FlowNode[] = payload.nodes.map((n) => ({
      id: n.id,
      type: "entity",
      position: l.positions.get(n.id) ?? { x: 0, y: 0 },
      data: { node: n, direction },
    }));
    const flowEdges: FlowEdge[] = l.edges.map((e) => ({
      id: `${e.from}>${e.to}:${e.label}`,
      source: e.from,
      target: e.to,
      label: e.label,
      style: { stroke: "var(--ic-neutral)", strokeWidth: 1.5 },
      markerEnd: { type: MarkerType.ArrowClosed, color: "var(--ic-neutral)" },
      labelStyle: { fill: "var(--fg)", fontSize: 11 },
      labelBgStyle: { fill: "var(--bg-panel)" },
    }));
    return { nodes: flowNodes, edges: flowEdges, width: l.width, height: l.height };
  }, [payload, direction]);
  return (
    <div style={{ width, height }}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        nodesDraggable={false}
        nodesConnectable={false}
        nodesFocusable={false}
        edgesFocusable={false}
        elementsSelectable={false}
        panOnDrag={false}
        zoomOnScroll={false}
        zoomOnPinch={false}
        zoomOnDoubleClick={false}
        panOnScroll={false}
        preventScrolling={false}
        defaultViewport={{ x: 0, y: 0, zoom: 1 }}
        proOptions={{ hideAttribution: true }}
        aria-hidden="true"
      />
    </div>
  );
}

/**
 * A structured graph laid out by the page (spec 041, ADR-0024): React Flow with dagre, read-only,
 * left to right when wide and top to bottom under 520 px, scrolling inside its frame. The same
 * graph is listed as text below. The server renders the text list only; React Flow mounts on the
 * client, so no browser API is touched during SSR. `width` overrides the measured frame width.
 */
export function DiagramBlock({ payload, width }: { payload: DiagramPayload; width?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);
  const [measured, setMeasured] = useState<number | null>(null);
  useEffect(() => {
    setMounted(true);
    const el = ref.current;
    if (!el) return;
    setMeasured(el.clientWidth || null);
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setMeasured(el.clientWidth || null));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const direction = directionFor(width ?? measured, payload.direction);
  return (
    <div ref={ref} data-slot="diagram-block" data-direction={direction} className="min-w-0">
      {mounted && payload.nodes.length > 0 ? (
        <div
          data-slot="diagram-canvas"
          className="max-h-80 max-w-full overflow-auto border-b border-border bg-bg-sunken p-2"
        >
          <Flow payload={payload} direction={direction} />
        </div>
      ) : null}
      <DiagramTextList payload={payload} />
    </div>
  );
}
