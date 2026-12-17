"""`launchctl list` as launchd's loaded jobs."""


def read(listed):
    """`launchctl list` -> label -> (pid, status), the pid one job runs under and the exit status launchd holds for
    it, and why no job was read. The first line is the column titles."""
    exits = {}
    for line in (listed or "").splitlines()[1:]:
        pid, status, label = (line.split("\t") + ["", "", ""])[:3]
        exits[label] = (pid, status)
    if not exits:
        return {}, "launchctl listed no job"
    return exits, None
