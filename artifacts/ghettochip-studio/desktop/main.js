"use strict";

// Chiptune Studio desktop shell.
// The app serves its own bundled studio page from a loopback address, so it
// runs fully offline and never needs an account or a sign-in.

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

const HOST = "127.0.0.1";
const DEFAULT_PORT = 47821;
const PORT_ATTEMPTS = 12;

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".ico": "image/x-icon",
  ".wasm": "application/wasm",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
};

function sendFile(req, res, filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const type = MIME_TYPES[ext] || "application/octet-stream";
  res.writeHead(200, {
    "Content-Type": type,
    "Content-Length": fs.statSync(filePath).size,
    "Cache-Control": "no-store",
  });
  if (req.method === "HEAD") {
    res.end();
    return;
  }
  const stream = fs.createReadStream(filePath);
  stream.on("error", () => {
    if (!res.headersSent) res.writeHead(500);
    res.end();
  });
  stream.pipe(res);
}

function createStaticHandler(rootDir) {
  const root = path.resolve(rootDir);
  return (req, res) => {
    try {
      if (req.method !== "GET" && req.method !== "HEAD") {
        res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Method not allowed");
        return;
      }

      let pathname;
      try {
        const requestUrl = new URL(req.url || "/", `http://${HOST}`);
        pathname = decodeURIComponent(requestUrl.pathname);
      } catch (_error) {
        res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Bad request");
        return;
      }

      // Offline desktop mode: account, store, and publishing endpoints are
      // answered locally so the studio switches to local mode at once.
      if (pathname === "/api" || pathname.startsWith("/api/")) {
        res.writeHead(404, {
          "Content-Type": "application/json; charset=utf-8",
        });
        res.end(JSON.stringify({ error: "Offline desktop mode" }));
        return;
      }

      if (
        pathname === "/" ||
        pathname === "/studio" ||
        pathname === "/studio/"
      ) {
        pathname = "/studio/index.html";
      }

      const filePath = path.resolve(root, "." + pathname);
      if (filePath !== root && !filePath.startsWith(root + path.sep)) {
        res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Forbidden");
        return;
      }

      let stats;
      try {
        stats = fs.statSync(filePath);
      } catch (_error) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Not found");
        return;
      }
      if (stats.isDirectory()) {
        const indexFile = path.join(filePath, "index.html");
        if (!fs.existsSync(indexFile)) {
          res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("Not found");
          return;
        }
        sendFile(req, res, indexFile);
        return;
      }
      sendFile(req, res, filePath);
    } catch (_error) {
      if (!res.headersSent) {
        res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      }
      res.end("Server error");
    }
  };
}

