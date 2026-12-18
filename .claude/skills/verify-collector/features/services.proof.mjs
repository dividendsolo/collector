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
    await page.goto(`${baseURL}/#/services`);
    await settle(page, "Services", "Services");
    await page.getByText("No services in config.json yet.", { exact: true }).first().waitFor();
    const rows = await page.locator("main tbody tr").count();
    if (rows !== 0) throw new Error(`a run with no service lists ${rows} rows`);
  },
};

export const wrongTurns = {};
