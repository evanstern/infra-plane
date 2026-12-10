# Implementation Plan: Signed-out visitors see the sign-in card, not a 401 error

**Branch**: `task-29-signed-out-loaders` | **Date**: 2026-12-10 | **Spec**: [spec.md](spec.md)

## Summary

Wrap every route `clientLoader` in a loader-only helper that turns a 401 `ApiError` into a
signed-out marker. Each route renders the shared Sign in card when it receives the marker.

## Technical Context

**Language/Version**: TypeScript, React 19, React Router 8 framework mode

**Testing**: vitest + Testing Library (`apps/web/test/`), Playwright against the demo stack
(`e2e/`)

**Footprint**: `apps/web/app/lib/api.ts`, `apps/web/app/root.tsx`, new
`apps/web/app/components/sign-in-card.tsx`, the six routes with a `clientLoader`, new
`apps/web/test/signed-out.test.tsx`, new `e2e/signed-out.spec.ts`.

## Design

### `apps/web/app/lib/api.ts`

Add below `request()`:

```ts
/** What a route loader returns when the API says no one is signed in (HTTP 401). */
export const SIGNED_OUT = { signedOut: true } as const;
export type SignedOut = typeof SIGNED_OUT;

export function isSignedOut(value: unknown): value is SignedOut {
  return value === SIGNED_OUT;
}

/** Runs a route loader's API calls. A 401 becomes SIGNED_OUT; every other error is rethrown. */
export async function loadSignedIn<T>(load: () => Promise<T>): Promise<T | SignedOut> {
  try {
    return await load();
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return SIGNED_OUT;
    throw e;
  }
}
```

Do not change `request()`.

### `apps/web/app/components/sign-in-card.tsx`

Move the `Card` from `App` in `root.tsx` into `export function SignInCard()`. Keep its markup,
classes and copy exactly. `App` keeps the `<main>` wrapper and renders `<SignInCard />` inside it.

### Each route with a `clientLoader`

Wrap the loader body: `return loadSignedIn(async () => { ...existing body... })`. Keep
`clientLoader.hydrate`, `HydrateFallback` and `meta` unchanged.

Rename the current default export to a local `function <Name>View({ loaderData })`, typed with the
non-marker data. Add a new default export:

```tsx
export default function PlansPage({ loaderData }: Route.ComponentProps) {
  if (isSignedOut(loaderData)) return <SignInCard />;
  return <PlansView loaderData={loaderData} />;
}
```

The view keeps its hooks, so the guard never calls a hook conditionally. Type the view's prop with
`Exclude<Route.ComponentProps["loaderData"], SignedOut>`.

### Tests

`apps/web/test/signed-out.test.tsx` (vitest):

- `loadSignedIn` returns the loader's value on success.
- `loadSignedIn` returns `SIGNED_OUT` for `ApiError` status 401.
- `loadSignedIn` rethrows `ApiError` 403 and 500, and a plain `Error`.
- Each of the six route default exports, rendered with `loaderData: SIGNED_OUT`, shows a "Sign in"
  link to `/auth/sign-in`. Wrap renders in a `createRoutesStub` or `MemoryRouter` if a view needs
  router context; cast the rest of the props.

`e2e/signed-out.spec.ts` (Playwright, demo stack, a fresh context with no cookies):

- One test per path: `/`, `/vms/9001`, `/plans`, `/plans/urn%3Aip%3Aplan%3Amissing`, `/ask`,
  `/ask/urn%3Aip%3Aconversation%3Amissing`, `/conversations`, `/audit`, `/agent-keys`, `/design`.
- Never visit `/auth/sign-in`.
- Wait for hydration to settle with `page.waitForLoadState("networkidle")` before asserting. The
  card is in the server HTML, so an immediate assertion would pass on the broken build.
- Assert the "Sign in" link is visible and `getByText("Something went wrong")` has count 0.

## Constitution Check

Checked against `.specify/memory/constitution.md`. No new dependency, no port change, no personal
data.
