import { describe, expect, it } from "vitest";
import type { Row } from "@/lib/server/board";
import { boardSource } from "@/lib/server/board-source";
import { storeSource } from "@/lib/server/card-store";

const storeRow = (number: number): Row => ({
  repo: "dividend-solo",
  number,
  title: `Store ${number}`,
  url: `#/card/example-org/dividend-solo/${number}`,
  lane: "agent-in-progress",
  priority: null,
  created: "2026-12-02T00:00:00Z",
  labels: ["kind:shell"],
});

const boardRow = (number: number): Row => ({
  repo: "collector",
  number,
  title: `Board ${number}`,
  url: `https://github.com/example-org/example-repo/issues/${number}`,
  lane: "todo",
  priority: "P1",
  created: "2026-12-01T00:00:00Z",
  labels: ["todo", "P1"],
});

const commandFor = (row: Row): string[] => {
  const ticket = {
    repo: row.repo,
    number: row.number,
    title: row.title,
    url: row.url,
    priority: row.priority,
    createdAt: row.created,
    labels: row.labels,
  };
  return [process.execPath, "-e", `console.log(${JSON.stringify(JSON.stringify([ticket]))})`];
};

describe("a card source reads with no board state", () => {
  it("gives the store's last rows back when the store cannot be read", async () => {
    const last = [storeRow(317), storeRow(318)];
    const store = storeSource(new Set(["agent-in-progress"]), undefined, null, last);

    expect(store.rows).toEqual(last);
    expect(await store.source.rows()).toEqual(last);
    expect(await store.source.rows()).toHaveLength(2);
  });

  it("reads a plain command source's rows and reports a zero cost for the read", async () => {
    const source = boardSource({
      command: commandFor(boardRow(12)),
      commandLanes: ["todo"],
      lanes: new Set(["todo"]),
      prev: null,
    });

    expect(source.usage?.()).toBeNull();
    const rows = await source.rows();
    expect(rows.map((r) => `${r.repo}#${r.number}`)).toEqual(["collector#12"]);
    expect(rows[0]).toMatchObject(boardRow(12));
    expect(source.usage?.()).toEqual({ cost: 0, remaining: null });
  });

  it("reports no usage when the read itself fails", async () => {
    const source = boardSource({
      command: [process.execPath, "-e", "process.exit(1)"],
      commandLanes: ["todo"],
      lanes: new Set(["todo"]),
      prev: null,
    });

    await expect(source.rows()).rejects.toThrow(/todo/);
    expect(source.usage?.()).toBeNull();
  });
});
