const SESSION_SECONDS = 8 * 60 * 60;
const MAX_PDF_BYTES = 40 * 1024 * 1024;
const MAX_COVER_BYTES = 2 * 1024 * 1024;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...headers },
  });
}

function fail(status, message) {
  throw new HttpError(status, message);
}

function uid() {
  return crypto.randomUUID();
}

function slugify(value) {
  return value.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 72) || uid();
}

function cookieValue(request, name) {
  return request.headers.get("Cookie")?.split(";").map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`))?.slice(name.length + 1);
}

function cookie(name, value, request, maxAge) {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

function sessionCookieName(request) {
  return new URL(request.url).protocol === "https:" ? "__Host-admin_session" : "admin_session";
}

function b64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function decodeB64url(value) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((value.length + 3) % 4);
  return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
}

async function hmac(value, secret) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value)));
}

async function issueSession(userId, env) {
  const payload = b64url(new TextEncoder().encode(JSON.stringify({
    id: String(userId),
    exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS,
  })));
  return `${payload}.${b64url(await hmac(payload, env.SESSION_SECRET))}`;
}

async function requireAdmin(request, env) {
  const token = cookieValue(request, sessionCookieName(request));
  if (!token) fail(401, "Administrator sign-in required.");
  if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32 || !env.ADMIN_GITHUB_ID) {
    fail(503, "Administrator authentication is not configured.");
  }
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra || payload.length > 2048
    || !/^[A-Za-z0-9_-]+$/.test(payload) || !/^[A-Za-z0-9_-]{43}$/.test(signature)) {
    fail(401, "Administrator session is invalid.");
  }
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(env.SESSION_SECRET),
    { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const valid = await crypto.subtle.verify("HMAC", key, decodeB64url(signature), new TextEncoder().encode(payload));
  if (!valid) fail(401, "Administrator session is invalid.");
  let data;
  try {
    data = JSON.parse(new TextDecoder().decode(decodeB64url(payload)));
  } catch {
    fail(401, "Administrator session is invalid.");
  }
  if (data.id !== String(env.ADMIN_GITHUB_ID) || data.exp <= Math.floor(Date.now() / 1000)) {
    fail(401, "Administrator session is invalid or expired.");
  }
  return data;
}

function requireSameOrigin(request) {
  const origin = request.headers.get("Origin");
  if (!origin || origin !== new URL(request.url).origin) fail(403, "Cross-origin requests are not allowed.");
}

async function bodyJson(request) {
  let body;
  try {
    body = await request.json();
  } catch {
    fail(400, "Request body must be valid JSON.");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) fail(400, "Request body must be a JSON object.");
  return body;
}

function text(value, field, max = 5000) {
  if (typeof value !== "string" || value.trim().length > max) fail(400, `${field} is invalid.`);
  return value.trim();
}

function bool(value, field) {
  if (typeof value !== "boolean") fail(400, `${field} must be true or false.`);
  return value ? 1 : 0;
}

async function setting(env, key, fallback = "") {
  const result = await env.DB.prepare("SELECT value FROM settings WHERE key = ?").bind(key).first();
  return result?.value ?? fallback;
}

async function bookBySlug(env, slug, includeDraft = false) {
  const query = env.DB.prepare(
    `SELECT b.*, c.name AS category_name,
      (SELECT COUNT(*) FROM likes l WHERE l.book_id = b.id) AS likes
     FROM books b LEFT JOIN categories c ON c.id = b.category_id
     WHERE b.slug = ? ${includeDraft ? "" : "AND b.published = 1"}`,
  ).bind(slug);
  return query.first();
}

function publicBook(row) {
  if (!row) return null;
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    author: row.author,
    description: row.description,
    category_id: row.category_id,
    category_name: row.category_name,
    published: Boolean(row.published),
    featured: Boolean(row.featured),
    page_count: row.page_count,
    downloads: row.downloads,
    views: row.views,
    likes: row.likes ?? 0,
    cover_url: row.cover_key ? `/api/covers/${row.id}` : "",
    created_at: row.created_at,
  };
}

async function settingsObject(env) {
  const rows = await env.DB.prepare("SELECT key, value FROM settings").all();
  const values = Object.fromEntries(rows.results.map((row) => [row.key, row.value]));
  try {
    values.featured_books = JSON.parse(values.featured_books || "[]");
  } catch {
    values.featured_books = [];
  }
  return values;
}

async function publicBooks(request, env) {
  const url = new URL(request.url);
  const search = (url.searchParams.get("q") || "").trim().slice(0, 100);
  const category = url.searchParams.get("category") || "";
  const sort = url.searchParams.get("sort") || "latest";
  const featured = url.searchParams.get("featured") === "true";
  const order = sort === "popular" ? "likes DESC, b.views DESC, b.created_at DESC"
    : sort === "downloads" ? "b.downloads DESC, b.created_at DESC"
      : "b.created_at DESC";
  const conditions = ["b.published = 1"];
  const values = [];
  if (search) {
    conditions.push("(b.title LIKE ? OR b.author LIKE ? OR b.description LIKE ?)");
    values.push(`%${search}%`, `%${search}%`, `%${search}%`);
  }
  if (category) {
    conditions.push("c.slug = ?");
    values.push(category);
  }
  if (featured) {
    conditions.push("b.featured = 1");
  }
  const result = await env.DB.prepare(
    `SELECT b.*, c.name AS category_name,
      (SELECT COUNT(*) FROM likes l WHERE l.book_id = b.id) AS likes
     FROM books b LEFT JOIN categories c ON c.id = b.category_id
     WHERE ${conditions.join(" AND ")} ORDER BY ${order} LIMIT 100`,
  ).bind(...values).all();
  return json(result.results.map(publicBook));
}

async function startOAuth(request, env) {
  if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET || !env.ADMIN_GITHUB_ID
    || !env.SESSION_SECRET || env.SESSION_SECRET.length < 32) {
    fail(503, "GitHub OAuth is not configured. Follow the deployment setup to add the required secrets.");
  }
  const state = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const url = new URL("https://github.com/login/oauth/authorize");
  url.searchParams.set("client_id", env.GITHUB_CLIENT_ID);
  url.searchParams.set("redirect_uri", `${new URL(request.url).origin}/api/auth/callback`);
  url.searchParams.set("scope", "read:user user:email");
  url.searchParams.set("state", state);
  const headers = new Headers({ location: url.toString() });
  headers.append("Set-Cookie", cookie("oauth_state", state, request, 600));
  return new Response(null, { status: 302, headers });
}

async function finishOAuth(request, env) {
  const url = new URL(request.url);
  const state = url.searchParams.get("state");
  const savedState = cookieValue(request, "oauth_state");
  if (!state || !savedState || state !== savedState || !url.searchParams.get("code")) {
    fail(403, "GitHub sign-in could not be verified. Please try again.");
  }
  const tokenResponse = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({
      client_id: env.GITHUB_CLIENT_ID,
      client_secret: env.GITHUB_CLIENT_SECRET,
      code: url.searchParams.get("code"),
      redirect_uri: `${url.origin}/api/auth/callback`,
    }),
  });
  if (!tokenResponse.ok) fail(502, "GitHub could not complete sign-in.");
  const tokenData = await tokenResponse.json();
  if (!tokenData.access_token) fail(401, "GitHub sign-in was denied.");
  const githubHeaders = { Authorization: `Bearer ${tokenData.access_token}`, Accept: "application/vnd.github+json" };
  const [userResponse, emailsResponse] = await Promise.all([
    fetch("https://api.github.com/user", { headers: githubHeaders }),
    fetch("https://api.github.com/user/emails", { headers: githubHeaders }),
  ]);
  if (!userResponse.ok || !emailsResponse.ok) fail(502, "Could not verify the GitHub account.");
  const user = await userResponse.json();
  const emails = await emailsResponse.json();
  if (String(user.id) !== String(env.ADMIN_GITHUB_ID)) fail(403, "This GitHub account is not authorized.");
  const authorizedEmail = (env.ADMIN_GITHUB_EMAIL || "hari2841@gmail.com").toLowerCase();
  if (!emails.some((item) => item.verified && item.email.toLowerCase() === authorizedEmail)) {
    fail(403, "The authorized verified GitHub email is not linked to this account.");
  }
  const token = await issueSession(user.id, env);
  const headers = new Headers({ location: `${url.origin}/admin/dashboard` });
  headers.append("Set-Cookie", cookie(sessionCookieName(request), token, request, SESSION_SECONDS));
  headers.append("Set-Cookie", cookie("oauth_state", "", request, 0));
  return new Response(null, { status: 303, headers });
}

async function generateDescription(request, env) {
  if (!env.AI) fail(503, "AI descriptions are not configured for this deployment.");
  const body = await bodyJson(request);
  const title = text(body.title, "title", 300);
  const author = text(body.author || "Dr. Harikrishna", "author", 200);
  const excerpt = text(body.excerpt, "PDF text", 12000);
  if (!excerpt) fail(400, "Extract some readable text from the PDF before generating a description.");
  const result = await env.AI.run("@cf/meta/llama-3.1-8b-instruct", {
    messages: [
      { role: "system", content: "Write a factual, inviting 2-3 sentence library description using only the supplied book details and excerpt. Do not invent claims or metadata." },
      { role: "user", content: `Title: ${title}\nAuthor: ${author}\nPDF excerpt:\n${excerpt.slice(0, 10000)}` },
    ],
    max_tokens: 180,
  });
  const description = result.response?.trim();
  if (!description) fail(502, "AI did not return a book description.");
  return json({ description });
}

async function uploadBook(request, env) {
  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File) || file.size > MAX_PDF_BYTES) {
    fail(400, "Choose a PDF file smaller than 40 MB.");
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-") fail(400, "The uploaded file is not a valid PDF.");
  const title = text(form.get("title"), "title", 300);
  const author = text(form.get("author") || "Dr. Harikrishna", "author", 200);
  const description = text(form.get("description") || "", "description", 3000);
  const categoryId = text(form.get("category_id") || "", "category", 100);
  const pageCount = Math.max(0, Math.min(100000, Number(form.get("page_count")) || 0));
  if (!title) fail(400, "Book title cannot be empty.");
  if (categoryId && !(await env.DB.prepare("SELECT id FROM categories WHERE id = ?").bind(categoryId).first())) {
    fail(400, "Selected category does not exist.");
  }
  const id = uid();
  const slug = `${slugify(title)}-${id.slice(0, 8)}`;
  const pdfKey = `books/${id}.pdf`;
  const coverData = String(form.get("cover") || "");
  let coverKey = null;
  if (coverData) {
    const match = coverData.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/);
    if (!match) fail(400, "The generated cover image is invalid.");
    const coverBytes = Uint8Array.from(atob(match[2]), (character) => character.charCodeAt(0));
    if (coverBytes.byteLength > MAX_COVER_BYTES) fail(400, "The cover image is too large.");
    coverKey = `covers/${id}.${match[1] === "jpeg" ? "jpg" : match[1]}`;
    await env.PDFS.put(coverKey, coverBytes, { httpMetadata: { contentType: `image/${match[1]}` } });
  }
  try {
    await env.PDFS.put(pdfKey, bytes, { httpMetadata: { contentType: "application/pdf" } });
    await env.DB.prepare(
      `INSERT INTO books (id, slug, title, author, description, category_id, pdf_key, cover_key, page_count)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(id, slug, title, author, description, categoryId || null, pdfKey, coverKey, pageCount).run();
  } catch (error) {
    await env.PDFS.delete(pdfKey);
    if (coverKey) await env.PDFS.delete(coverKey);
    throw error;
  }
  return json({ id, slug, title }, 201);
}

