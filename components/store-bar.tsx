"use client";

import { storeBar } from "@/lib/toasts";
import { useLive } from "./data";

export function StoreBar() {
  const { board, state } = useLive();
  const bar = storeBar(board?.store, Date.now(), state?.online);
  if (!bar) return null;
  return (
    <div className="store-bar" role="status">
      {bar.text}
    </div>
  );
}
