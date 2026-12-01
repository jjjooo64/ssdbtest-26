const STORAGE = (
  document.querySelector('meta[name="storage-domain"]')?.content ||
  "https://storage.test.jjj.ooo"
).replace(/\/$/, "");

const TOKEN_KEY = "storage-admin-token";

function path() {
  const p = location.pathname.replace(/\/+$/, "");
  return p || "/";
}

function token() {
  return sessionStorage.getItem(TOKEN_KEY) || "";
}

async function storage(urlPath, options) {
  const headers = { ...(options && options.headers) };
  const tok = token();
  if (tok) headers.Authorization = "Bearer " + tok;
  const res = await fetch(STORAGE + urlPath, { ...options, headers });
  const text = await res.text();
  let body = text;
  try { body = JSON.parse(text); } catch (_) {}
  if (!res.ok) {
    const msg = body && body.error ? body.error : text || res.statusText;
    throw new Error(msg);
  }
  return body;
}

function unwrap(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const keys = Object.keys(value);
  if (keys.length !== 1) return value;
  if (keys[0] === "S" || keys[0] === "N" || keys[0] === "BOOL") return value[keys[0]];
  if (keys[0] === "NULL") return null;
  return value;
}

function unwrapItem(item) {
  const out = {};
  for (const key of Object.keys(item || {})) out[key] = unwrap(item[key]);
  return out;
}

function quote(value) {
  return "'" + String(value).replace(/'/g, "''") + "'";
}

function el(html) {
  const node = document.createElement("template");
  node.innerHTML = html.trim();
  return node.content.firstChild;
}

function nav() {
  const here = path();
  return `
    <header>
      <a class="brand" href="/">${config.name}</a>
      <nav>
        <a href="/" class="${here === "/" ? "on" : ""}">Home</a>
        <a href="/admin" class="${here === "/admin" ? "on" : ""}">Admin</a>
      </nav>
    </header>
  `;
}

function renderHome() {
  document.body.replaceChildren(el(`
    <div class="wrap">
      ${nav()}
      <main>
        <h1>hey world, my name is ${config.name}</h1>
        <p>This page is static. Database calls happen only on <a href="/admin">/admin</a>.</p>
      </main>
    </div>
  `));
}

function renderMissing() {
  document.body.replaceChildren(el(`
    <div class="wrap">
      ${nav()}
      <main>
        <h1>Not found</h1>
        <p>No page at <code>${path()}</code>.</p>
      </main>
    </div>
  `));
}

function renderAdmin() {
  document.body.replaceChildren(el(`
    <div class="wrap">
      ${nav()}
      <main>
        <h1>Admin</h1>
        <p class="muted">${STORAGE}</p>
        <form id="token-form" class="row">
          <input id="token" type="password" placeholder="admin token" autocomplete="current-password" value="${token()}">
          <button type="submit">Save token</button>
          <button type="button" id="check">Check storage</button>
        </form>
        <p id="status" class="status"></p>

        <h2>Note</h2>
        <form id="note-form" class="stack">
          <input id="note-text" placeholder="text" required>
          <button type="submit">Insert</button>
        </form>
        <div id="notes"></div>

        <h2>Statement</h2>
        <form id="sql-form" class="stack">
          <textarea id="sql" rows="4" spellcheck="false"></textarea>
          <button type="submit">Run</button>
        </form>
        <pre id="sql-out"></pre>
      </main>
    </div>
  `));

  const status = document.getElementById("status");
  const sql = document.getElementById("sql");
  let table = "";

  function say(message, bad) {
    status.textContent = message;
    status.className = bad ? "status bad" : "status";
  }

  document.getElementById("token-form").addEventListener("submit", (event) => {
    event.preventDefault();
    sessionStorage.setItem(TOKEN_KEY, document.getElementById("token").value.trim());
    say("Token saved in this tab only.");
  });

  document.getElementById("check").addEventListener("click", async () => {
    try {
      const health = await storage("/");
      table = health.defaultTable || "";
      say("Up. Default table: " + table);
      sql.value = `SELECT * FROM "${table}" WHERE pk = 'note'`;
      await loadNotes();
    } catch (err) {
      say(err.message, true);
    }
  });

  document.getElementById("note-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!table) {
      say("Check storage first.", true);
      return;
    }
    const text = document.getElementById("note-text").value;
    const statement =
      `INSERT INTO "${table}" VALUE {'pk':'note','sk':${quote(Date.now())},'text':${quote(text)}}`;
    try {
      await storage("/query", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ statement })
      });
      document.getElementById("note-text").value = "";
      say("Inserted.");
      await loadNotes();
    } catch (err) {
      say(err.message, true);
    }
  });

  document.getElementById("sql-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const out = document.getElementById("sql-out");
    try {
      const result = await storage("/query", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ statement: sql.value })
      });
      out.textContent = JSON.stringify(result, null, 2);
      if (table) await loadNotes();
    } catch (err) {
      out.textContent = err.message;
    }
  });

  async function loadNotes() {
    const box = document.getElementById("notes");
    if (!table || !token()) {
      box.replaceChildren();
      return;
    }
    const result = await storage("/query", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ statement: `SELECT * FROM "${table}" WHERE pk = 'note'` })
    });
    const items = (result.Items || []).map(unwrapItem);
    items.sort((a, b) => String(a.sk).localeCompare(String(b.sk)));
    box.replaceChildren();
    if (!items.length) {
      box.append(el(`<p class="muted">No notes yet.</p>`));
      return;
    }
    for (const item of items) {
      const row = el(`
        <article class="note">
          <p></p>
          <button type="button">Delete</button>
        </article>
      `);
      row.querySelector("p").textContent = item.text || JSON.stringify(item);
      row.querySelector("button").addEventListener("click", async () => {
        try {
          await storage("/query", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              statement: `DELETE FROM "${table}" WHERE pk = 'note' AND sk = ${quote(item.sk)}`
            })
          });
          await loadNotes();
        } catch (err) {
          say(err.message, true);
        }
      });
      box.append(row);
    }
  }
}

function render() {
  const here = path();
  if (here === "/") renderHome();
  else if (here === "/admin") renderAdmin();
  else renderMissing();
}

document.addEventListener("click", (event) => {
  const link = event.target.closest("a");
  if (!link || link.origin !== location.origin) return;
  event.preventDefault();
  history.pushState(null, "", link.pathname);
  render();
});

window.addEventListener("popstate", render);
render();
