import crypto from "node:crypto";
import { promises as fs } from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(__dirname, "public");
const dataDir = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(__dirname, "data");
const dataFile = path.join(dataDir, "signups.json");
const port = Number(process.env.PORT || 8787);

const statusValues = new Set(["参加", "请假", "待定"]);
const mimeTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml; charset=utf-8",
};

let writeQueue = Promise.resolve();

async function ensureDataFile() {
  await fs.mkdir(path.dirname(dataFile), { recursive: true });
  try {
    await fs.access(dataFile);
  } catch {
    await fs.writeFile(dataFile, JSON.stringify({ signups: [] }, null, 2));
  }
}

async function readData() {
  await ensureDataFile();
  const raw = await fs.readFile(dataFile, "utf8");
  const data = JSON.parse(raw || "{}");
  return { signups: Array.isArray(data.signups) ? data.signups : [] };
}

async function writeData(data) {
  writeQueue = writeQueue.then(() =>
    fs.writeFile(dataFile, JSON.stringify(data, null, 2))
  );
  return writeQueue;
}

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(payload));
}

function sendError(res, statusCode, message) {
  sendJson(res, statusCode, { error: message });
}

function cleanText(value, maxLength) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

function isYmd(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value || "");
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
    if (Buffer.concat(chunks).length > 1024 * 64) {
      throw new Error("请求内容太大");
    }
  }

  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? JSON.parse(raw) : {};
}

function normalizeSignup(input) {
  const date = cleanText(input.date, 10);
  const childName = cleanText(input.childName, 24);
  const parentName = cleanText(input.parentName, 24);
  const status = cleanText(input.status, 8) || "参加";
  const note = cleanText(input.note, 80);
  const ownerId = cleanText(input.ownerId, 80);

  if (!isYmd(date)) {
    return { error: "请选择课程日期" };
  }

  if (!childName) {
    return { error: "请填写孩子姓名" };
  }

  if (!statusValues.has(status)) {
    return { error: "请选择参加、请假或待定" };
  }

  return { date, childName, parentName, status, note, ownerId };
}

function sameName(a, b) {
  return a.trim().toLocaleLowerCase("zh-CN") === b.trim().toLocaleLowerCase("zh-CN");
}

async function handleApi(req, res, url) {
  if (req.method === "GET" && url.pathname === "/api/health") {
    sendJson(res, 200, { ok: true });
    return;
  }

  if (req.method === "GET" && url.pathname === "/api/signups") {
    const date = url.searchParams.get("date") || "";
    if (!isYmd(date)) {
      sendError(res, 400, "请选择课程日期");
      return;
    }

    const data = await readData();
    const signups = data.signups
      .filter((signup) => signup.date === date)
      .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
    sendJson(res, 200, { signups });
    return;
  }

  if (req.method === "POST" && url.pathname === "/api/signups") {
    const body = await readBody(req);
    const normalized = normalizeSignup(body);
    if (normalized.error) {
      sendError(res, 400, normalized.error);
      return;
    }

    const data = await readData();
    const duplicated = data.signups.some(
      (signup) => signup.date === normalized.date && sameName(signup.childName, normalized.childName)
    );

    if (duplicated) {
      sendError(res, 409, "这个孩子已经在当天接龙里");
      return;
    }

    const now = new Date().toISOString();
    const signup = {
      id: crypto.randomUUID(),
      ...normalized,
      createdAt: now,
      updatedAt: now,
    };

    data.signups.push(signup);
    await writeData(data);
    sendJson(res, 201, { signup });
    return;
  }

  const match = url.pathname.match(/^\/api\/signups\/([^/]+)$/);
  if (match && req.method === "PUT") {
    const id = decodeURIComponent(match[1]);
    const body = await readBody(req);
    const normalized = normalizeSignup(body);
    if (normalized.error) {
      sendError(res, 400, normalized.error);
      return;
    }

    const data = await readData();
    const index = data.signups.findIndex((signup) => signup.id === id);
    if (index === -1) {
      sendError(res, 404, "没有找到这条接龙");
      return;
    }

    const duplicated = data.signups.some(
      (signup) =>
        signup.id !== id &&
        signup.date === normalized.date &&
        sameName(signup.childName, normalized.childName)
    );

    if (duplicated) {
      sendError(res, 409, "这个孩子已经在当天接龙里");
      return;
    }

    data.signups[index] = {
      ...data.signups[index],
      ...normalized,
      updatedAt: new Date().toISOString(),
    };
    await writeData(data);
    sendJson(res, 200, { signup: data.signups[index] });
    return;
  }

  if (match && req.method === "DELETE") {
    const id = decodeURIComponent(match[1]);
    const data = await readData();
    const before = data.signups.length;
    data.signups = data.signups.filter((signup) => signup.id !== id);

    if (data.signups.length === before) {
      sendError(res, 404, "没有找到这条接龙");
      return;
    }

    await writeData(data);
    sendJson(res, 200, { ok: true });
    return;
  }

  sendError(res, 404, "接口不存在");
}

async function serveStatic(req, res, url) {
  const requestPath = decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname);
  const filePath = path.resolve(publicDir, `.${requestPath}`);

  if (!filePath.startsWith(publicDir)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  try {
    const data = await fs.readFile(filePath);
    const ext = path.extname(filePath);
    res.writeHead(200, {
      "Content-Type": mimeTypes[ext] || "application/octet-stream",
      "Cache-Control": "no-store",
    });
    res.end(data);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not Found");
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    if (url.pathname.startsWith("/api/")) {
      await handleApi(req, res, url);
      return;
    }

    await serveStatic(req, res, url);
  } catch (error) {
    const message = error instanceof Error ? error.message : "服务器出错了";
    sendError(res, 500, message);
  }
});

server.listen(port, () => {
  console.log(`Rugby signup tool: http://localhost:${port}`);
});
