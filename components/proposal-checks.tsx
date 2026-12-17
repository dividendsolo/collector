import { CHECK_QUESTIONS, type Check } from "@/lib/proposal-checks";

export function ProposalChecks({ checks }: { checks: Check[] }) {
  const missing = checks.filter((c) => c.state === "missing");
  return (
    <div className="checks-body">
      <ul className="check-list">
        {checks.map((c) => (
          <li key={c.name} className="check" data-state={c.state}>
            {c.reason}
          </li>
        ))}
      </ul>
      {missing.length ? (
        <div className="check-ask">
          <span className="sub">Ask in discovery</span>
          <ul>
            {missing.map((c) => (
              <li key={c.name}>{CHECK_QUESTIONS[c.name]}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
