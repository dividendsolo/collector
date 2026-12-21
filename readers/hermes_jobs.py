"""One Hermes profile's jobs: each row from its `jobs.json` record, the runs its `executions.db` holds, and what the
machine answered for its script."""

import json
import os

DRY_RUNS_DIR = "dry-runs"
DRY_RUN_KEEP = 10
DRY_RUN_KINDS = ("email", "file", "card", "comment")


def scheduler(profile):
    """The name the page shows for a profile's scheduler: the default profile is plain Hermes."""
    return "Hermes" if profile == "default" else f"Hermes ({profile})"


def failed(job):
    """A job whose last run did not end ok: only that job's row carries why it failed."""
    return bool(job.get("last_status")) and not str(job.get("last_status")).startswith("ok")


def script_name(script):
    """The name a job's dry-run reports sit under: its script's basename, since Hermes runs the script it names."""
    name = os.path.basename((script or "").split()[0]) if script else ""
    return "" if name in (".", "..") else name


def report_paths(home, script):
    """Every dry-run report a job wrote, by name: the `.json` files under `<home>/dry-runs/<script name>/`, a dot-file
    or a file that is not `.json` skipped. A missing folder is no report rather than an error, as every other read here
    is without its file."""
    name = script_name(script)
    if not name:
        return []
    folder = os.path.join(home, DRY_RUNS_DIR, name)
    try:
        files = sorted(os.listdir(folder))
    except OSError:
        return []
    return [os.path.join(folder, filename) for filename in files
            if not filename.startswith(".") and filename.endswith(".json")]


def dry_runs(script, texts):
    """The newest ten dry-run reports a job wrote, newest first. Each report is one JSON object: its job, `dry_run:
    true`, when, ok, and the effects it would have. A text that is not one is no report rather than an error, as every
    other read here is without its file."""
    name = script_name(script)
    reports = []
    if not name:
        return reports
    for text in texts:
        try:
            row = json.loads(text or "")
        except (TypeError, ValueError):
            continue
        if not isinstance(row, dict) or row.get("job") != name or row.get("dry_run") is not True:
            continue
        if not isinstance(row.get("at"), str):
            continue
        effects = []
        for effect in row.get("effects") or []:
            if not isinstance(effect, dict) or effect.get("kind") not in DRY_RUN_KINDS:
                continue
            effects.append({"kind": effect["kind"], "target": str(effect.get("target") or "")[:500],
                            "detail": str(effect.get("detail") or "")[:500]})
        reports.append({"job": name, "dry_run": True, "at": row.get("at"), "ok": bool(row.get("ok")),
                        "effects": effects})
    reports.sort(key=lambda report: str(report.get("at") or ""), reverse=True)
    return reports[:DRY_RUN_KEEP]


def read(profile, listed, counts, history, details):
    """One Hermes profile's job rows. `listed` is the profile's `jobs.json` records; `counts` maps a job id to its runs
    in the hour, its runs in the day and its failures in the day; `history` to its newest runs; `details` to what the
    machine answered for it: the script's own facts under `script`, the log a failed run left under `log`, and the text
    of each dry-run report its script wrote under `reports`."""
    rows = []
    for job in listed:
        at = job.get("id")
        hour, day, fails = counts.get(at, (0, 0, 0))
        detail = details.get(at) or {}
        skills = list(job.get("skills") or []) + ([job["skill"]] if job.get("skill") else [])
        row = {
            "scheduler": scheduler(profile),
            "id": at,
            "name": job.get("name"),
            "schedule": (job.get("schedule") or {}).get("display") or job.get("schedule_display"),
            "state": job.get("state"),
            "enabled": bool(job.get("enabled")),
            "script": job.get("script"),
            "agent": not job.get("no_agent") and not job.get("script"),
            "last_run_at": job.get("last_run_at"),
            "last_status": job.get("last_status"),
            "last_error": (job.get("last_error") or job.get("last_delivery_error") or "")[:300],
            "next_run_at": job.get("next_run_at"),
            "failure_streak": job.get("failure_streak") or 0,
            "runs_1h": hour,
            "runs_24h": day,
            "fails_24h": fails,
            "profile": profile,
            "schedule_raw": (job.get("schedule") or {}).get("expr") or (job.get("schedule") or {}).get("display"),
            "prompt": (job.get("prompt") or "")[:20000],
            "prompt_chars": len(job.get("prompt") or ""),
            "skills": skills,
            "model": job.get("model") or job.get("model_snapshot"),
            "provider": job.get("provider") or job.get("provider_snapshot"),
            "deliver": job.get("deliver"),
            "workdir": job.get("workdir"),
            "created_at": job.get("created_at"),
            "paused_reason": job.get("paused_reason"),
            "total_runs": (job.get("repeat") or {}).get("completed"),
            "runs": history.get(at, []),
        }
        row.update(detail.get("script") or {})
        if failed(job):
            row.update(detail.get("log") or {})
        row["dry_runs"] = dry_runs(job.get("script"), detail.get("reports") or [])
        rows.append(row)
    return rows, None
