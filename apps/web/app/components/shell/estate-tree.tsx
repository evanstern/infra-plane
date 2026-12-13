import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { findState } from "@infra-plane/ui/lib/states";
import { cn } from "@infra-plane/ui/lib/utils";
import {
  Boxes,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Container,
  Globe,
  HardDrive,
  Layers,
  Library,
  Monitor,
  Plus,
  Server,
} from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { provisionPath } from "~/lib/provisioning";
import type { TreeKind, TreeNode } from "~/lib/tree";

const KIND_ICONS: Record<TreeKind, typeof Server> = {
  realm: Globe,
  group: Layers,
  node: Server,
  vm: Monitor,
  stack: Container,
  service: Boxes,
  share: HardDrive,
  engine: Library,
  device: CircleHelp,
};

interface Row {
  node: TreeNode;
  level: number;
  parent: TreeNode | null;
}

/** The rows that are visible: a node's children only when it is expanded. */
function visibleRows(
  node: TreeNode,
  expanded: ReadonlySet<string>,
  level = 1,
  parent: TreeNode | null = null,
): Row[] {
  const rows: Row[] = [{ node, level, parent }];
  if (node.children.length > 0 && expanded.has(node.id)) {
    for (const child of node.children) rows.push(...visibleRows(child, expanded, level + 1, node));
  }
  return rows;
}

function allIds(node: TreeNode): string[] {
  return [node.id, ...node.children.flatMap(allIds)];
}

/**
 * The row of the current entity: the deepest row whose address is the path or a prefix of it (so
 * a VM's Backups tab still marks the VM). The realm is current on the Estate page only, not on
 * every page beneath it.
 */
function currentId(root: TreeNode, pathname: string): string | null {
  let best: { id: string; length: number } | null = null;
  const walk = (node: TreeNode) => {
    const hit =
      node.kind === "group"
        ? false
        : node.kind === "realm"
          ? pathname === node.to
          : pathname === node.to || pathname.startsWith(`${node.to}/`);
    if (hit && (!best || node.to.length > best.length))
      best = { id: node.id, length: node.to.length };
    for (const child of node.children) walk(child);
  };
  walk(root);
  return (best as { id: string } | null)?.id ?? null;
}

/** The row's spoken name: the name, "personal" where it applies, then the flag. */
function treeLabel(node: TreeNode, flag: string | null): string {
  const parts = [node.name, ...(node.personal ? ["personal"] : []), ...(flag ? [flag] : [])];
  return parts.join(", ");
}

function flagLabel(flag: TreeNode["flag"]): string | null {
  if (!flag) return null;
  const label = findState(flag.family, flag.state)?.label ?? flag.state;
  return flag.detail ? `${label}: ${flag.detail}` : label;
}

/**
 * The estate tree (SPEC 5.5, additions 4.1): a WAI-ARIA tree of realm, nodes, VMs, stacks and services. One row is in
 * the tab order (the current one, else the first); arrow keys move and expand, Enter opens.
 * `onNavigate` runs when a row is chosen, so the drawer can close.
 */
