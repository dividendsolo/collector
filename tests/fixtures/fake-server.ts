import fs from "node:fs";
import http from "node:http";
import path from "node:path";

const id = fs.readFileSync(path.join(process.cwd(), ".next", "BUILD_ID"), "utf8").trim();
const port = Number(process.env.COLLECTOR_PORT || 4000);

if (id === "exit") process.exit(7);
if (id === "mute") {
  setInterval(() => {}, 1000);
} else {
  const server = http.createServer((req, res) => {
    if (req.url === "/api/version") {
      res.writeHead(200, { "Content-Type": "text/plain" });
      res.end(id);
      return;
    }
    res.writeHead(404);
    res.end();
  });
  server.listen(port, "127.0.0.1");
  process.on("SIGTERM", () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 300).unref();
  });
}
