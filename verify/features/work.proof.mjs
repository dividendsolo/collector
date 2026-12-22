const COLUMNS = ["Repo", "Card", "Title", "Status", "Priority", "Labels", "Opened"];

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
  async "open-cards"({ page, baseURL }) {
    await page.goto(`${baseURL}/#/work`);
    await settle(page, "Work", "Work");
    await page.getByRole("heading", { level: 2, name: "Open cards" }).waitFor();
    await page.getByText("every open card, by status").first().waitFor();
    const drawn = (await page.locator("main thead th").allInnerTexts()).map((t) => t.trim());
    if (JSON.stringify(drawn) !== JSON.stringify(COLUMNS))
      throw new Error(`the Open cards table carries ${JSON.stringify(drawn)}`);
    const empty = page.getByRole("cell", { name: "No open cards." });
    await empty.first().waitFor();
    const rows = await empty.count();
    if (rows !== 1) throw new Error(`the empty table draws ${rows} "No open cards." rows`);
  },
};

export const wrongTurns = {
  async "closed-today"({ page, baseURL }) {
    await page.goto(`${baseURL}/#/history/closed`);
    await page.waitForFunction(() => {
      const c = (document.querySelector("header.topbar #crumb")?.textContent || "").trim();
      const m = document.querySelector('nav[aria-label="Pages"] a[aria-current="page"] .label');
      return c === "Work / Cards closed" && (m?.textContent || "").trim() === "Work";
    });
  },
};
