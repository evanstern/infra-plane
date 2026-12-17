// The memory wiki (spec 179): the notes the assistant proposed and the ones you accepted. Nothing is
// remembered until you accept; a tainted note is accepted only after you open it; a note the guard
// blocked can only be dropped. `?note=<id>` opens that note, which counts as having read it.
import type { MemoryNote, MemoryState } from "@infra-plane/contracts";
import { Button } from "@infra-plane/ui/components/ui/button";
import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { NoteActions } from "~/components/memory/note-actions";
import { NoteDetail } from "~/components/memory/note-detail";
import { SignInCard } from "~/components/sign-in-card";
import { useCsrf } from "~/components/vm-actions";
import {
  createMemoryNote,
  gateRefusalText,
  isSignedOut,
  listMemoryNotes,
  loadSignedIn,
  type SignedOut,
} from "~/lib/api";
import { MEMORY_TABS, memoryReviewOf, reviewText } from "~/lib/memory";
import type { Route } from "./+types/memory";

export function meta(_: Route.MetaArgs) {
  return [{ title: "Memory - infra-plane" }];
}

type Lists = Record<MemoryState, MemoryNote[]>;
type Loaded = { enabled: boolean; lists: Lists };

async function loadAll(): Promise<Loaded> {
  const [pending, accepted, expired] = await Promise.all([
    listMemoryNotes("pending"),
    listMemoryNotes("accepted"),
    listMemoryNotes("expired"),
  ]);
  return {
    enabled: pending.enabled,
    lists: { pending: pending.items, accepted: accepted.items, expired: expired.items },
  };
}

export async function clientLoader() {
  return loadSignedIn(loadAll);
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return (
    <section>
      <h1 className="text-2xl font-semibold">Memory</h1>
      <p className="mt-2 text-sm text-muted-foreground">Loading...</p>
    </section>
  );
}

export default function MemoryPage({ loaderData }: Route.ComponentProps) {
  if (isSignedOut(loaderData)) return <SignInCard />;
  return <MemoryView loaded={loaderData as Exclude<typeof loaderData, SignedOut>} />;
}

function MemoryView({ loaded }: { loaded: Loaded }) {
  const csrf = useCsrf();
  const [params] = useSearchParams();
  const openId = params.get("note");
  const [data, setData] = useState<Loaded>(loaded);
  useEffect(() => setData(loaded), [loaded]);
  const stateOfOpen = openId
    ? (MEMORY_TABS.find((t) => data.lists[t.id].some((n) => n.id === openId))?.id ?? null)
    : null;
  const [tab, setTab] = useState<MemoryState>(stateOfOpen ?? "pending");
  const [loadError, setLoadError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      setData(await loadAll());
      setLoadError(null);
    } catch (e) {
      setLoadError(gateRefusalText(e));
    }
  }, []);

  if (!data.enabled) {
    return (
      <section className="space-y-2">
        <h1 className="text-2xl font-semibold">Memory</h1>
        <p className="text-sm text-muted-foreground">
          Memory is off. Set IP_MEMORY to turn it on; nothing is offered or remembered until then.
        </p>
      </section>
    );
  }

  const notes = data.lists[tab];
  return (
    <section className="space-y-4">
      <div className="space-y-1">
        <Link to="/inbox" className="text-sm text-fg-accent underline-offset-2 hover:underline">
          Inbox
        </Link>
        <h1 className="text-2xl font-semibold">Memory</h1>
        <p className="text-sm text-muted-foreground">
          Short notes the assistant may quote in later answers. Only notes you accept are read back.
        </p>
      </div>
      <div role="tablist" aria-label="Memory" className="flex gap-2">
        {MEMORY_TABS.map((t) => (
          <Button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            variant={tab === t.id ? "default" : "outline"}
            onClick={() => setTab(t.id)}
          >
            {t.label} ({data.lists[t.id].length})
          </Button>
        ))}
      </div>
      {loadError ? (
        <p role="alert" className="text-sm text-destructive">
          {loadError}
        </p>
      ) : null}
      {notes.length === 0 ? (
        <p className="text-sm text-muted-foreground">No {tab} notes.</p>
      ) : (
        <ul className="space-y-4 p-0">
          {notes.map((n) => (
            <li key={`${n.id}:${n.version}`} className="list-none">
              <NoteCard
                note={n}
                csrf={csrf}
                startOpen={n.id === openId}
                onChange={() => void reload()}
              />
            </li>
          ))}
        </ul>
      )}
      {tab === "pending" ? <AddNote csrf={csrf} onAdded={() => void reload()} /> : null}
    </section>
  );
}

function NoteCard({
  note,
  csrf,
  startOpen,
  onChange,
}: {
  note: MemoryNote;
  csrf: string | null;
  startOpen: boolean;
  onChange: () => void;
}) {
  const review = memoryReviewOf(note);
  const [opened, setOpened] = useState(startOpen);
  // A note that needs review shows its text only once opened; the rest show it at once.
  const showDetail = review === "clean" || opened;
  return (
    <article
      data-slot="memory-note"
      aria-label={note.title}
      className="space-y-2 rounded-md border p-4"
    >
      <div className="flex flex-wrap items-baseline gap-2">
        <h2 className="text-base font-semibold">{note.title}</h2>
        <span className="text-xs text-muted-foreground">v{note.version}</span>
      </div>
      {note.state === "pending" && review !== "clean" ? (
        <p role="note" className="m-0 text-sm text-fg-warning">
          {review === "blocked" ? "Blocked by the guard" : "Needs your review"}
          <span className="block text-xs text-muted-foreground">{reviewText(review)}</span>
        </p>
      ) : null}
      {showDetail ? (
        <NoteDetail note={note} />
      ) : (
        <Button type="button" variant="outline" onClick={() => setOpened(true)}>
          Open
        </Button>
      )}
      <NoteActions
        note={note}
        csrf={csrf}
        opened={opened || review === "clean"}
        allowRenew
        onChanged={onChange}
        onUndone={onChange}
      />
    </article>
  );
}

function AddNote({ csrf, onAdded }: { csrf: string | null; onAdded: () => void }) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [tags, setTags] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function add() {
    setBusy(true);
    setError(null);
    try {
      await createMemoryNote(
        {
          title: title.trim(),
          body: body.trim(),
          tags: tags
            .split(",")
            .map((t) => t.trim())
            .filter((t) => t.length > 0),
        },
        csrf,
      );
      setTitle("");
      setBody("");
      setTags("");
      onAdded();
    } catch (e) {
      setError(gateRefusalText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      aria-label="Add a note"
      className="space-y-2 rounded-md border p-4"
      onSubmit={(e) => {
        e.preventDefault();
        void add();
      }}
    >
      <h2 className="text-base font-semibold">Add a note</h2>
      <p className="m-0 text-xs text-muted-foreground">
        A note you add is filed as pending like any other; accept it to have it remembered.
      </p>
      <label className="block text-sm">
        Title
        <input
          className="mt-1 block w-full rounded-md border bg-background p-2"
          value={title}
          maxLength={120}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <label className="block text-sm">
        Note
        <textarea
          className="mt-1 block w-full rounded-md border bg-background p-2"
          rows={4}
          value={body}
          maxLength={2000}
          onChange={(e) => setBody(e.target.value)}
        />
      </label>
      <label className="block text-sm">
        Tags (comma separated)
        <input
          className="mt-1 block w-full rounded-md border bg-background p-2"
          value={tags}
          onChange={(e) => setTags(e.target.value)}
        />
      </label>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <Button type="submit" disabled={busy || title.trim() === "" || body.trim() === ""}>
        File note
      </Button>
    </form>
  );
}
