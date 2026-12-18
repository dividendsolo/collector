const COLUMNS = ["From", "To", "Message", "When"];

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
  async unhandled({ page, baseURL }) {
    await page.goto(`${baseURL}/#/inbox`);
    await settle(page, "Inbox", "Inbox");
    await page.getByText("unhandled").first().waitFor();
    const drawn = (await page.locator("main thead th").allInnerTexts()).map((t) => t.trim());
    if (JSON.stringify(drawn.slice(0, COLUMNS.length)) !== JSON.stringify(COLUMNS))
      throw new Error(`the inbox table starts with ${JSON.stringify(drawn)}`);
    await page.getByText("Nothing unhandled.").first().waitFor();
    await page.getByText("Every message that came through has been handled.").first().waitFor();
    const handled = page.getByRole("button", { name: /^Handled\s*0$/ });
    await handled.first().waitFor();
    const buttons = await handled.count();
    if (buttons !== 1) throw new Error(`the page draws ${buttons} "Handled 0" buttons`);
  },
};

export const wrongTurns = {};