function listenOnPort(server, port) {
  return new Promise((resolve, reject) => {
    const onError = (error) => {
      server.removeListener("listening", onListening);
      reject(error);
    };
    const onListening = () => {
      server.removeListener("error", onError);
      const address = server.address();
      resolve(address && typeof address === "object" ? address.port : port);
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(port, HOST);
  });
}

async function startStaticServer(rootDir, preferredPort = DEFAULT_PORT) {
  const server = http.createServer(createStaticHandler(rootDir));
  for (let offset = 0; offset < PORT_ATTEMPTS; offset++) {
    try {
      const port = await listenOnPort(server, preferredPort + offset);
      return { server, port };
    } catch (error) {
      if (!error || error.code !== "EADDRINUSE") throw error;
    }
  }
  const port = await listenOnPort(server, 0);
  return { server, port };
}

module.exports = {
  DEFAULT_PORT,
  createStaticHandler,
  startStaticServer,
};

if (process.versions && process.versions.electron) {
  const { app, BrowserWindow, Menu, dialog, session, shell } = require("electron");

  const APP_NAME = "Chiptune Studio";
  const RELEASES_URL =
    "https://github.com/donovansteitz-jpg/Chiptune-Studio-by-LUDUS/releases/latest";
  // `--smoke` starts the local server and hidden window, checks that the
  // studio page and engine loaded, prints a marker, and exits. CI uses it to
  // catch broken desktop packages before they reach a release.
  const SMOKE_MODE = process.argv.includes("--smoke");

  app.setName(APP_NAME);

  let mainWindow = null;
  let staticServer = null;

  function publicRoot() {
    if (app.isPackaged) {
      return path.join(process.resourcesPath, "public");
    }
    return path.join(__dirname, "..", "public");
  }

  function createMenu() {
    const isMac = process.platform === "darwin";
    const template = [
      ...(isMac ? [{ role: "appMenu" }] : []),
      {
        label: "File",
        submenu: [isMac ? { role: "close" } : { role: "quit" }],
      },
      {
        label: "Edit",
        submenu: [
          { role: "undo" },
          { role: "redo" },
          { type: "separator" },
          { role: "cut" },
          { role: "copy" },
          { role: "paste" },
          { role: "selectAll" },
        ],
      },
      {
        label: "View",
        submenu: [
          { role: "reload" },
          { role: "forceReload" },
          { type: "separator" },
          { role: "resetZoom" },
          { role: "zoomIn" },
          { role: "zoomOut" },
          { type: "separator" },
          { role: "togglefullscreen" },
        ],
      },
      {
        label: "Help",
        submenu: [
          {
            label: "Chiptune Studio releases",
            click: () => {
              void shell.openExternal(RELEASES_URL);
            },
          },
        ],
      },
    ];
    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  }

  async function runSmokeCheck(baseUrl) {
    let settled = false;
    const finish = (code, message) => {
      if (settled) return;
      settled = true;
      console.log(message);
      if (staticServer) staticServer.server.close();
      app.exit(code);
    };
    const timer = setTimeout(
      () => finish(1, "CHIPTUNE_SMOKE_FAIL timeout"),
      30000,
    );
    try {
      const window = new BrowserWindow({
        width: 1024,
        height: 700,
        show: false,
        webPreferences: {
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
          spellcheck: false,
        },
      });
      window.webContents.once("did-fail-load", (_event, code, description) => {
        clearTimeout(timer);
        finish(1, `CHIPTUNE_SMOKE_FAIL load ${code} ${description}`);
      });
      window.webContents.once("did-finish-load", async () => {
        try {
          const result = await window.webContents.executeJavaScript(
            `(() => ({
              ready: document.readyState,
              lab: Boolean(document.getElementById('btn-fm-lab')),
              save: Boolean(document.getElementById('btn-save')),
              retro: typeof window.RetroChips,
              tracks: typeof state !== 'undefined' && Array.isArray(state.tracks) ? state.tracks.length : 0
            }))()`,
          );
          clearTimeout(timer);
          if (result && result.lab && result.save && result.retro === "object" && result.tracks > 0) {
            finish(0, "CHIPTUNE_SMOKE_OK");
          } else {
            finish(1, `CHIPTUNE_SMOKE_FAIL check ${JSON.stringify(result)}`);
          }
        } catch (error) {
          clearTimeout(timer);
          finish(1, `CHIPTUNE_SMOKE_FAIL script ${error.message}`);
        }
      });
      await window.loadURL(`${baseUrl}/studio/index.html`);
    } catch (error) {
      clearTimeout(timer);
      finish(1, `CHIPTUNE_SMOKE_FAIL ${error.message}`);
    }
  }

  function createWindow(baseUrl) {
    mainWindow = new BrowserWindow({
      width: 1440,
      height: 900,
      minWidth: 1024,
      minHeight: 640,
      backgroundColor: "#0f0f0f",
      title: APP_NAME,
      icon: path.join(__dirname, "build", "icon.png"),
      show: false,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        spellcheck: false,
      },
    });

    mainWindow.once("ready-to-show", () => mainWindow.show());
    mainWindow.on("closed", () => {
      mainWindow = null;
    });

    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith("https://") || url.startsWith("http://")) {
        void shell.openExternal(url);
      }
      return { action: "deny" };
    });

    mainWindow.webContents.on("will-navigate", (event, url) => {
      if (!url.startsWith(baseUrl)) {
        event.preventDefault();
        if (url.startsWith("https://") || url.startsWith("http://")) {
          void shell.openExternal(url);
        }
      }
    });

    void mainWindow.loadURL(`${baseUrl}/studio/index.html`);
  }

  const gotLock = app.requestSingleInstanceLock();
  if (!gotLock) {
    app.quit();
  } else {
    app.on("second-instance", () => {
      if (mainWindow) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.focus();
      }
    });

    app.whenReady().then(async () => {
      // Ask where to save exported captures and project files.
      session.defaultSession.on("will-download", (_event, item) => {
        const fileName = item.getFilename() || "chiptune-export";
        const target = dialog.showSaveDialogSync(mainWindow, {
          title: "Save from Chiptune Studio",
          defaultPath: path.join(app.getPath("downloads"), fileName),
        });
        if (!target) {
          item.cancel();
          return;
        }
        item.setSavePath(target);
      });

      try {
        staticServer = await startStaticServer(publicRoot(), DEFAULT_PORT);
      } catch (error) {
        if (SMOKE_MODE) {
          console.error(`CHIPTUNE_SMOKE_FAIL server ${error.message}`);
          app.exit(1);
          return;
        }
        dialog.showErrorBox(
          APP_NAME,
          `The local studio server could not start.\n\n${error.message}`,
        );
        app.quit();
        return;
      }

      const baseUrl = `http://${HOST}:${staticServer.port}`;
      if (SMOKE_MODE) {
        await runSmokeCheck(baseUrl);
        return;
      }
      createMenu();
      createWindow(baseUrl);

      app.on("activate", () => {
        if (BrowserWindow.getAllWindows().length === 0) createWindow(baseUrl);
      });
    });

    app.on("window-all-closed", () => {
      if (process.platform !== "darwin") app.quit();
    });

    app.on("before-quit", () => {
      if (staticServer) staticServer.server.close();
    });
  }
}
