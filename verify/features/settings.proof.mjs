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

const FIRST = "Run Collector in a container?";
const LAST = "What should Debug and fix and Start open?";
const HERMES = "Monitor the Hermes cron jobs and profiles found here?";

export const paths = {
  async rows({ page, baseURL }) {
    await page.goto(`${baseURL}/#/settings`);
    await settle(page, "Settings", "Settings");
    await page.locator(".settings-row").first().waitFor();
    if ((await page.getByRole("heading", { name: "Settings" }).count()) !== 1)
      throw new Error("the page draws no Settings panel head");
    const drawn = await page
      .locator(".settings-row .settings-question")
      .evaluateAll((nodes) => nodes.map((n) => (n.textContent || "").trim()));
    if (drawn.length < 20) throw new Error(`the page draws ${drawn.length} answers, not the install's set`);
    if (drawn[0] !== FIRST) throw new Error(`the first row is "${drawn[0]}", not "${FIRST}"`);
    if (drawn[drawn.length - 1] !== LAST)
      throw new Error(`the last row is "${drawn[drawn.length - 1]}", not "${LAST}"`);
    const bare = await page
      .locator(".settings-row")
      .evaluateAll((rows) => rows.filter((r) => !r.querySelector("button, select, textarea, input")).length);
    if (bare !== 0) throw new Error(`${bare} answers draw no control`);
    const container = page.locator(".settings-row", { hasText: FIRST }).locator("button.settings-tick");
    const reads = (await container.innerText()).trim();
    if (reads !== "Off") throw new Error(`the container answer reads "${reads}", not "Off" with no config.json`);
    if ((await container.getAttribute("aria-pressed")) !== "false")
      throw new Error("the container answer's button does not report itself off");
    const hermes = page.locator(".settings-row", { hasText: HERMES }).locator("button.settings-tick");
    const hermesReads = (await hermes.innerText()).trim();
    if (hermesReads !== "On") throw new Error(`the Hermes answer reads "${hermesReads}", not "On" as its default`);
  },
};

export const wrongTurns = {};
