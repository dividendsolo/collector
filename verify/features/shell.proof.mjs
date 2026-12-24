const RAIL = 'nav[aria-label="Pages"]';
const LABELS = [
  "Dashboard",
  "Analytics",
  "Proposals",
  "Briefs",
  "Inbox",
  "Agents",
  "Crew",
  "Work",
  "Cron Jobs",
  "Projects",
  "Domains",
  "Services",
  "Network",
  "APIs",
  "Subscriptions",
  "Card flow",
  "Settings",
];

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
  async rail({ page, baseURL }) {
    await page.goto(`${baseURL}/`);
    await page.locator(`${RAIL} a.home`).waitFor();
    await settle(page, "Dashboard", "Dashboard");
    const home = (await page.locator(`${RAIL} a.home`).innerText()).trim();
    if (home !== "Collector on GitHub")
      throw new Error(`the rail's home link reads "${home}", not "Collector on GitHub"`);
    const drawn = await page
      .locator(`${RAIL} a.item .label`)
      .evaluateAll((nodes) => nodes.map((n) => (n.textContent || "").trim()));
    if (JSON.stringify(drawn) !== JSON.stringify(LABELS))
      throw new Error(`the rail draws ${drawn.join(", ")}, not NAV's order`);
    const separators = await page.locator(`${RAIL} div.sep[role="separator"]`).count();
    if (separators !== 2) throw new Error(`the rail draws ${separators} separators, not two`);
  },

  async "route-work"({ page, baseURL }) {
    await page.goto(`${baseURL}/#/work`);
    await settle(page, "Work", "Work");
  },

  async "route-cron"({ page, baseURL }) {
    await page.goto(`${baseURL}/#/cron`);
    await settle(page, "Cron Jobs", "Cron Jobs");
  },

  async "route-projects"({ page, baseURL }) {
    await page.goto(`${baseURL}/#/projects`);
    await settle(page, "Projects", "Projects");
  },

  async "route-inbox"({ page, baseURL }) {
    await page.goto(`${baseURL}/#/inbox`);
    await settle(page, "Inbox", "Inbox");
  },

  async "route-services"({ page, baseURL }) {
    await page.goto(`${baseURL}/#/services`);
    await settle(page, "Services", "Services");
  },
};

export const wrongTurns = {
  async "unknown-route"({ page, baseURL }) {
    await page.goto(`${baseURL}/#/nope`);
    await settle(page, "Dashboard", "Dashboard");
    const work = page.locator(`${RAIL} a.item`).filter({ hasText: /^Work/ });
    if ((await work.count()) !== 1) throw new Error("the rail lost the Work link on an unknown hash");
  },
};
