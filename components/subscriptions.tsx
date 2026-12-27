"use client";

import { money, monthly } from "@/lib/format";
import { AiPanels } from "./ai";
import { useLive } from "./data";
import { BlurToggle, Money, PanelHead, SkelRows } from "./ui";

const M = ({ n, cur }: { n: number; cur?: string }) => <Money>{money(n, cur || "USD")}</Money>;

export function SubscriptionsPage() {
  const { state } = useLive();
  const subs: any[] = state?.subscriptions || [];
  const active = subs.filter((x) => (x.status || "active") === "active");
  const totals: Record<string, number> = {};
  for (const x of active) totals[x.currency || "USD"] = (totals[x.currency || "USD"] || 0) + monthly(x);
  const sorted = [...active].sort((a, b) => monthly(b) - monthly(a));
  return (
    <div className="page">
      <AiPanels />
      <section className="panel">
        <PanelHead icon="receipt" title="Subscriptions">
          <span className="count">{active.length}</span>
          <span className="sub pages-sub">from config.json</span>
          <div className="tools pages-tools">
            <BlurToggle />
          </div>
        </PanelHead>
        <div className="wrap pages-wrap">
          <table className="subs">
            <thead>
              <tr>
                <th>Name</th>
                <th>Billing</th>
                <th>Renews</th>
                <th className="num">Charge</th>
                <th className="num">Per month</th>
                <th className="num">Per year</th>
              </tr>
            </thead>
            <tbody>
              {!state ? (
                <SkelRows n={6} cols={6} />
              ) : sorted.length ? (
                sorted.map((x, i) => (
                  <tr key={`${x.name}-${i}`}>
                    <td>{x.name}</td>
                    <td>{x.billing === "annual" ? "Annual" : "Monthly"}</td>
                    <td className="mono">{x.renews || <span className="sub pages-sub">—</span>}</td>
                    <td className="num mono">
                      <M n={x.amount} cur={x.currency} />
                    </td>
                    <td className="num mono">
                      <M n={monthly(x)} cur={x.currency} />
                    </td>
                    <td className="num mono">
                      <M n={monthly(x) * 12} cur={x.currency} />
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={6}>
                    <div className="soon">
                      <b>No subscriptions yet.</b>
                      <span>Add them to config.json under &quot;subscriptions&quot;.</span>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
            <tfoot>
              {Object.entries(totals).map(([cur, n]) => (
                <tr className="total" key={cur}>
                  <td>Total{Object.keys(totals).length > 1 ? ` (${cur})` : ""}</td>
                  <td />
                  <td />
                  <td />
                  <td className="num mono">
                    <M n={n} cur={cur} />
                  </td>
                  <td className="num mono">
                    <M n={n * 12} cur={cur} />
                  </td>
                </tr>
              ))}
            </tfoot>
          </table>
        </div>
      </section>
    </div>
  );
}
