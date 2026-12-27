"use client";

import type { Domains } from "@/lib/server/domains";
import { useApi } from "./data";
import { Icon, PanelHead, SkelRows } from "./ui";

function DaysCell({ days, warnAt, failAt }: { days: number | null; warnAt: number; failAt: number }) {
  if (days == null) return <span className="sub pages-sub">—</span>;
  const cls = days <= failAt ? "failed" : days <= warnAt ? "warning" : "";
  return cls ? <span className={`pill pages-pill ${cls}`}>{days}</span> : days;
}

export function DomainsPage() {
  const { data: d } = useApi<Domains>("/api/domains");
  const list: any[] = d ? [...d.domains].sort((a, b) => (a.days ?? 1e9) - (b.days ?? 1e9)) : [];
  const cf = d?.cloudflare;
  const needs = list.some((x) => x.registered && x.renew_source === "Cloudflare");
  const showKeys = d && needs && !(cf?.present && !cf?.error);
  const [cls, word] = cf?.error ? ["failed", "Refused"] : cf?.present ? ["ok", "Added"] : ["warning", "Missing"];
  return (
    <div className="page">
      <section className="panel">
        <PanelHead icon="globe">
          <span className="count">{list.length}</span>
          <span className="sub pages-sub">from the public registry (RDAP or whois), checked every 12 hours</span>
        </PanelHead>
        <div className="wrap pages-wrap">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Registrar</th>
                <th>Registered</th>
                <th>Expires</th>
                <th className="num">Days left</th>
                <th>Auto-renew</th>
                <th>HTTPS certificate</th>
                <th className="num">Days left</th>
              </tr>
            </thead>
            <tbody>
              {!d ? (
                <SkelRows n={4} cols={8} />
              ) : list.length ? (
                list.map((x) =>
                  x.registered ? (
                    <tr key={x.name}>
                      <td>
                        <a className="plain mono" href={`https://${x.name}`} target="_blank" rel="noopener">
                          {x.name}
                        </a>
                      </td>
                      <td>{x.registrar || "—"}</td>
                      <td className="mono">{x.since || "—"}</td>
                      <td className="mono">{x.expires}</td>
                      <td className="num mono">
                        <DaysCell days={x.days} warnAt={30} failAt={7} />
                      </td>
                      <td>
                        {x.auto_renew === true ? (
                          "On"
                        ) : x.auto_renew === false ? (
                          <span className="pill pages-pill warning">Off</span>
                        ) : (
                          <span className="sub pages-sub">—</span>
                        )}
                      </td>
                      <td className="mono">{x.ssl_expires || "—"}</td>
                      <td className="num mono">
                        <DaysCell days={x.ssl_days} warnAt={14} failAt={14} />
                      </td>
                    </tr>
                  ) : (
                    <tr key={x.name}>
                      <td className="mono">{x.name}</td>
                      <td colSpan={7}>
                        {x.error ? (
                          <span className="pill pages-pill warning">{x.error}</span>
                        ) : (
                          <>
                            <span className="pill pages-pill failed">Not registered</span>{" "}
                            <span className="sub pages-sub">anyone can buy it</span>
                          </>
                        )}
                      </td>
                    </tr>
                  ),
                )
              ) : (
                <tr>
                  <td colSpan={8} className="sub pages-sub">
                    No domains yet. Add them to &quot;domains&quot; in config.json.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
      {showKeys ? (
        <section className="panel" id="dom-keys">
          <div className="panel-head pages-panel-head">
            <Icon name="globe" />
            <h2>Cloudflare key for auto-renew</h2>
            <span className="sub pages-sub mono">{cf?.key || "CLOUDFLARE_REGISTRAR_TOKEN"}</span>
            <div className="tools pages-tools">
              <span className={`pill pages-pill ${cls}`}>
                <span className="dot pages-dot" />
                {word}
              </span>
            </div>
          </div>
          {cf?.error ? <div className="err">{cf?.error}</div> : null}
          <ol className="steps">
            <li>
              Open{" "}
              <a href="https://dash.cloudflare.com/profile/api-tokens" target="_blank" rel="noopener">
                Cloudflare API tokens
              </a>{" "}
              and click <b>Create Token</b>.
            </li>
            <li>
              At the bottom, next to <b>Create Custom Token</b>, click <b>Get started</b>.
            </li>
            <li>
              Token name: <code>Collector</code>.
            </li>
            <li>
              Permissions: choose <b>Account</b>, then <b>Registrar: Domains</b>, then <b>Read</b>. Click{" "}
              <b>+ Add more</b> and choose <b>Account</b>, then <b>Account Settings</b>, then <b>Read</b>.
            </li>
            <li>
              Account Resources: <b>Include</b>, then your account.
            </li>
            <li>
              Click <b>Continue to summary</b>, then <b>Create Token</b>, and copy the token.
            </li>
            <li>
              Open <code>{d?.env_path || ".env"}</code>, paste the token after{" "}
              <code>{cf?.key || "CLOUDFLARE_REGISTRAR_TOKEN"}=</code> on its own line, and save. Collector reads the
              file at once.
            </li>
          </ol>
        </section>
      ) : null}
    </div>
  );
}
