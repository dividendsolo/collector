import os from "node:os";
import path from "node:path";

process.env.COLLECTOR_COMMENT_KINDS ||= path.join(__dirname, "fixtures", "comment_kinds.json");
process.env.COLLECTOR_ENV = path.join(__dirname, "fixtures", "no-secrets.env.fixture");
process.env.COLLECTOR_AGENT_SETTING = path.join(os.tmpdir(), `collector-test-${process.pid}`, "agents.json");
for (const key of ["CARD_STORE_URL", "CARD_STORE_KEY"]) delete process.env[key];