export function EstateTree({
  tree,
  onNavigate,
  newVm = false,
}: {
  tree: TreeNode;
  onNavigate?: () => void;
  /** Offer "New VM" under the tree (a provisioning profile is configured, spec 076). */
  newVm?: boolean;
}) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(allIds(tree)));
  const rootRef = useRef<HTMLUListElement>(null);
  const current = currentId(tree, pathname);
  const rows = useMemo(() => visibleRows(tree, expanded), [tree, expanded]);
  const [focused, setFocused] = useState<string | null>(null);
  const tabStop = rows.some((r) => r.node.id === focused)
    ? focused
    : rows.some((r) => r.node.id === current)
      ? current
      : (rows[0]?.node.id ?? null);

  const focusRow = (id: string) => {
    setFocused(id);
    const items = rootRef.current?.querySelectorAll<HTMLElement>('[role="treeitem"]');
    for (const el of items ?? []) {
      if (el.dataset.treeId === id) el.focus();
    }
  };
  const setOpen = (id: string, open: boolean) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (open) next.add(id);
      else next.delete(id);
      return next;
    });

  function onKeyDown(event: React.KeyboardEvent<HTMLUListElement>) {
    const el = (event.target as HTMLElement).closest<HTMLElement>('[role="treeitem"]');
    const id = el?.dataset.treeId;
    if (!id) return;
    const index = rows.findIndex((r) => r.node.id === id);
    const row = rows[index];
    if (!row) return;
    const hasChildren = row.node.children.length > 0;
    switch (event.key) {
      case "ArrowDown":
        if (rows[index + 1]) focusRow(rows[index + 1]?.node.id ?? id);
        break;
      case "ArrowUp":
        if (index > 0) focusRow(rows[index - 1]?.node.id ?? id);
        break;
      case "Home":
        focusRow(rows[0]?.node.id ?? id);
        break;
      case "End":
        focusRow(rows[rows.length - 1]?.node.id ?? id);
        break;
      case "ArrowRight":
        if (hasChildren && !expanded.has(id)) setOpen(id, true);
        else if (hasChildren) focusRow(row.node.children[0]?.id ?? id);
        break;
      case "ArrowLeft":
        if (hasChildren && expanded.has(id)) setOpen(id, false);
        else if (row.parent) focusRow(row.parent.id);
        break;
      case "Enter":
      case " ":
        navigate(row.node.to);
        onNavigate?.();
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
  }

  function renderNode(node: TreeNode, level: number): React.ReactNode {
    const Icon = KIND_ICONS[node.kind];
    const hasChildren = node.children.length > 0;
    const isOpen = expanded.has(node.id);
    const label = flagLabel(node.flag);
    return (
      <li
        key={node.id}
        role="treeitem"
        data-tree-id={node.id}
        aria-level={level}
        aria-expanded={hasChildren ? isOpen : undefined}
        aria-current={node.id === current ? "page" : undefined}
        aria-label={treeLabel(node, label)}
        tabIndex={node.id === tabStop ? 0 : -1}
        onFocus={(event) => {
          if (event.target === event.currentTarget) setFocused(node.id);
        }}
        className="outline-none"
      >
        <div
          className={cn(
            "mx-1 flex items-center gap-1.5 rounded-md py-1 pr-2 text-sm hover:bg-[var(--bg-hover)]",
            node.id === current && "bg-[var(--bg-selected)]",
            "[[role=treeitem]:focus-visible>&]:ring-[3px] [[role=treeitem]:focus-visible>&]:ring-ring/50",
          )}
          style={{ paddingLeft: `${(level - 1) * 14 + 4}px` }}
        >
          {hasChildren ? (
            <button
              type="button"
              tabIndex={-1}
              aria-hidden="true"
              className="inline-flex size-5 shrink-0 items-center justify-center rounded text-[var(--fg-muted)]"
              onClick={() => setOpen(node.id, !isOpen)}
            >
              {isOpen ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
            </button>
          ) : (
            <span aria-hidden className="inline-block size-5 shrink-0" />
          )}
          <Icon aria-hidden className="size-4 shrink-0 text-[var(--ic-neutral)]" />
          <Link
            to={node.to}
            tabIndex={-1}
            onClick={() => onNavigate?.()}
            title={node.name}
            className="mono min-w-0 flex-1 truncate"
          >
            {node.name}
          </Link>
          {node.personal ? (
            <span
              data-slot="personal-mark"
              className="shrink-0 rounded border px-1 text-[10px] leading-4 text-muted-foreground"
            >
              personal
            </span>
          ) : null}
          {node.flag ? (
            <span className="ml-auto shrink-0">
              <StatusBadge
                family={node.flag.family}
                state={node.flag.state}
                detail={node.flag.detail}
              />
            </span>
          ) : null}
        </div>
        {hasChildren && isOpen ? (
          // biome-ignore lint/a11y/useSemanticElements: the WAI-ARIA tree pattern needs role=group on the list
          <ul role="group">{node.children.map((child) => renderNode(child, level + 1))}</ul>
        ) : null}
      </li>
    );
  }

  return (
    <>
      {/* biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the WAI-ARIA tree pattern */}
      <ul ref={rootRef} role="tree" aria-label="Estate" onKeyDown={onKeyDown} className="py-2">
        {renderNode(tree, 1)}
      </ul>
      {newVm ? (
        <div className="border-t p-2">
          <Link
            to={provisionPath()}
            onClick={() => onNavigate?.()}
            className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm hover:bg-[var(--bg-hover)]"
          >
            <Plus aria-hidden className="size-4" />
            New VM
          </Link>
        </div>
      ) : null}
    </>
  );
}
