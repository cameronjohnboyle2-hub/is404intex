const http = require("node:http");
const { readFile } = require("node:fs/promises");
const path = require("node:path");

const pagePath = path.join(__dirname, "index.html");
const port = Number.parseInt(process.env.PORT || "3000", 10);

const server = http.createServer(async (request, response) => {
  const pathname = new URL(request.url, `http://${request.headers.host || "localhost"}`).pathname;

  if (request.method !== "GET" || (pathname !== "/" && pathname !== "/index.html")) {
    response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    response.end("Not found");
    return;
  }

  try {
    const page = await readFile(pagePath);
    response.writeHead(200, {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    });
    response.end(page);
  } catch (error) {
    console.error("Could not read index.html:", error);
    response.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
    response.end("Could not load the staff sign-in page.");
  }
});

server.listen(port, "127.0.0.1", () => {
  console.log(`Staff sign-in page running at http://localhost:${port}`);
  console.log("Press Ctrl+C to stop the server.");
});
