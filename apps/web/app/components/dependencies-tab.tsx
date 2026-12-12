import type { DependencyEdge } from "@infra-plane/contracts";
import { KindIcon } from "@infra-plane/ui/components/ds/blast-radius-list";
import { Link } from "react-router";
import { SignInCard } from "~/components/sign-in-card";
import { isSignedOut, type SignedOut } from "~/lib/api";
import { type DependenciesTabData, ORIGIN_WORDS, relationText } from "~/lib/dependencies";
import { entityHref, entityLabel } from "~/lib/health";

const kindOf = (key: string): string => key.slice(0, key.indexOf(":"));

function EdgeTable({
  label,
  empty,
  edges,
  side,
  knownServices,
}: {
  label: string;
  empty: string;
  edges: readonly DependencyEdge[];
  /** Which end of the edge is the other entity. */
  side: "to" | "from";
  knownServices: readonly string[] | null;
}) {
  return (
    <section className="space-y-2">
      <h2 className="text-sm font-semibold text-fg-muted">{label}</h2>
      {edges.length === 0 ? (
        <p className="text-sm text-muted-foreground">{empty}</p>
      ) : (
        <table aria-label={label} className="w-full text-sm">
          <thead>
            <tr className="text-left text-fg-muted">
              <th scope="col" className="py-1 pr-4 font-medium">
                Entity
              </th>
              <th scope="col" className="py-1 pr-4 font-medium">
                Relation
              </th>
              <th scope="col" className="py-1 font-medium">
                Origin
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {edges.map((e) => {
              const key = e[side];
              const href = entityHref(key);
              const unknown =
                kindOf(key) === "service" &&
                knownServices !== null &&
                !knownServices.includes(key.slice("service:".length));
              return (
                <tr key={`${e.from}|${e.to}|${e.relation}|${e.via ?? ""}`}>
                  <td className="py-2 pr-4">
                    <span className="inline-flex items-center gap-2">
                      <KindIcon kind={kindOf(key)} />
                      {href ? (
                        <Link to={href} className="mono underline">
                          {entityLabel(key)}
                        </Link>
                      ) : (
                        <span className="mono">{entityLabel(key)}</span>
                      )}
                      {unknown ? (
                        <span className="text-xs text-fg-muted">unknown service</span>
                      ) : null}
                    </span>
                  </td>
                  <td className="py-2 pr-4">{relationText(e)}</td>
                  <td className="py-2">
                    <span className="rounded-full border border-border px-2 py-0.5 text-xs font-medium">
                      {ORIGIN_WORDS[e.origin]}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}

/** The Dependencies tab body (SPEC 7.2): what the entity needs, then what needs it. */
export function DependenciesTab({ response, knownServices }: DependenciesTabData) {
  return (
    <div className="space-y-6">
      {response.missing.map((m) => (
        <p key={m.source} className="text-sm text-muted-foreground">
          {m.reason}
        </p>
      ))}
      <EdgeTable
        label="Needs"
        empty="This entity needs nothing else."
        edges={response.needs}
        side="to"
        knownServices={knownServices}
      />
      <EdgeTable
        label="Needed by"
        empty="Nothing needs this entity."
        edges={response.neededBy}
        side="from"
        knownServices={knownServices}
      />
    </div>
  );
}

/** The tab route's body: the sign-in card when signed out, else the tables. */
export function DependenciesTabPage({
  loaderData,
}: {
  loaderData: DependenciesTabData | SignedOut;
}) {
  if (isSignedOut(loaderData)) return <SignInCard />;
  return <DependenciesTab {...loaderData} />;
}
