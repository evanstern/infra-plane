// Wording for the memory wiki pages (spec 179). Notes are short markdown the assistant proposed;
// nothing is remembered until the operator accepts, and the page says exactly what that means.
import { type MemoryNote, type MemoryReview, memoryReviewOf } from "@infra-plane/contracts";

export { memoryReviewOf };

export const MEMORY_TABS = [
  { id: "pending", label: "Pending" },
  { id: "accepted", label: "Accepted" },
  { id: "expired", label: "Expired" },
] as const;

export const reviewText = (review: MemoryReview): string =>
  review === "blocked"
    ? "The guard held this note back. It can only be dropped."
    : review === "needs-review"
      ? "Needs your review: open the full note before you accept it."
      : "Nothing was flagged.";

export const proposerText = (n: MemoryNote): string =>
  `${n.provenance.proposer.kind} ${n.provenance.proposer.id}`;

export const acceptConfirmText =
  "Accepting adds exactly this note to memory. The assistant may quote it in later answers.";

export const dayOf = (iso: string | null | undefined): string => (iso ? iso.slice(0, 10) : "none");

export const timeOf = (iso: string): string => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toISOString().slice(11, 16);
};

export const auditHref = (seq: number): string => `/audit?seq=${seq}`;
export const conversationHref = (id: string): string => `/ask/${encodeURIComponent(id)}`;

/** Days until an ISO date, rounded up; null for no expiry. */
export const daysUntil = (iso: string | null, now: number = Date.now()): number | null =>
  iso === null ? null : Math.ceil((new Date(iso).getTime() - now) / 86_400_000);
