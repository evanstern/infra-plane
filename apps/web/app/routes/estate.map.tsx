import type { ShouldRevalidateFunctionArgs } from "react-router";
import { useSearchParams } from "react-router";
import { DependencyMap } from "~/components/dependency-map";
import { KnowledgeMap } from "~/components/knowledge-map";
import { TreeButton } from "~/components/shell/tree-drawer";
import { SignInCard } from "~/components/sign-in-card";
import { getDependencyMap, isSignedOut, loadSignedIn } from "~/lib/api";
import { dependencyMapView } from "~/lib/views";
import type { Route } from "./+types/estate.map";

export const handle = { view: dependencyMapView, assist: "estate.map" as const };

export function meta(_: Route.MetaArgs) {
  return [{ title: "Dependency map - infra-plane" }];
}

export async function clientLoader() {
  return loadSignedIn(() => getDependencyMap());
}
clientLoader.hydrate = true as const;

// The map's modes, focus, depth and "Show guesses" live in the query string. The loader reads none
// of them, so a change there must not re-read the whole graph: that held the URL (and a controlled
// checkbox) back until the read finished.
export function shouldRevalidate({
  currentUrl,
  nextUrl,
  formMethod,
  defaultShouldRevalidate,
}: ShouldRevalidateFunctionArgs) {
  if (formMethod === undefined && currentUrl.pathname === nextUrl.pathname) return false;
  return defaultShouldRevalidate;
}

export function HydrateFallback() {
  return (
    <section>
      <h1 className="text-2xl font-semibold">Dependency map</h1>
      <p className="mt-2 text-sm text-muted-foreground">Loading...</p>
    </section>
  );
}

export default function DependencyMapPage({ loaderData }: Route.ComponentProps) {
  const [params, setParams] = useSearchParams();
  if (isSignedOut(loaderData)) return <SignInCard />;
  const focus = params.get("focus");
  const documents = focus !== null;
  const show = (mode: "dependencies" | "documents") => {
    const next = new URLSearchParams(params);
    if (mode === "dependencies") {
      // The focus becomes the selection, so the whole-estate map opens on it.
      if (focus) next.set("entity", focus);
      next.delete("focus");
      next.delete("depth");
      next.delete("guesses");
    } else {
      const start = params.get("entity") ?? loaderData.entities[0]?.key;
      if (start) next.set("focus", start);
      next.delete("entity");
    }
    setParams(next, { replace: true });
  };
  return (
    <section className="space-y-4">
      <TreeButton />
      <h1 className="text-2xl font-semibold">Dependency map</h1>
      <p className="text-sm text-muted-foreground">
        {documents
          ? "One entity, what is around it and the documents about them. Select an entity to refocus."
          : "What runs on what, and what leans on what. Select an entity to see what goes with it when it goes away."}
      </p>
      <fieldset aria-label="Map mode" className="m-0 flex gap-2 border-0 p-0">
        {(["dependencies", "documents"] as const).map((mode) => {
          const active = (mode === "documents") === documents;
          return (
            <button
              key={mode}
              type="button"
              aria-pressed={active}
              onClick={() => show(mode)}
              className={`rounded-md border px-3 py-1 text-sm ${active ? "border-border-strong bg-bg-sunken font-semibold" : "border-border"}`}
            >
              {mode === "dependencies" ? "Dependencies" : "Documents"}
            </button>
          );
        })}
      </fieldset>
      {documents ? <KnowledgeMap graph={loaderData} /> : <DependencyMap graph={loaderData} />}
    </section>
  );
}
