import { describe, expect, it } from "vitest";
import { type Ask, servingJob } from "@/lib/launchd-job";

const machine =
  (jobs: Record<string, number>, parents: Record<number, number>): Ask =>
  (command, ...args) => {
    if (command === "launchctl") return jobs[args[1]] ? `{\n\t"PID" = ${jobs[args[1]]};\n};\n` : "";
    return `${parents[Number(args[3])] ?? 1}\n`;
  };

const env = (over: Record<string, string>) => over as unknown as NodeJS.ProcessEnv;

describe("the launchd job that runs the page", () => {
  it("is the job whose own process, child or grandchild the server is", () => {
    const run = machine({ "my-collector": 10 }, { 30: 20, 20: 10 });
    for (const pid of [10, 20, 30])
      expect(servingJob(env({ XPC_SERVICE_NAME: "my-collector" }), pid, run)).toBe("my-collector");
  });

  it("is none when an app or another job only passed its name down, so Update never restarts that one", () => {
    const run = machine({ "some-agent": 5 }, { 30: 20, 20: 10, 10: 5 });
    expect(servingJob(env({ XPC_SERVICE_NAME: "some-agent" }), 30, run)).toBeNull();
    expect(servingJob(env({ XPC_SERVICE_NAME: "application.com.apple.Terminal.1.2" }), 30, run)).toBeNull();
  });

  it("is none in a plain terminal, on Linux, or when the job is not running", () => {
    const run = machine({}, { 30: 20 });
    expect(servingJob(env({}), 30, run)).toBeNull();
    expect(servingJob(env({ XPC_SERVICE_NAME: "0" }), 30, run)).toBeNull();
    expect(servingJob(env({ XPC_SERVICE_NAME: "gone" }), 30, run)).toBeNull();
  });

  it("is the one COLLECTOR_LABEL names, when it is set", () => {
    expect(servingJob(env({ COLLECTOR_LABEL: "named" }), 30, machine({}, {}))).toBe("named");
  });
});
