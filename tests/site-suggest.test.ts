import http from "node:http";
import { afterAll, describe, expect, it } from "vitest";
import { cloudflareSiteUrls, suggestSites, vercelSiteUrls } from "@/lib/server/site-suggest";

const servers: http.Server[] = [];

const serve = async (respond: http.RequestListener) => {
  const server = http.createServer(respond);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  return `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`;
};

afterAll(() => {
  for (const server of servers) server.close();
});

describe("the sites an install can suggest", () => {
  it("takes a Vercel project's production domain when it has one, and its vercel.app address when it does not", () => {
    expect(
      vercelSiteUrls([
        { name: "app-one" },
        { name: "app-two", targets: { production: { alias: ["two.example.com", "www.two.example.com"] } } },
        { name: "" },
        {},
      ]),
    ).toEqual(["https://app-one.vercel.app", "https://two.example.com"]);
  });

  it("takes each Cloudflare registrar domain as an https site", () => {
    expect(cloudflareSiteUrls([{ name: "example.com" }, { name: "shop.example.com" }, { nope: true }])).toEqual([
      "https://example.com",
      "https://shop.example.com",
    ]);
  });

  it("asks Vercel and Cloudflare with the tokens, covers every team, and answers each site once", async () => {
    const seen: string[] = [];
    const url = await serve((req, res) => {
      seen.push(`${req.headers.authorization} ${req.url}`);
      const body = (value: unknown) =>
        res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(value));
      if (req.url === "/v2/teams") return body({ teams: [{ id: "team_1" }] });
      if (req.url === "/v9/projects?limit=100") return body({ projects: [{ name: "app-one" }] });
      if (req.url === "/v9/projects?limit=100&teamId=team_1")
        return body({ projects: [{ name: "app-two", targets: { production: { alias: ["two.example.com"] } } }] });
      if (req.url === "/accounts") return body({ result: [{ id: "acct_1" }] });
      if (req.url === "/accounts/acct_1/registrar/domains") return body({ result: [{ name: "example.com" }] });
      res.writeHead(404).end("{}");
    });

    const sites = await suggestSites(
      { vercel: "vercel-token", cloudflare: "cloudflare-token" },
      { vercel: url, cloudflare: url },
    );

    expect(sites).toEqual(["https://app-one.vercel.app", "https://two.example.com", "https://example.com"]);
    expect(seen).toContain(`Bearer vercel-token /v9/projects?limit=100&teamId=team_1`);
    expect(seen).toContain("Bearer cloudflare-token /accounts/acct_1/registrar/domains");
  });

  it("reads one service alone, and answers nothing for a token it does not hold", async () => {
    const seen: string[] = [];
    const url = await serve((req, res) => {
      seen.push(req.url ?? "");
      if (req.url === "/accounts")
        return res.writeHead(200, { "content-type": "application/json" }).end('{"result":[]}');
      res.writeHead(404).end("{}");
    });

    expect(await suggestSites({ cloudflare: "cloudflare-token" }, { vercel: url, cloudflare: url })).toEqual([]);
    expect(seen).toEqual(["/accounts"]);
    expect(await suggestSites({}, { vercel: url, cloudflare: url })).toEqual([]);
  });

  it("answers the sites it could read when one of the two refuses the token", async () => {
    const url = await serve((req, res) => {
      const body = (value: unknown) =>
        res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(value));
      if (req.url === "/accounts") return res.writeHead(401).end('{"errors":[{"code":10000}]}');
      if (req.url === "/v2/teams") return body({ teams: [] });
      if (req.url?.startsWith("/v9/projects")) return body({ projects: [{ name: "app-one" }] });
      res.writeHead(404).end("{}");
    });

    expect(
      await suggestSites({ vercel: "vercel-token", cloudflare: "cloudflare-token" }, { vercel: url, cloudflare: url }),
    ).toEqual(["https://app-one.vercel.app"]);
  });
});
