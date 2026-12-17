"""The sshd settings that should not be on, read out of `sshd -T` or a configuration file."""

DIRECTIVES = ("passwordauthentication", "permitrootlogin")


def read(text):
    """The two settings, read the same way out of `sshd -T` (whose keys are lower case) and out of the config file
    (whose directive names are not): a line that is not commented out and sets the directive to `yes`. Anything else
    is off — `no`, `prohibit-password`, a directive that is only commented out, and an `Include` this reader does not
    follow. Off for both, with the reason, when the text holds no setting at all."""
    set_to = {}
    for line in (text or "").splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        parts = line.split(None, 1)
        if parts[0].lower() not in DIRECTIVES:
            continue
        set_to[parts[0].lower()] = parts[1].split("#")[0].strip().lower() if len(parts) > 1 else ""
    if not set_to:
        return {name: False for name in DIRECTIVES}, "no sshd setting in this text"
    return {name: set_to.get(name) == "yes" for name in DIRECTIVES}, None
