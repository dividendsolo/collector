const MOST_SECONDS_WITHOUT_APPROVAL = 5;

type Kind = "time limit" | "fake slow program" | "responsiveness";

export function timingException(seconds: number, kind: Kind, why: string, approvedOn?: string): number {
  if (seconds > MOST_SECONDS_WITHOUT_APPROVAL && !approvedOn)
    throw new Error(`a ${seconds} s ${kind} test needs the owner's approval, with its date: ${why}`);
  return seconds;
}
