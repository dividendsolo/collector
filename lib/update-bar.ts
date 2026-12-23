export interface BarView {
  available: boolean;
  served: string | null;
  working: boolean;
  ready: boolean;
  restartable: boolean;
  phone: boolean;
  failedWhy: string | null;
}

export interface BarCopy {
  line: string;
  action: "Update" | "Restart" | "Try again" | null;
}

const WHY_MAX = 240;

const short = (commit: string | null) => (commit ? commit.slice(0, 7) : "an older version");

const said = (why: string) => (why.length > WHY_MAX ? `${why.slice(0, WHY_MAX).trimEnd()}…` : why);

export function updateBar(view: BarView): BarCopy {
  if (view.working) {
    return {
      line: view.restartable
        ? "Updating Collector. This page reloads when the new version is in."
        : "Updating Collector. Stop Collector and start it again when the build is ready to use it.",
      action: null,
    };
  }
  if (view.ready) {
    return view.restartable
      ? { line: "The new version is ready.", action: "Restart" }
      : { line: "The new version is ready. Stop Collector and start it again to use it.", action: null };
  }
  if (view.failedWhy !== null) {
    return { line: `The update failed: ${said(view.failedWhy)}`, action: "Try again" };
  }
  if (view.phone) {
    return {
      line: `A new version of Collector is out. This page runs ${short(view.served)}. Update it on the Mac.`,
      action: null,
    };
  }
  return {
    line: `A new version of Collector is out. This page runs ${short(view.served)}.`,
    action: "Update",
  };
}
