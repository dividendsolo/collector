const COLUMNS = ["Name", "Repo", "Type", "Status", "Hosting", "URL", "Health", "Stage"];
const EMPTY = "No projects chosen yet. Choose the repos to show. Collector reads them through your gh login.";

const settle = async (page, crumb, current) => {
  await page.waitForFunction(
    ([want, wantCurrent]) => {
      const c = (document.querySelector("header.topbar #crumb")?.textContent || "").trim();
      const m = document.querySelector('nav[aria-label="Pages"] a[aria-current="page"] .label');
      return c === want && (m?.textContent || "").trim() === wantCurrent;
    },
    [crumb, current],
  );
};

export const paths = {
  async empty({ page, baseURL }) {
    await page.goto(`${baseURL}/#/projects`);
    await settle(page, "Projects", "Projects");
    await page.getByRole("button", { name: "Choose repos" }).waitFor();
    const drawn = (await page.locator("main thead th").allInnerTexts()).map((t) => t.trim());
    if (JSON.stringify(drawn) !== JSON.stringify(COLUMNS))
      throw new Error(`the projects table carries ${JSON.stringify(drawn)}`);
    const row = page.getByRole("cell", { name: EMPTY });
    await row.first().waitFor();
    const emptyRows = await row.count();
    if (emptyRows !== 1) throw new Error(`the empty table draws ${emptyRows} empty rows`);
  },
};

export const wrongTurns = {
  async "unknown-repo"({ page, baseURL }) {
    await page.goto(`${baseURL}/#/projects/acme/nope`);
    await settle(page, "Projects / acme/nope", "Projects");
  },
};
