"""`docker inspect`'s JSON for the containers on an engine, as job rows."""

import json
import re
from datetime import datetime, timezone


def time_of(text, tz=None):
    """A `docker inspect` time ("2026-12-08T04:11:02.35641235Z") as ISO in the zone handed in, or None for
    Docker's zero time (a container that never started) and anything unreadable."""
    m = re.match(r"^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d+))?Z$", text or "")
    if not m or m.group(1).startswith("0001-"):
        return None
    at = datetime.strptime(m.group(1), "%Y-%m-%dT%H:%M:%S").replace(tzinfo=timezone.utc)
    if m.group(2):
        at = at.replace(microsecond=int((m.group(2) + "000000")[:6]))
    return at.astimezone(tz).isoformat()


def read(inspected, now, skip_labels=()):
    """`docker inspect`'s JSON -> one job row per container, named for its Compose service when it has one, and why
    no row was read. A container with a restart policy is meant to run: it is enabled, and alive only while it runs.
    One with no policy ran once, so its last exit is its history."""
    try:
        containers = json.loads(inspected or "[]")
    except ValueError:
        return [], "docker inspect printed no JSON"
    jobs = []
    for c in containers if isinstance(containers, list) else []:
        if not isinstance(c, dict):
            continue
        config = c.get("Config") or {}
        labels = config.get("Labels") or {}
        if any(label in labels for label in skip_labels):
            continue
        state = c.get("State") or {}
        name = (c.get("Name") or "").lstrip("/")
        if name.startswith("buildx_buildkit_"):
            continue
        service = labels.get("com.docker.compose.service") or ""
        project = labels.get("com.docker.compose.project") or ""
        policy = ((c.get("HostConfig") or {}).get("RestartPolicy") or {}).get("Name") or "no"
        running = state.get("Status") == "running"
        health = (state.get("Health") or {}).get("Status") or ""
        code = state.get("ExitCode") or 0
        started = time_of(state.get("StartedAt"), now.tzinfo)
        status = ("unhealthy" if health == "unhealthy" else "ok") if running else f"exit {code}"
        jobs.append({
            "scheduler": "docker",
            "id": f"{project}/{service}" if service else name,
            "name": service or name,
            "schedule": "always on" if policy != "no" else "run once",
            "schedule_raw": f"restart: {policy}",
            "state": state.get("Status") or "unknown",
            "enabled": running or policy != "no",
            "script": (config.get("Image") or "").split("/")[-1],
            "agent": False,
            "last_run_at": started,
            "last_status": status,
            "last_error": state.get("Error") or ("killed: out of memory" if state.get("OOMKilled") else ""),
            "next_run_at": None,
            "failure_streak": 0,
            "runs_1h": None,
            "runs_24h": None,
            "fails_24h": None,
            "image": config.get("Image"),
            "project": project,
            "command": " ".join(config.get("Cmd") or []),
            "runs": [{
                "at": started,
                "finished": time_of(state.get("FinishedAt"), now.tzinfo),
                "status": status,
                "error": "",
                "delivery": None,
            }] if started else [],
        })
    rows = sorted(jobs, key=lambda j: (j["name"], j["id"]))
    if not rows:
        return [], "this engine has no container to read"
    return rows, None