async function updateBook(request, env, id) {
  const body = await bodyJson(request);
  const current = await env.DB.prepare("SELECT id FROM books WHERE id = ?").bind(id).first();
  if (!current) fail(404, "Book not found.");
  const fields = [];
  const values = [];
  const allowedText = { title: 300, author: 200, description: 3000 };
  for (const [field, max] of Object.entries(allowedText)) {
    if (body[field] !== undefined) {
      const value = text(body[field], field, max);
      if (field === "title" && !value) fail(400, "Book title cannot be empty.");
      fields.push(`${field} = ?`);
      values.push(value);
    }
  }
  if (body.category_id !== undefined) {
    const categoryId = text(body.category_id, "category", 100);
    if (categoryId && !(await env.DB.prepare("SELECT id FROM categories WHERE id = ?").bind(categoryId).first())) {
      fail(400, "Selected category does not exist.");
    }
    fields.push("category_id = ?");
    values.push(categoryId || null);
  }
  let featuredValue;
  for (const field of ["published", "featured"]) {
    if (body[field] !== undefined) {
      fields.push(`${field} = ?`);
      const value = bool(body[field], field);
      values.push(value);
      if (field === "featured") featuredValue = value;
    }
  }
  if (!fields.length) fail(400, "No book details were supplied.");
  fields.push("updated_at = CURRENT_TIMESTAMP");
  await env.DB.prepare(`UPDATE books SET ${fields.join(", ")} WHERE id = ?`).bind(...values, id).run();
  if (featuredValue !== undefined) {
    const current = await setting(env, "featured_books", "[]");
    let featuredIds;
    try {
      featuredIds = JSON.parse(current);
    } catch {
      featuredIds = [];
    }
    const next = featuredValue
      ? [...new Set([...featuredIds, id])]
      : featuredIds.filter((bookId) => bookId !== id);
    await env.DB.prepare("UPDATE settings SET value = ? WHERE key = 'featured_books'").bind(JSON.stringify(next)).run();
  }
  return json({ ok: true });
}

