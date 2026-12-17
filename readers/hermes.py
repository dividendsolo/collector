"""A Hermes profile's `jobs.json` as its list of jobs."""

import json

NOT_JSON = "jobs.json is not JSON"
NO_LIST = "jobs.json holds no list of jobs"


def read(text):
    """`jobs.json` -> its jobs, whether it holds them under `jobs` or at the top, and why no job was read."""
    try:
        data = json.loads(text or "")
    except ValueError:
        return [], NOT_JSON
    listed = data.get("jobs", data) if isinstance(data, dict) else data
    if not isinstance(listed, list):
        return [], NO_LIST
    records = [j for j in listed if isinstance(j, dict)]
    if not records:
        return [], "jobs.json holds no job"
    return records, None
