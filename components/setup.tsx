"use client";

import { useSyncExternalStore } from "react";
import { answerAsked, setupHref } from "@/lib/setup";

export function SetUp({ id, what }: { id: string; what: string }) {
  return (
    <a className="btn set-up" href={setupHref(id)}>
      Set up {what}
    </a>
  );
}

export function SetUpNote({ text, id, what }: { text: string; id: string; what: string }) {
  return (
    <>
      <span>{text}</span> <SetUp id={id} what={what} />
    </>
  );
}

const hashNow = () => window.location.hash;

const watch = (report: () => void) => {
  window.addEventListener("hashchange", report);
  return () => window.removeEventListener("hashchange", report);
};

const noHash = () => "";

export const useAskedQuestion = (): string | null => answerAsked(useSyncExternalStore(watch, hashNow, noHash));
