const COLUMNS = ["Status", "Name", "Machine", "What it does", "Schedule", "Last run", "Last result"];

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

const pressed = async (page, name) => {
  const button = page.getByRole("button", { name, exact: true }).first();
  await button.waitFor();
  return (await button.getAttribute("aria-pressed")) === "true";
};

export const paths = {
  async jobs({ page, baseURL }) {
    await page.goto(`${baseURL}/#/cron`);
    await settle(page, "Cron Jobs", "Cron Jobs");
    if (!(await pressed(page, "All"))) throw new Error("the All filter is not pressed on arrival");
    await pressed(page, "this machine");
    if (await pressed(page, "this machine")) throw new Error("the this machine filter is pressed on arrival");
    if (await pressed(page, "Problems")) throw new Error("the Problems filter is pressed on arrival");

    const drawn = (await page.locator("main thead th").allInnerTexts()).map((t) => t.trim());
    if (JSON.stringify(drawn) !== JSON.stringify(COLUMNS))
      throw new Error(`the jobs table carries ${JSON.stringify(drawn)}`);
    const rows = await page.locator("main tbody tr").count();
    if (rows !== 0) throw new Error(`a run with no job lists ${rows} rows`);
  },
};

export const wrongTurns = {};
