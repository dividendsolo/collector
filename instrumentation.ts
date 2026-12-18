export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { adoptStateDir, strayStateFiles } = await import("./lib/server/state-dir");
  const { STATE_DIR } = await import("./lib/server/paths");
  const moved = adoptStateDir();
  if (moved.length) console.log(`[state] moved ${moved.join(", ")} into ${STATE_DIR}`);
  for (const stray of strayStateFiles()) console.log(`[state] ${stray.line}`);
  const { readSide, rememberServed } = await import("./lib/update");
  const build = readSide(process.cwd());
  rememberServed(build);
  const { watchLifecycle } = await import("./lib/server/lifecycle");
  watchLifecycle(build);
  const { warm } = await import("./lib/server/warm");
  warm();
  const { startReroast } = await import("./lib/server/reroast");
  startReroast();
}