async function deleteBook(env, id) {
  const book = await env.DB.prepare("SELECT pdf_key, cover_key FROM books WHERE id = ?").bind(id).first();
  if (!book) fail(404, "Book not found.");
  await env.DB.prepare("DELETE FROM books WHERE id = ?").bind(id).run();
  await env.PDFS.delete(book.pdf_key);
  if (book.cover_key) await env.PDFS.delete(book.cover_key);
  return json({ ok: true });
}

async function listAdminBooks(env) {
  const rows = await env.DB.prepare(
    `SELECT b.*, c.name AS category_name,
      (SELECT COUNT(*) FROM likes l WHERE l.book_id = b.id) AS likes
     FROM books b LEFT JOIN categories c ON c.id = b.category_id
     ORDER BY b.created_at DESC`,
  ).all();
  return json(rows.results.map(publicBook));
}

async function categoryRoute(request, env, id) {
  if (request.method === "GET" && !id) {
    const rows = await env.DB.prepare("SELECT id, name, slug FROM categories ORDER BY name").all();
    return json(rows.results);
  }
  if (request.method === "POST" && !id) {
    const body = await bodyJson(request);
    const name = text(body.name, "name", 100);
    if (!name) fail(400, "Category name cannot be empty.");
    const categoryId = uid();
    const slug = slugify(name);
    if (await env.DB.prepare("SELECT id FROM categories WHERE name = ? COLLATE NOCASE OR slug = ?").bind(name, slug).first()) {
      fail(409, "A category with that name already exists.");
    }
    await env.DB.prepare("INSERT INTO categories (id, name, slug) VALUES (?, ?, ?)")
      .bind(categoryId, name, slug).run();
    return json({ id: categoryId, name, slug }, 201);
  }
  if (request.method === "PATCH" && id) {
    const body = await bodyJson(request);
    const name = text(body.name, "name", 100);
    if (!name) fail(400, "Category name cannot be empty.");
    if (!(await env.DB.prepare("SELECT id FROM categories WHERE id = ?").bind(id).first())) fail(404, "Category not found.");
    const slug = slugify(name);
    if (await env.DB.prepare("SELECT id FROM categories WHERE id != ? AND (name = ? COLLATE NOCASE OR slug = ?)")
      .bind(id, name, slug).first()) fail(409, "A category with that name already exists.");
    await env.DB.prepare("UPDATE categories SET name = ?, slug = ? WHERE id = ?")
      .bind(name, slug, id).run();
    return json({ ok: true });
  }
  if (request.method === "DELETE" && id) {
    if (!(await env.DB.prepare("SELECT id FROM categories WHERE id = ?").bind(id).first())) fail(404, "Category not found.");
    await env.DB.prepare("DELETE FROM categories WHERE id = ?").bind(id).run();
    return json({ ok: true });
  }
  fail(405, "Method not allowed.");
}

