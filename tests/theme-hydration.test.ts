import { isValidElement, type ReactElement } from "react";
import { describe, expect, it } from "vitest";
import RootLayout from "@/app/layout";

type HtmlProps = { suppressHydrationWarning?: boolean; children?: unknown };

describe("the theme script's class on <html> raises no hydration warning", () => {
  it("lets <html> differ from the server render, since the theme script sets its class before React loads", () => {
    const tree = RootLayout({ children: null }) as ReactElement<HtmlProps>;
    expect(isValidElement(tree)).toBe(true);
    expect(tree.type).toBe("html");
    expect(tree.props.suppressHydrationWarning).toBe(true);
  });
});
