"""An ISO time as the epoch second a row sorts by, and the words for one it cannot read."""

from datetime import datetime


def epoch(at):
    """The epoch second an ISO `at` names, or None when it is missing or unreadable."""
    try:
        return datetime.fromisoformat(str(at).replace("Z", "+00:00")).timestamp()
    except (TypeError, ValueError):
        return None
