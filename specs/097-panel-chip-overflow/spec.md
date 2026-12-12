# Feature Specification: Panel chips do not widen the page

**Feature branch:** `claude/project-thread-k8jklu` · **Card:** TASK-117 · **Spec:** 097
**Status:** Final (bug card; its acceptance criteria are the scope, W4-OC-1).

## Context

Live test 4 (2026-12-12): on a VM page with the assistant docked, the page scrolled sideways
by about 380 px. `EffectMark` (`packages/ui/src/components/ds/effect-mark.tsx`) holds an
`sr-only` span, which is absolutely positioned. The suggestion strip scrolls sideways but is
not a positioned element, so the sticky panel is the span's containing block; a chip outside
the strip's visible area lets its span escape the strip's clip and widen the page.

## Design decisions

- **D1.** Make the scrolling suggestion strip a containing block (`position: relative`) so
  every absolutely positioned descendant is clipped by its overflow. Audit the other
  horizontally scrolling strips in `packages/ui` and `apps/web` that can hold an `sr-only`
  descendant and apply the same rule.
- **D2.** Keep the spoken label: the `sr-only` text stays in the accessibility tree.

## Acceptance criteria

1. A page whose suggestion strip holds more chips than fit does not scroll sideways.
2. The spoken label of each effect mark stays available to a screen reader.
3. A browser test covers a strip with more chips than fit and checks the page width.