async function adminLinks(request, env, id) {
  if (request.method === "GET" && !id) {
    const rows = await env.DB.prepare("SELECT * FROM links ORDER BY created_at DESC").all();
    return json(rows.results.map((link) => ({ ...link, published: Boolean(link.published) })));
  }
  if (request.method === "POST" || (request.method === "PATCH" && id)) {
    const body = await bodyJson(request);
    const title = text(body.title, "title", 200);
    if (!title) fail(400, "Link title cannot be empty.");
    const url = text(body.url, "url", 2048);
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      fail(400, "Link must be a valid URL.");
    }
    if (parsed.protocol !== "https:") fail(400, "Links must use HTTPS.");
    const type = text(body.type, "type", 30);
    if (!["website", "youtube_video", "youtube_channel"].includes(type)) fail(400, "Link type is invalid.");
    const description = text(body.description || "", "description", 1000);
    const published = bool(body.published, "published");
    if (id) {
      if (!(await env.DB.prepare("SELECT id FROM links WHERE id = ?").bind(id).first())) fail(404, "Link not found.");
      await env.DB.prepare(
        "UPDATE links SET title = ?, url = ?, type = ?, description = ?, published = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      ).bind(title, url, type, description, published, id).run();
      return json({ ok: true });
    }
    const linkId = uid();
    await env.DB.prepare("INSERT INTO links (id, title, url, type, description, published) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(linkId, title, url, type, description, published).run();
    return json({ id: linkId }, 201);
  }
  if (request.method === "DELETE" && id) {
    if (!(await env.DB.prepare("SELECT id FROM links WHERE id = ?").bind(id).first())) fail(404, "Link not found.");
    await env.DB.prepare("DELETE FROM links WHERE id = ?").bind(id).run();
    return json({ ok: true });
  }
  fail(405, "Method not allowed.");
}

async function adminSettings(request, env) {
  if (request.method === "GET") return json(await settingsObject(env));
  if (request.method !== "PATCH") fail(405, "Method not allowed.");
  const body = await bodyJson(request);
  const allowed = ["title", "description", "about", "featured_books"];
  if (body.title !== undefined && !text(body.title, "title", 200)) fail(400, "Website title cannot be empty.");
  for (const key of Object.keys(body)) {
    if (!allowed.includes(key)) fail(400, `Setting '${key}' cannot be changed.`);
  }
  for (const [key, value] of Object.entries(body)) {
    const serialized = key === "featured_books" ? JSON.stringify(value) : text(value, key, 5000);
    if (key === "featured_books" && (!Array.isArray(value) || value.some((item) => typeof item !== "string"))) {
      fail(400, "Featured books must be a list of book IDs.");
    }
    if (key === "featured_books") {
      const uniqueIds = [...new Set(value)];
      if (uniqueIds.length !== value.length) fail(400, "Featured book selections must be unique.");
      for (const bookId of value) {
        if (!(await env.DB.prepare("SELECT id FROM books WHERE id = ?").bind(bookId).first())) {
          fail(400, "A selected featured book no longer exists.");
        }
      }
      await env.DB.prepare("UPDATE books SET featured = 0").run();
      for (const bookId of value) {
        await env.DB.prepare("UPDATE books SET featured = 1 WHERE id = ?").bind(bookId).run();
      }
    }
    await env.DB.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
      .bind(key, serialized).run();
  }
  return json({ ok: true });
}

async function api(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  if (path === "/api/auth/github" && request.method === "GET") return startOAuth(request, env);
  if (path === "/api/auth/callback" && request.method === "GET") return finishOAuth(request, env);
  if (path === "/api/auth/logout" && request.method === "POST") {
    requireSameOrigin(request);
    return json({ ok: true }, 200, { "Set-Cookie": cookie(sessionCookieName(request), "", request, 0) });
  }
  if (path === "/api/admin/session" && request.method === "GET") {
    await requireAdmin(request, env);
    return json({ authenticated: true });
  }

  const publicPath = path.match(/^\/api\/public\/books\/([^/]+)$/);
  if (path === "/api/public/books" && request.method === "GET") return publicBooks(request, env);
  if (path === "/api/public/categories" && request.method === "GET") {
    const rows = await env.DB.prepare(
      `SELECT c.id, c.name, c.slug, COUNT(b.id) AS book_count
       FROM categories c LEFT JOIN books b ON b.category_id = c.id AND b.published = 1
       GROUP BY c.id ORDER BY c.name`,
    ).all();
    return json(rows.results);
  }
  if (path === "/api/public/links" && request.method === "GET") {
    const rows = await env.DB.prepare("SELECT id, title, url, type, description FROM links WHERE published = 1 ORDER BY created_at DESC").all();
    return json(rows.results);
  }
  if (path === "/api/public/settings" && request.method === "GET") return json(await settingsObject(env));
  if (publicPath && request.method === "GET") {
    const book = await bookBySlug(env, decodeURIComponent(publicPath[1]));
    if (!book) fail(404, "Book not found.");
    const comments = await env.DB.prepare(
      "SELECT id, name, body, created_at FROM comments WHERE book_id = ? AND status = 'approved' ORDER BY created_at DESC LIMIT 100",
    ).bind(book.id).all();
    return json({ ...publicBook(book), comments: comments.results });
  }

  const filePath = path.match(/^\/api\/books\/([^/]+)\/pdf$/);
  if (filePath && request.method === "GET") {
    const book = await bookBySlug(env, decodeURIComponent(filePath[1]));
    if (!book) fail(404, "Book not found.");
    const download = url.searchParams.get("download") === "1";
    const rangeHeader = request.headers.get("Range");
    let range;
    if (rangeHeader) {
      const match = rangeHeader.match(/^bytes=(\d*)-(\d*)$/);
      if (!match || (!match[1] && !match[2])) {
        return new Response(null, { status: 416, headers: { "content-range": "bytes */*" } });
      }
      const metadata = await env.PDFS.head(book.pdf_key);
      if (!metadata) fail(404, "PDF file is unavailable.");
      const start = match[1] ? Number(match[1]) : Math.max(0, metadata.size - Number(match[2]));
      const end = match[2] && match[1] ? Number(match[2]) : metadata.size - 1;
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= metadata.size) {
        return new Response(null, { status: 416, headers: { "content-range": `bytes */${metadata.size}` } });
      }
      range = { offset: start, length: Math.min(end, metadata.size - 1) - start + 1 };
    }
    const object = await env.PDFS.get(book.pdf_key, range ? { range } : undefined);
    if (!object) fail(404, "PDF file is unavailable.");
    if (download) await env.DB.prepare("UPDATE books SET downloads = downloads + 1 WHERE id = ?").bind(book.id).run();
    const filename = `${book.title.replace(/[^a-z0-9 _-]/gi, "").trim() || "book"}.pdf`;
    const headers = new Headers({
      "content-type": "application/pdf",
      "content-length": String(range?.length ?? object.size),
      "cache-control": download ? "no-store" : "public, max-age=3600",
      "content-disposition": `${download ? "attachment" : "inline"}; filename="${filename}"`,
      "accept-ranges": "bytes",
    });
    if (range) headers.set("content-range", `bytes ${range.offset}-${range.offset + range.length - 1}/${object.size}`);
    return new Response(object.body, { status: range ? 206 : 200, headers });
  }
  const coverPath = path.match(/^\/api\/covers\/([^/]+)$/);
  if (coverPath && request.method === "GET") {
    const book = await env.DB.prepare("SELECT cover_key, published FROM books WHERE id = ?").bind(coverPath[1]).first();
    if (!book?.cover_key || !book.published) fail(404, "Cover not found.");
    const object = await env.PDFS.get(book.cover_key);
    if (!object) fail(404, "Cover image is unavailable.");
    return new Response(object.body, { headers: { "content-type": object.httpMetadata?.contentType || "image/webp", "cache-control": "public, max-age=86400" } });
  }
  const viewPath = path.match(/^\/api\/public\/books\/([^/]+)\/view$/);
  if (viewPath && request.method === "POST") {
    requireSameOrigin(request);
    const book = await bookBySlug(env, decodeURIComponent(viewPath[1]));
    if (!book) fail(404, "Book not found.");
    await env.DB.prepare("UPDATE books SET views = views + 1 WHERE id = ?").bind(book.id).run();
    return json({ ok: true });
  }
  const likePath = path.match(/^\/api\/public\/books\/([^/]+)\/like$/);
  if (likePath && request.method === "POST") {
    requireSameOrigin(request);
    const book = await bookBySlug(env, decodeURIComponent(likePath[1]));
    if (!book) fail(404, "Book not found.");
    const token = cookieValue(request, "visitor_id") || b64url(crypto.getRandomValues(new Uint8Array(32)));
    const visitorHash = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)));
    const existing = await env.DB.prepare("SELECT 1 FROM likes WHERE book_id = ? AND visitor_hash = ?").bind(book.id, visitorHash).first();
    if (existing) await env.DB.prepare("DELETE FROM likes WHERE book_id = ? AND visitor_hash = ?").bind(book.id, visitorHash).run();
    else await env.DB.prepare("INSERT INTO likes (book_id, visitor_hash) VALUES (?, ?)").bind(book.id, visitorHash).run();
    const count = await env.DB.prepare("SELECT COUNT(*) AS count FROM likes WHERE book_id = ?").bind(book.id).first();
    const headers = cookieValue(request, "visitor_id") ? {} : { "Set-Cookie": cookie("visitor_id", token, request, 31536000) };
    return json({ liked: !existing, likes: count.count }, 200, headers);
  }
  const commentPath = path.match(/^\/api\/public\/books\/([^/]+)\/comments$/);
  if (commentPath && request.method === "POST") {
    requireSameOrigin(request);
    const book = await bookBySlug(env, decodeURIComponent(commentPath[1]));
    if (!book) fail(404, "Book not found.");
    const body = await bodyJson(request);
    const name = text(body.name, "name", 80);
    const comment = text(body.body, "comment", 2000);
    if (name.length < 2 || comment.length < 3) fail(400, "Please enter your name and a comment.");
    const id = uid();
    await env.DB.prepare("INSERT INTO comments (id, book_id, name, body) VALUES (?, ?, ?, ?)")
      .bind(id, book.id, name, comment).run();
    return json({ id, message: "Thanks. Your comment will appear after moderation." }, 201);
  }

  if (path.startsWith("/api/admin/")) await requireAdmin(request, env);
  if (path === "/api/admin/overview" && request.method === "GET") {
    const [books, downloads, views, likes, comments] = await Promise.all([
      env.DB.prepare("SELECT COUNT(*) AS count FROM books").first(),
      env.DB.prepare("SELECT COALESCE(SUM(downloads), 0) AS count FROM books").first(),
      env.DB.prepare("SELECT COALESCE(SUM(views), 0) AS count FROM books").first(),
      env.DB.prepare("SELECT COUNT(*) AS count FROM likes").first(),
      env.DB.prepare("SELECT COUNT(*) AS count FROM comments").first(),
    ]);
    return json({ books: books.count, downloads: downloads.count, views: views.count, likes: likes.count, comments: comments.count });
  }
  if (path === "/api/admin/ai-description" && request.method === "POST") {
    requireSameOrigin(request);
    return generateDescription(request, env);
  }
  if (path === "/api/admin/books" && request.method === "GET") return listAdminBooks(env);
  if (path === "/api/admin/books" && request.method === "POST") {
    requireSameOrigin(request);
    return uploadBook(request, env);
  }
  const adminBook = path.match(/^\/api\/admin\/books\/([^/]+)$/);
  if (adminBook && request.method === "PATCH") {
    requireSameOrigin(request);
    return updateBook(request, env, adminBook[1]);
  }
  if (adminBook && request.method === "DELETE") {
    requireSameOrigin(request);
    return deleteBook(env, adminBook[1]);
  }
  const categoriesPath = path.match(/^\/api\/admin\/categories(?:\/([^/]+))?$/);
  if (categoriesPath) {
    if (request.method !== "GET") requireSameOrigin(request);
    return categoryRoute(request, env, categoriesPath[1]);
  }
  const linksPath = path.match(/^\/api\/admin\/links(?:\/([^/]+))?$/);
  if (linksPath) {
    if (request.method !== "GET") requireSameOrigin(request);
    return adminLinks(request, env, linksPath[1]);
  }
  if (path === "/api/admin/settings") {
    if (request.method !== "GET") requireSameOrigin(request);
    return adminSettings(request, env);
  }
  const moderationPath = path.match(/^\/api\/admin\/comments(?:\/([^/]+))?$/);
  if (moderationPath && request.method === "GET" && !moderationPath[1]) {
    const rows = await env.DB.prepare(
      `SELECT c.id, c.name, c.body, c.status, c.created_at, b.title AS book_title
       FROM comments c JOIN books b ON b.id = c.book_id ORDER BY c.created_at DESC`,
    ).all();
    return json(rows.results);
  }
  if (moderationPath && request.method === "PATCH" && moderationPath[1]) {
    requireSameOrigin(request);
    const body = await bodyJson(request);
    const status = text(body.status, "status", 20);
    if (!["pending", "approved", "spam"].includes(status)) fail(400, "Comment status is invalid.");
    if (!(await env.DB.prepare("SELECT id FROM comments WHERE id = ?").bind(moderationPath[1]).first())) fail(404, "Comment not found.");
    await env.DB.prepare("UPDATE comments SET status = ? WHERE id = ?").bind(status, moderationPath[1]).run();
    return json({ ok: true });
  }
  if (moderationPath && request.method === "DELETE" && moderationPath[1]) {
    requireSameOrigin(request);
    if (!(await env.DB.prepare("SELECT id FROM comments WHERE id = ?").bind(moderationPath[1]).first())) fail(404, "Comment not found.");
    await env.DB.prepare("DELETE FROM comments WHERE id = ?").bind(moderationPath[1]).run();
    return json({ ok: true });
  }
  if (path.startsWith("/api/")) fail(404, "API endpoint not found.");
  if ((path === "/admin" || path.startsWith("/admin/")) && path !== "/admin/login") {
    try {
      await requireAdmin(request, env);
    } catch (error) {
      if (error instanceof HttpError && error.status === 401) {
        return Response.redirect(new URL("/admin/login", request.url), 302);
      }
      throw error;
    }
  }
  return env.ASSETS.fetch(request);
}

export default {
  async fetch(request, env) {
    try {
      const response = await api(request, env);
      const headers = new Headers(response.headers);
      headers.set("X-Content-Type-Options", "nosniff");
      headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
      headers.set("X-Frame-Options", "SAMEORIGIN");
      headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
      headers.set("Content-Security-Policy", "default-src 'self'; script-src 'self' https://cdnjs.cloudflare.com; worker-src 'self' blob: https://cdnjs.cloudflare.com; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self' https://cdnjs.cloudflare.com; frame-src 'self'; object-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'");
      return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
    } catch (error) {
      if (error instanceof HttpError) return json({ error: error.message }, error.status);
      console.error("Request failed", error);
      return json({ error: "The request could not be completed. Please try again." }, 500);
    }
  },
};
