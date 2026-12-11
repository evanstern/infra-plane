import { inventorySchema } from "@infra-plane/contracts";
import { useEffect, useState } from "react";
import type { Inventory } from "~/lib/api";

/** The inventory kept current by the server's event stream. The stream opens after mount only. */
export function useLiveInventory(initial: Inventory): Inventory {
  const [inventory, setInventory] = useState(initial);
  useEffect(() => {
    const source = new EventSource("/api/inventory/events");
    const onMessage = (event: MessageEvent<string>) => {
      // A message that is not JSON, or does not match the contract, keeps the last snapshot.
      try {
        const parsed = inventorySchema.safeParse(JSON.parse(event.data));
        if (parsed.success) setInventory(parsed.data);
      } catch {
        // Not JSON: ignore.
      }
    };
    source.addEventListener("snapshot", onMessage as EventListener);
    source.addEventListener("change", onMessage as EventListener);
    return () => source.close();
  }, []);
  return inventory;
}

/** A clock that ticks once a second, 0 until mounted so a server render never reads the time. */
export function useNowMs(): number {
  const [nowMs, setNowMs] = useState(0);
  useEffect(() => {
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  return nowMs;
}
