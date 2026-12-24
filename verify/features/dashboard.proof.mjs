const PANELS = [
  "Priority tasks",
  "Crew",
  "Current work",
  "Waiting on you",
  "Work",
  "Jog and GitHub limits",
  "AI usage",
  "Service health",
];

const EMPTY = [
  "No foreman on any machine.",
  "No open work and nothing running.",
  "Nothing waits on you.",
  "No Hermes profiles found.",
  "No services in config.json yet.",
];

const LINKS = [
  ["#/work", "Work"],
  ["#/apis", "APIs"],
  ["#/services", "Services"],
  ["#/subscriptions", "Subscriptions"],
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
  async panels({ page, baseURL }) {
    await page.goto(`${baseURL}/`);
    await settle(page, "Dashboard", "Dashboard");
    const drawn = (await page.locator("main h2").allInnerTexts()).map((t) => t.trim());
    if (JSON.stringify(drawn) !== JSON.stringify(PANELS))
      throw new Error(`the Dashboard draws ${JSON.stringify(drawn)}, not its panels`);
    for (const text of EMPTY) {
      const shown = page.getByText(text, { exact: true }).first();
      await shown.waitFor();
      if (!(await shown.isVisible())) throw new Error(`"${text}" is on the page but not shown`);
    }
    await page.getByRole("button", { name: "New card" }).waitFor();
  },

  async links({ page, baseURL }) {
    for (const [href, crumb] of LINKS) {
      await page.goto(`${baseURL}/`);
      await settle(page, "Dashboard", "Dashboard");
      const link = page.locator(`main a[href="${href}"]`).first();
      await link.waitFor();
      if ((await page.locator(`main a[href="${href}"]`).count()) !== 1)
        throw new Error(`the Dashboard offers more than one link to ${href}`);
      await link.click();
      await settle(page, crumb, crumb);
    }
  },
};

export const wrongTurns = {
  async "unknown-card"({ page, baseURL }) {
    await page.goto(`${baseURL}/#/card/agent-stack/1`);
    await page.waitForFunction(() => {
      const c = (document.querySelector("header.topbar #crumb")?.textContent || "").trim();
      const m = document.querySelector('nav[aria-label="Pages"] a[aria-current="page"] .label');
      const link = document.querySelector('header.topbar #crumb a[aria-label="agent-stack#1"]');
      return (
        c.startsWith("Work / Card") &&
        (m?.textContent || "").trim() === "Work" &&
        (link?.textContent || "").trim() === "#1"
      );
    });
  },
};
