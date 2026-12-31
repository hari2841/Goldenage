const app = document.querySelector("#app");
const toast = document.querySelector("#toast");
const icon = (name, size = 20) => {
  const paths = {
    arrow: '<path d="M5 12h14M12 5l7 7-7 7"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
    book: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v17H6.5A2.5 2.5 0 0 1 4 17.5z"/><path d="M4 5v13m4-11h8m-8 4h8"/>',
    heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.5 1.1-1.1a5.5 5.5 0 0 0-.1-7.8z"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4m4-5 5 5 5-5m-5 5V3"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    close: '<path d="m18 6-12 12M6 6l12 12"/>',
    globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15 15 0 0 1 0 20 15 15 0 0 1 0-20z"/>',
    play: '<path d="m8 5 12 7-12 7z"/>',
    spark: '<path d="m12 3 1.9 5.8L20 11l-6.1 2.2L12 19l-2-5.8L4 11l6-2.2L12 3zM19 14l1.1 2.9L23 18l-2.9 1.1L19 22l-1.1-2.9L15 18l2.9-1.1L19 14z"/>',
  };
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || ""}</svg>`;
};

const esc = (value = "") => String(value).replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[char]));
const appState = { settings: {}, categories: [], links: [], currentBook: null, liked: false };
let toastTimer;
let activePdfDocument;
let activePdfRenderTask;
let pdfRenderGeneration = 0;
let readerPageNumber = 1;
let readerZoom = 1;

function notify(message, error = false) {
  toast.textContent = message;
  toast.classList.toggle("toast-error", error);
  toast.classList.add("toast-visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("toast-visible"), 3400);
}

async function api(path, options = {}) {
  const response = await fetch(`/api${path}`, { credentials: "same-origin", ...options });
  const type = response.headers.get("content-type") || "";
  const result = type.includes("application/json") ? await response.json() : null;
  if (!response.ok) {
    throw new Error(result?.error || `Request failed (${response.status}).`);
  }
  return result;
}

const go = (path) => {
  history.pushState({}, "", path);
  window.scrollTo({ top: 0, behavior: "smooth" });
  render();
};

function publicHeader() {
  const links = [
    ["/", "Home"],
    ["/books", "All books"],
    ["/categories", "Categories"],
    ["/books?sort=latest", "Latest books"],
    ["/books?sort=popular", "Popular books"],
    ["/links", "Websites & YouTube"],
    ["/about", "About"],
  ];
  const path = location.pathname;
  const brand = appState.settings.title || "Golden Age Books by Dr. Harikrishna";
  return `<header class="site-header">
    <a class="brand" href="/" data-link><span class="brand-mark">${icon("book", 23)}</span><span><strong>${esc(brand)}</strong><small>BOOKS BY DR. HARIKRISHNA</small></span></a>
    <button class="icon-button mobile-menu" data-menu aria-label="Open navigation">${icon("menu")}</button>
    <nav class="public-nav" aria-label="Main navigation">${links.map(([href, label]) => `<a href="${href}" data-link class="${path === href.split("?")[0] && !(href.includes("sort") && path === "/books") ? "active" : ""}">${label}</a>`).join("")}</nav>
    <a href="/books" data-link class="header-search" aria-label="Browse books">${icon("search", 19)}</a>
  </header>`;
}

function footer() {
  const brand = appState.settings.title || "Golden Age Books by Dr. Harikrishna";
  return `<footer class="site-footer"><div class="footer-inner"><a class="brand footer-brand" href="/" data-link><span class="brand-mark">${icon("book", 22)}</span><span><strong>${esc(brand)}</strong><small>BOOKS BY DR. HARIKRISHNA</small></span></a><p>A quiet place for ideas that stay with you.</p><div class="footer-links"><a href="/about" data-link>About</a><a href="/links" data-link>Websites & YouTube</a></div></div><div class="footer-bottom">© ${new Date().getFullYear()} Golden Age Books. A library for curious minds.</div></footer>`;
}

function bookCover(book, large = false) {
  return `<div class="book-cover ${large ? "book-cover-large" : ""}">${book.cover_url
    ? `<img src="${esc(book.cover_url)}" alt="Cover of ${esc(book.title)}" loading="lazy">`
    : `<div class="cover-fallback"><span class="cover-stamp">${icon("book", 28)}</span><span>${esc(book.category_name || "GOLDEN AGE BOOKS")}</span><strong>${esc(book.title)}</strong><small>${esc(book.author || "Dr. Harikrishna")}</small></div>`}</div>`;
}

function bookCard(book) {
  return `<article class="book-card">${bookCover(book)}<div class="book-card-body">
    <div class="book-meta"><span>${esc(book.category_name || "Featured")}</span><span>${book.page_count ? `${book.page_count} pages` : "PDF book"}</span></div>
    <h3><a href="/books/${encodeURIComponent(book.slug)}" data-link>${esc(book.title)}</a></h3>
    <p class="book-author">by ${esc(book.author)}</p>
    <p class="book-description">${esc(book.description || "Discover this title from the Golden Age Books collection.")}</p>
    <div class="book-quick-actions"><a href="/read/${encodeURIComponent(book.slug)}" data-link>${icon("book", 15)} Read online</a><a href="/api/books/${encodeURIComponent(book.slug)}/pdf?download=1">${icon("download", 14)} Download PDF</a></div>
    <div class="book-card-actions"><a class="text-link" href="/books/${encodeURIComponent(book.slug)}" data-link>Book details ${icon("arrow", 16)}</a><button class="like-button" data-like="${esc(book.slug)}" aria-label="Like ${esc(book.title)}">${icon("heart", 17)} <span>${book.likes || 0}</span></button></div>
  </div></article>`;
}

function sectionHeading(eyebrow, title, href, label = "View all books") {
  return `<div class="section-heading"><div><span class="eyebrow">${eyebrow}</span><h2>${title}</h2></div>${href ? `<a class="text-link" href="${href}" data-link>${label} ${icon("arrow", 16)}</a>` : ""}</div>`;
}

function searchBox(value = "") {
  return `<form class="search-form" data-search><label class="sr-only" for="book-search">Search books</label>${icon("search", 21)}<input id="book-search" name="q" value="${esc(value)}" placeholder="Search books, topics, and ideas…" autocomplete="off"><button type="submit">Search ${icon("arrow", 16)}</button></form>`;
}

async function homePage() {
  const [featured, recent, popular, categories, links] = await Promise.all([
    api("/public/books?featured=true"),
    api("/public/books?sort=latest"),
    api("/public/books?sort=popular"),
    api("/public/categories"),
    api("/public/links"),
  ]);
  appState.categories = categories;
  appState.links = links;
  const settings = appState.settings;
  const featureBooks = featured.length ? featured : recent.slice(0, 3);
  return `${publicHeader()}<main>
    <section class="hero"><div class="hero-text"><span class="eyebrow hero-eyebrow">${icon("spark", 16)} A LIBRARY FOR CURIOUS MINDS</span><h1>Ideas that make<br><em>life a little richer.</em></h1><p>${esc(settings.description)}</p>${searchBox()}<div class="hero-note"><span class="note-icon">${icon("book", 17)}</span>Thoughtfully collected. Always open to everyone.</div></div><div class="hero-art" aria-hidden="true"><div class="sun-disc"></div><div class="hero-shelf"><div class="hero-book hero-book-one"></div><div class="hero-book hero-book-two"></div><div class="hero-book hero-book-three"></div><div class="hero-vase"></div></div><span class="art-note art-note-one">A little wisdom<br>for every day</span><span class="art-note art-note-two">Read at your own pace</span><span class="hero-sparkle">✳</span></div></section>
    <section class="library-stats"><div><strong>${recent.length}${recent.length === 100 ? "+" : ""}</strong><span>books to discover</span></div><i></i><div><strong>${categories.length}</strong><span>thoughtful collections</span></div><i></i><div><strong>Always</strong><span>free to read</span></div></section>
    <section class="content-section">${sectionHeading("A GOOD PLACE TO BEGIN", "Featured reads", "/books")}<div class="book-grid">${featureBooks.length ? featureBooks.slice(0, 3).map(bookCard).join("") : emptyState("Books are on their way", "Check back soon for new additions to the library.")}</div></section>
    <section class="category-band"><div class="category-band-head"><span class="eyebrow">FOLLOW YOUR CURIOSITY</span><h2>Browse by category</h2><p>Start with what speaks to you today.</p></div><div class="category-grid">${categories.length ? categories.slice(0, 4).map((item, i) => `<a class="category-tile category-tone-${i + 1}" href="/books?category=${encodeURIComponent(item.slug)}" data-link><span class="category-number">0${i + 1}</span><strong>${esc(item.name)}</strong><small>${item.book_count} ${item.book_count === 1 ? "book" : "books"} <span>↗</span></small></a>`).join("") : emptyState("Categories coming soon")}</div></section>
    <section class="content-section recent-section">${sectionHeading("FRESH FROM THE SHELF", "Recently added", "/books?sort=latest")}<div class="book-grid">${recent.length ? recent.slice(0, 3).map(bookCard).join("") : emptyState("No books published yet", "New books will appear here as they are added.")}</div></section>
    <section class="popular-band"><div>${sectionHeading("LOVED BY READERS", "Popular books", "/books?sort=popular")}</div><div class="popular-row">${popular.length ? popular.slice(0, 2).map((book, i) => `<a class="popular-item" href="/books/${encodeURIComponent(book.slug)}" data-link><span class="popular-rank">0${i + 1}</span>${bookCover(book)}<span class="popular-info"><strong>${esc(book.title)}</strong><small>${esc(book.author)}</small><span>${icon("heart", 15)} ${book.likes || 0} likes</span></span>${icon("arrow", 18)}</a>`).join("") : emptyState("Popular reads will appear here")}</div></section>
    ${links.length ? `<section class="content-section link-teaser">${sectionHeading("MORE TO EXPLORE", "Beyond the bookshelf", "/links", "Explore all links")}<div class="link-grid">${links.slice(0, 3).map(linkCard).join("")}</div></section>` : ""}
    <section class="about-callout"><div class="callout-mark">${icon("spark", 29)}</div><div><span class="eyebrow">A NOTE FROM THE LIBRARY</span><h2>Good ideas are better when shared.</h2><p>Learn more about the purpose behind this collection.</p></div><a href="/about" data-link class="button button-dark">About the library ${icon("arrow", 17)}</a></section>
  </main>${footer()}`;
}

function emptyState(title, description = "") {
  return `<div class="empty-state"><span>${icon("book", 25)}</span><strong>${esc(title)}</strong>${description ? `<p>${esc(description)}</p>` : ""}</div>`;
}

function linkCard(link) {
  const mark = link.type === "youtube_video" ? icon("play", 19) : icon("globe", 19);
  const label = link.type === "website" ? "WEBSITE" : link.type === "youtube_channel" ? "YOUTUBE CHANNEL" : "YOUTUBE VIDEO";
  return `<a class="link-card" href="${esc(link.url)}" target="_blank" rel="noopener noreferrer"><span class="link-card-icon">${mark}</span><span class="eyebrow">${label}</span><strong>${esc(link.title)}</strong><p>${esc(link.description || "Open this resource in a new tab.")}</p><span class="link-out">Visit link ${icon("arrow", 15)}</span></a>`;
}

async function booksPage() {
  const params = new URLSearchParams(location.search);
  const q = params.get("q") || "";
  const category = params.get("category") || "";
  const sort = params.get("sort") || "latest";
  const [books, categories] = await Promise.all([
    api(`/public/books?${new URLSearchParams({ q, category, sort })}`),
    api("/public/categories"),
  ]);
  appState.categories = categories;
  const title = sort === "popular" ? "Popular books" : sort === "latest" ? "Latest books" : "The book collection";
  return `${publicHeader()}<main class="page-main"><section class="page-intro"><span class="eyebrow">TAKE YOUR TIME</span><h1>${title}</h1><p>Thoughtful reads by Dr. Harikrishna, free for everyone to explore.</p>${searchBox(q)}</section><div class="filter-row"><div class="filter-chips"><a href="/books" data-link class="filter-chip ${!category ? "selected" : ""}">All books</a>${categories.map((item) => `<a href="/books?category=${encodeURIComponent(item.slug)}" data-link class="filter-chip ${category === item.slug ? "selected" : ""}">${esc(item.name)}</a>`).join("")}</div><label class="sort-select">Sort by <select data-sort><option value="latest" ${sort === "latest" ? "selected" : ""}>Newest</option><option value="popular" ${sort === "popular" ? "selected" : ""}>Most liked</option><option value="downloads" ${sort === "downloads" ? "selected" : ""}>Most downloaded</option></select></label></div>${books.length ? `<div class="book-grid book-grid-wide">${books.map(bookCard).join("")}</div>` : emptyState("No books found", "Try a different search or category.")}</main>${footer()}`;
}

async function categoriesPage() {
  const categories = await api("/public/categories");
  appState.categories = categories;
  return `${publicHeader()}<main class="page-main"><section class="page-intro"><span class="eyebrow">A COLLECTION FOR EVERY CURIOSITY</span><h1>Explore the categories</h1><p>Find a place to begin, then follow the ideas wherever they lead.</p></section><div class="category-grid category-grid-page">${categories.length ? categories.map((item, i) => `<a class="category-tile category-tone-${i % 4 + 1}" href="/books?category=${encodeURIComponent(item.slug)}" data-link><span class="category-number">${String(i + 1).padStart(2, "0")}</span><strong>${esc(item.name)}</strong><small>${item.book_count} ${item.book_count === 1 ? "book" : "books"} <span>↗</span></small></a>`).join("") : emptyState("Categories coming soon")}</div></main>${footer()}`;
}

async function linksPage() {
  const links = await api("/public/links");
  appState.links = links;
  return `${publicHeader()}<main class="page-main"><section class="page-intro"><span class="eyebrow">AROUND THE WEB</span><h1>More ways to explore</h1><p>Websites, videos, and channels connected with the work of Dr. Harikrishna.</p></section>${links.length ? `<div class="link-grid link-grid-page">${links.map(linkCard).join("")}</div>` : emptyState("More resources coming soon", "Website and YouTube links will be shared here.")}</main>${footer()}`;
}

async function aboutPage() {
  const settings = appState.settings;
  return `${publicHeader()}<main class="page-main about-page"><section class="page-intro"><span class="eyebrow">THE STORY BEHIND THE SHELVES</span><h1>A library built<br><em>for everyone.</em></h1><p>${esc(settings.description)}</p></section><article class="about-story"><span class="story-mark">${icon("book", 27)}</span><div><span class="eyebrow">ABOUT THIS LIBRARY</span><h2>Reading should feel open and welcoming.</h2><p>${esc(settings.about)}</p><p>Browse the collection, read online, or download a book to enjoy at your own pace. Every published title is freely accessible, with no account required.</p><a class="button button-dark" href="/books" data-link>Explore all books ${icon("arrow", 17)}</a></div></article></main>${footer()}`;
}

async function bookDetailPage(slug) {
  const book = await api(`/public/books/${encodeURIComponent(slug)}`);
  appState.currentBook = book;
  appState.liked = false;
  return `${publicHeader()}<main class="page-main detail-page"><a class="back-link" href="/books" data-link>← Back to all books</a><section class="book-detail">${bookCover(book, true)}<div class="detail-copy"><span class="eyebrow">${esc(book.category_name || "GOLDEN AGE BOOKS")}</span><h1>${esc(book.title)}</h1><p class="detail-author">By ${esc(book.author)}</p><p class="detail-description">${esc(book.description || "Discover this title from the Golden Age Books collection.")}</p><div class="detail-facts"><span>${book.page_count ? `${book.page_count} pages` : "PDF edition"}</span><span>${book.downloads} downloads</span><span>${book.likes} likes</span></div><div class="detail-actions"><a class="button button-gold" href="/read/${encodeURIComponent(book.slug)}" data-link>${icon("book", 18)} Read online</a><a class="button button-outline" href="/api/books/${encodeURIComponent(book.slug)}/pdf?download=1">${icon("download", 18)} Download PDF</a><button class="button button-quiet" data-like="${esc(book.slug)}">${icon("heart", 18)} Like <span>${book.likes}</span></button></div></div></section><section class="comments-section"><div class="comments-heading"><div><span class="eyebrow">A SHARED READING ROOM</span><h2>Reader notes</h2></div><p>Comments appear after a quick review.</p></div><form class="comment-form" data-comment="${esc(book.slug)}"><label>Your name<input name="name" maxlength="80" required placeholder="How should we address you?"></label><label>Your comment<textarea name="body" maxlength="2000" required rows="4" placeholder="Share a thought about this book…"></textarea></label><button class="button button-dark" type="submit">Submit comment ${icon("arrow", 16)}</button><p class="form-message" data-form-message></p></form><div class="comment-list">${book.comments.length ? book.comments.map((comment) => `<article class="reader-note"><div class="reader-avatar">${esc(comment.name.charAt(0).toUpperCase())}</div><div><strong>${esc(comment.name)}</strong><small>${new Date(comment.created_at).toLocaleDateString()}</small><p>${esc(comment.body)}</p></div></article>`).join("") : `<p class="muted-copy">No reader notes yet. Be the first to share one.</p>`}</div></section></main>${footer()}`;
}

async function readerPage(slug) {
  const book = await api(`/public/books/${encodeURIComponent(slug)}`);
  api(`/public/books/${encodeURIComponent(slug)}/view`, { method: "POST" }).catch((error) => notify(error.message, true));
  readerPageNumber = 1;
  readerZoom = 1;
  const pdfUrl = `/api/books/${encodeURIComponent(slug)}/pdf`;
  return `${publicHeader()}<main class="reader-page"><div class="reader-toolbar"><div><a class="back-link" href="/books/${encodeURIComponent(slug)}" data-link>← Book details</a><h1>${esc(book.title)}</h1></div><a class="button button-gold" href="${pdfUrl}?download=1">${icon("download", 17)} Download PDF</a></div><section class="pdf-viewer" data-pdf-viewer data-src="${pdfUrl}"><div class="pdf-controls"><button class="icon-button" type="button" data-page-prev aria-label="Previous page" disabled>‹</button><label>Page <input type="number" min="1" value="1" data-page-input aria-label="Current page"> <span>of <b data-page-count>…</b></span></label><button class="icon-button" type="button" data-page-next aria-label="Next page" disabled>›</button><span class="pdf-control-spacer"></span><button class="icon-button" type="button" data-zoom-out aria-label="Zoom out">−</button><span class="zoom-label" data-zoom-label>Fit</span><button class="icon-button" type="button" data-zoom-in aria-label="Zoom in">＋</button></div><div class="pdf-canvas-shell"><canvas data-pdf-canvas aria-label="PDF book page"></canvas><p class="pdf-loading" data-pdf-loading>Preparing your book…</p></div></section><p class="reader-footer-note">Your place is easy to read on desktop, tablet, or phone. <a href="${pdfUrl}" target="_blank" rel="noopener noreferrer">Open the PDF in a new tab</a>.</p></main>${footer()}`;
}

function adminShell(active, content) {
  const nav = [
    ["/admin/dashboard", "Overview", "◫"],
    ["/admin/books", "Books", "▤"],
    ["/admin/books/upload", "Upload PDF", "＋"],
    ["/admin/categories", "Categories", "◈"],
    ["/admin/comments", "Comments", "☷"],
    ["/admin/links", "Websites & YouTube", "↗"],
    ["/admin/settings", "Settings", "⚙"],
  ];
  return `<div class="admin-shell"><aside class="admin-sidebar"><a class="admin-brand" href="/admin/dashboard" data-link><span class="brand-mark">${icon("book", 22)}</span><span><strong>Golden Age</strong><small>LIBRARY ADMIN</small></span></a><div class="sidebar-label">WORKSPACE</div><nav>${nav.map(([href, label, mark]) => `<a href="${href}" data-link class="${active === href ? "active" : ""}"><span class="admin-nav-icon">${mark}</span>${label}</a>`).join("")}</nav><div class="sidebar-bottom"><a href="/" data-link class="view-site-link">↗ <span>View public website</span></a><button class="logout-button" data-logout>⇥ <span>Sign out</span></button><div class="admin-profile"><span class="profile-avatar">H</span><span><strong>Administrator</strong><small>Authorized account</small></span></div></div></aside><main class="admin-main"><header class="admin-topbar"><div><span class="admin-mobile-brand">GOLDEN AGE <i>ADMINISTRATION</i></span><span class="admin-breadcrumb">Administration <b>/</b> ${esc(nav.find((item) => item[0] === active)?.[1] || "Manage books")}</span></div><a class="admin-view-site" href="/" data-link>View website ↗</a></header><div class="admin-content">${content}</div></main></div>`;
}

function adminTitle(eyebrow, title, copy, action = "") {
  return `<div class="admin-page-heading"><div><span class="eyebrow">${eyebrow}</span><h1>${title}</h1><p>${copy}</p></div>${action}</div>`;
}

async function adminDashboard() {
  const [stats, books] = await Promise.all([api("/admin/overview"), api("/admin/books")]);
  const metrics = [["Total books", stats.books, "▤"], ["Downloads", stats.downloads, "↓"], ["Book views", stats.views, "◉"], ["Reader likes", stats.likes, "♡"], ["Comments", stats.comments, "☷"]];
  const content = `${adminTitle("YOUR LIBRARY AT A GLANCE", "Dashboard", "A little overview of how your library is doing.")}<div class="metric-grid">${metrics.map(([label, count, symbol]) => `<article class="metric-card"><span class="metric-icon">${symbol}</span><span class="metric-label">${label}</span><strong>${Number(count).toLocaleString()}</strong></article>`).join("")}</div><section class="admin-panel"><div class="admin-panel-heading"><div><h2>Recently added books</h2><p>Your latest additions and publication status.</p></div><a class="admin-button admin-button-light" href="/admin/books" data-link>Manage books ${icon("arrow", 15)}</a></div>${adminBookTable(books.slice(0, 5))}</section><div class="admin-quick-actions"><a href="/admin/books/upload" data-link><span>＋</span><strong>Upload new PDFs</strong><small>Add books to your collection</small></a><a href="/admin/comments" data-link><span>☷</span><strong>Review comments</strong><small>Keep the reading room welcoming</small></a><a href="/admin/settings" data-link><span>⚙</span><strong>Update the website</strong><small>Manage homepage and About text</small></a></div>`;
  return adminShell("/admin/dashboard", content);
}

function adminBookTable(books) {
  if (!books.length) return `<div class="admin-empty"><span>${icon("book", 25)}</span><strong>No books yet</strong><p>Upload your first PDF to begin building the library.</p><a href="/admin/books/upload" data-link class="admin-button">Upload a PDF</a></div>`;
  return `<div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>BOOK</th><th>STATUS</th><th>READERS</th><th>ADDED</th><th></th></tr></thead><tbody>${books.map((book) => `<tr><td><div class="table-book">${bookCover(book)}<span><strong>${esc(book.title)}</strong><small>${esc(book.author)}</small></span></div></td><td><span class="status-pill ${book.published ? "status-published" : "status-draft"}">${book.published ? "Published" : "Draft"}</span></td><td>${Number(book.views).toLocaleString()} views</td><td>${new Date(book.created_at).toLocaleDateString()}</td><td><a class="table-action" href="/admin/books" data-link>Manage</a></td></tr>`).join("")}</tbody></table></div>`;
}

async function adminBooksPage() {
  const [books, categories] = await Promise.all([api("/admin/books"), api("/admin/categories")]);
  appState.categories = categories;
  const items = books.length ? `<div class="manage-book-list">${books.map((book) => `<article class="manage-book"><div class="manage-book-head">${bookCover(book)}<div class="manage-book-summary"><span class="status-pill ${book.published ? "status-published" : "status-draft"}">${book.published ? "Published" : "Draft"}</span><h2>${esc(book.title)}</h2><p>${esc(book.author)} · ${book.page_count || "PDF"} pages · ${book.downloads} downloads</p></div><div class="manage-book-actions"><button class="admin-button ${book.published ? "admin-button-light" : ""}" data-publish="${esc(book.id)}" data-state="${book.published}">${book.published ? "Unpublish" : "Publish"}</button><button class="admin-button admin-button-danger" data-delete-book="${esc(book.id)}">Delete</button></div></div><details class="book-editor"><summary>Edit book details</summary><form data-edit-book="${esc(book.id)}"><div class="form-grid"><label>Title<input name="title" required maxlength="300" value="${esc(book.title)}"></label><label>Author<input name="author" required maxlength="200" value="${esc(book.author)}"></label><label>Category<select name="category_id"><option value="">Uncategorized</option>${categories.map((cat) => `<option value="${esc(cat.id)}" ${book.category_id === cat.id ? "selected" : ""}>${esc(cat.name)}</option>`).join("")}</select></label><label class="checkbox-label"><input type="checkbox" name="featured" ${book.featured ? "checked" : ""}> Feature on homepage</label><label class="full-field">Description<textarea name="description" rows="3" maxlength="3000">${esc(book.description)}</textarea></label></div><button class="admin-button" type="submit">Save changes</button></form></details></article>`).join("")}</div>` : adminBookTable([]);
  return adminShell("/admin/books", `${adminTitle("YOUR COLLECTION", "Manage books", "Edit, publish, or remove books from the public library.", `<a href="/admin/books/upload" data-link class="admin-button">＋ Upload PDFs</a>`)}<div class="admin-panel">${items}</div>`);
}

async function adminUploadPage() {
  const categories = await api("/admin/categories");
  appState.categories = categories;
  return adminShell("/admin/books/upload", `${adminTitle("GROW THE COLLECTION", "Upload PDFs", "Add one book or a whole batch. Details and a cover are extracted from each PDF.")}<section class="admin-panel upload-panel"><form data-upload-form><label class="upload-dropzone"><input type="file" name="files" accept="application/pdf,.pdf" multiple required><span class="upload-icon">${icon("download", 27)}</span><strong>Choose PDF files to upload</strong><small>or drag them here · up to 40 MB per PDF</small></label><div class="upload-file-list" data-upload-list></div><div class="upload-category"><label for="upload-category">Category for these books</label><select id="upload-category" name="category_id"><option value="">Uncategorized</option>${categories.map((category) => `<option value="${esc(category.id)}">${esc(category.name)}</option>`).join("")}</select></div><button class="admin-button upload-submit" type="submit">Extract details & upload</button><p class="form-message" data-upload-message></p></form><div class="upload-steps"><span>01 <strong>Extract details</strong><small>PDF title, author, pages & cover</small></span><span>02 <strong>Generate description</strong><small>AI-assisted, ready for your review</small></span><span>03 <strong>Review & publish</strong><small>Every new upload starts as a draft</small></span></div></section>`);
}

async function adminCategoriesPage() {
  const categories = await api("/admin/categories");
  appState.categories = categories;
  return adminShell("/admin/categories", `${adminTitle("ORGANIZE YOUR BOOKSHELF", "Categories", "Create and manage the topics readers use to find a good book.")}<section class="admin-panel category-admin-panel"><form class="inline-create" data-create-category><label>New category<input name="name" placeholder="e.g. Nature & the Outdoors" maxlength="100" required></label><button class="admin-button" type="submit">＋ Add category</button></form><div class="admin-list">${categories.map((item) => `<div class="admin-list-row"><span class="list-row-icon">${icon("book", 18)}</span><span><strong>${esc(item.name)}</strong><small>${item.book_count} published ${item.book_count === 1 ? "book" : "books"}</small></span><button class="admin-button admin-button-light" data-edit-category="${esc(item.id)}" data-name="${esc(item.name)}">Edit</button><button class="icon-button danger-icon" data-delete-category="${esc(item.id)}" data-name="${esc(item.name)}" aria-label="Delete ${esc(item.name)}">×</button></div>`).join("") || `<p class="muted-copy">No categories yet.</p>`}</div></section>`);
}

async function adminCommentsPage() {
  const comments = await api("/admin/comments");
  const counts = { pending: 0, approved: 0, spam: 0 };
  comments.forEach((comment) => counts[comment.status]++);
  return adminShell("/admin/comments", `${adminTitle("KEEP THE READING ROOM KIND", "Comments", "Review reader notes before they appear publicly.")}<div class="comment-tabs">${Object.entries(counts).map(([status, count]) => `<span class="comment-tab ${status === "pending" ? "active" : ""}">${status} <b>${count}</b></span>`).join("")}</div><section class="admin-panel">${comments.length ? comments.map((comment) => `<article class="moderation-item"><div class="moderation-avatar">${esc(comment.name.charAt(0).toUpperCase())}</div><div class="moderation-content"><div><strong>${esc(comment.name)}</strong><small>${new Date(comment.created_at).toLocaleDateString()}</small><span class="status-pill ${comment.status === "approved" ? "status-published" : comment.status === "spam" ? "status-spam" : "status-draft"}">${comment.status}</span></div><p>${esc(comment.body)}</p><small>On <strong>${esc(comment.book_title)}</strong></small><div class="moderation-actions">${comment.status !== "approved" ? `<button class="admin-button" data-comment-status="${esc(comment.id)}" data-status="approved">Approve</button>` : ""}${comment.status !== "spam" ? `<button class="admin-button admin-button-light" data-comment-status="${esc(comment.id)}" data-status="spam">Mark as spam</button>` : ""}<button class="admin-button admin-button-danger" data-delete-comment="${esc(comment.id)}">Delete</button></div></div></article>`).join("") : `<div class="admin-empty"><span>${icon("book", 25)}</span><strong>No comments yet</strong><p>Reader notes will appear here for review.</p></div>`}</section>`);
}

async function adminLinksPage() {
  const links = await api("/admin/links");
  const rows = links.map((item) => `<div class="admin-list-row link-admin-row"><span class="list-row-icon">${item.type === "website" ? icon("globe", 18) : icon("play", 18)}</span><span class="link-admin-info"><strong>${esc(item.title)}</strong><small>${esc(item.url)}</small></span><span class="status-pill ${item.published ? "status-published" : "status-draft"}">${item.published ? "Published" : "Draft"}</span><button class="admin-button admin-button-light" data-edit-link="${esc(item.id)}" data-link-data="${esc(JSON.stringify(item))}">Edit</button><button class="icon-button danger-icon" data-delete-link="${esc(item.id)}" aria-label="Delete ${esc(item.title)}">×</button></div>`).join("");
  return adminShell("/admin/links", `${adminTitle("SHARE MORE TO EXPLORE", "Websites & YouTube", "Manage the links shown in the public library.")}<section class="admin-panel links-admin-panel"><form class="link-form" data-link-form><h2 data-link-form-title>Add a link</h2><input type="hidden" name="id"><div class="form-grid"><label>Link title<input name="title" required maxlength="200" placeholder="A useful resource"></label><label>HTTPS URL<input name="url" required type="url" placeholder="https://"></label><label>Type<select name="type"><option value="website">Website</option><option value="youtube_video">YouTube video</option><option value="youtube_channel">YouTube channel</option></select></label><label class="checkbox-label"><input type="checkbox" name="published"> Publish this link</label><label class="full-field">Description<textarea name="description" rows="2" maxlength="1000" placeholder="A short note about this resource"></textarea></label></div><div><button class="admin-button" type="submit" data-link-submit>Add link</button><button class="admin-button admin-button-light hidden" type="button" data-link-cancel>Cancel edit</button></div></form><div class="admin-list">${rows || `<p class="muted-copy">No links added yet.</p>`}</div></section>`);
}

async function adminSettingsPage() {
  const [settings, books] = await Promise.all([api("/admin/settings"), api("/admin/books")]);
  return adminShell("/admin/settings", `${adminTitle("MAKE IT YOURS", "Website settings", "Update the public homepage and choose the books visitors see first.")}<form class="settings-form" data-settings-form><section class="admin-panel"><div class="admin-panel-heading"><div><h2>Website identity</h2><p>Your title and welcome message.</p></div></div><div class="form-grid"><label class="full-field">Website title<input name="title" required maxlength="200" value="${esc(settings.title)}"></label><label class="full-field">Homepage description<textarea name="description" required rows="3" maxlength="3000">${esc(settings.description)}</textarea></label><label class="full-field">About section<textarea name="about" required rows="6" maxlength="5000">${esc(settings.about)}</textarea></label></div></section><section class="admin-panel featured-settings"><div class="admin-panel-heading"><div><h2>Featured books</h2><p>Select titles to highlight on your homepage. Leave all clear to feature the newest books.</p></div></div><div class="featured-picks">${books.map((book) => `<label class="featured-pick"><input type="checkbox" name="featured_books" value="${esc(book.id)}" ${(settings.featured_books || []).includes(book.id) ? "checked" : ""}><span><strong>${esc(book.title)}</strong><small>${book.published ? "Published" : "Draft"}</small></span></label>`).join("") || `<p class="muted-copy">Upload books first to feature them here.</p>`}</div></section><button class="admin-button" type="submit">Save website settings</button><p class="form-message" data-form-message></p></form>`);
}

async function adminLoginPage() {
  try {
    await api("/admin/session");
    go("/admin/dashboard");
    return `<div class="loading-screen"><span class="spinner"></span><span>Opening administration…</span></div>`;
  } catch (error) {
    if (error.message !== "Administrator sign-in required." && !error.message.includes("session is invalid")) notify(error.message, true);
  }
  return `<main class="login-screen"><a class="login-brand" href="/" data-link><span class="brand-mark">${icon("book", 24)}</span><span><strong>Golden Age</strong><small>BOOKS BY DR. HARIKRISHNA</small></span></a><section class="login-card"><span class="login-lock">✳</span><span class="eyebrow">LIBRARY ADMINISTRATION</span><h1>A little behind<br>the bookshelf.</h1><p>Sign in with the authorized GitHub account to manage books, comments, and website details.</p><a class="github-button" href="/api/auth/github"><span>●</span> Continue with GitHub ${icon("arrow", 16)}</a><small class="login-note">Administration access is restricted to the authorized account.</small></section><a class="login-back" href="/" data-link>← Return to the public library</a></main>`;
}

async function render() {
  const path = decodeURI(location.pathname);
  try {
    window.removeEventListener("resize", handleReaderResize);
    pdfRenderGeneration++;
    if (activePdfRenderTask) {
      const previousRender = activePdfRenderTask;
      previousRender.cancel();
      try { await previousRender.promise; } catch (error) {
        if (error.name !== "RenderingCancelledException") throw error;
      }
      activePdfRenderTask = undefined;
    }
    if (activePdfDocument) {
      await activePdfDocument.destroy();
      activePdfDocument = undefined;
    }
    if (!path.startsWith("/admin")) appState.settings = await api("/public/settings");
    if (path.startsWith("/admin/") && path !== "/admin/login") {
      await api("/admin/session");
      if (path === "/admin/dashboard" || path === "/admin") app.innerHTML = await adminDashboard();
      else if (path === "/admin/books") app.innerHTML = await adminBooksPage();
      else if (path === "/admin/books/upload") app.innerHTML = await adminUploadPage();
      else if (path === "/admin/categories") app.innerHTML = await adminCategoriesPage();
      else if (path === "/admin/comments") app.innerHTML = await adminCommentsPage();
      else if (path === "/admin/links") app.innerHTML = await adminLinksPage();
      else if (path === "/admin/settings") app.innerHTML = await adminSettingsPage();
      else app.innerHTML = adminShell("/admin/dashboard", `${adminTitle("NOT FOUND", "Page not found", "This admin page does not exist.")}`);
    } else if (path === "/admin/login") {
      app.innerHTML = await adminLoginPage();
    } else if (path === "/") {
      app.innerHTML = await homePage();
    } else if (path === "/books") {
      app.innerHTML = await booksPage();
    } else if (path.startsWith("/books/")) {
      app.innerHTML = await bookDetailPage(path.slice("/books/".length));
    } else if (path.startsWith("/read/")) {
      app.innerHTML = await readerPage(path.slice("/read/".length));
    } else if (path === "/categories") {
      app.innerHTML = await categoriesPage();
    } else if (path === "/links") {
      app.innerHTML = await linksPage();
    } else if (path === "/about") {
      app.innerHTML = await aboutPage();
    } else {
      app.innerHTML = `${publicHeader()}<main class="page-main">${emptyState("Page not found", "The page you were looking for isn't here.")}<a class="button button-dark" href="/" data-link>Return home</a></main>${footer()}`;
    }
    if (path.startsWith("/read/") && document.querySelector("[data-pdf-viewer]")) {
      await initializePdfReader();
    }
  } catch (error) {
    if (path.startsWith("/admin/") && path !== "/admin/login"
      && (error.message.includes("Administrator sign-in required") || error.message.includes("session is invalid"))) {
      history.replaceState({}, "", "/admin/login");
      app.innerHTML = await adminLoginPage();
      return;
    }
    app.innerHTML = `${location.pathname.startsWith("/admin/") && location.pathname !== "/admin/login" ? `<main class="login-screen"><section class="login-card"><span class="eyebrow">ADMINISTRATION</span><h1>Unable to open the dashboard.</h1><p>${esc(error.message)}</p><a class="github-button" href="/admin/login" data-link>Continue to sign in</a></section></main>` : `${publicHeader()}<main class="page-main">${emptyState("The library is taking a moment", error.message)}<button class="button button-dark" data-retry>Try again</button></main>${footer()}`}`;
  }
  if (!location.pathname.startsWith("/admin")) {
    document.title = `${appState.settings.title || "Golden Age Books by Dr. Harikrishna"}`;
  } else {
    document.title = `Administration · Golden Age Books`;
  }
}

function navigate(path) {
  history.pushState({}, "", path);
  render();
}

async function extractPdf(file) {
  const pdfjs = window.pdfjsLib;
  if (!pdfjs) throw new Error("PDF tools are still loading. Please try again in a moment.");
  pdfjs.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
  const url = URL.createObjectURL(file);
  let pdf;
  try {
    pdf = await pdfjs.getDocument(url).promise;
    const metadata = await pdf.getMetadata().catch(() => ({ info: {} }));
    let excerpt = "";
    for (let pageNumber = 1; pageNumber <= Math.min(pdf.numPages, 5); pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      const text = await page.getTextContent();
      excerpt += `${text.items.map((item) => item.str).join(" ")}\n`;
    }
    const page = await pdf.getPage(1);
    const viewport = page.getViewport({ scale: 1 });
    const scale = Math.min(480 / viewport.width, 640 / viewport.height, 1.3);
    const canvas = document.createElement("canvas");
    const scaled = page.getViewport({ scale });
    canvas.width = scaled.width;
    canvas.height = scaled.height;
    await page.render({ canvasContext: canvas.getContext("2d"), viewport: scaled }).promise;
    const cover = canvas.toDataURL("image/webp", 0.83);
    const title = metadata.info?.Title?.trim() || file.name.replace(/\.pdf$/i, "").replace(/[_-]+/g, " ");
    const author = metadata.info?.Author?.trim() || "Dr. Harikrishna";
    return { title, author, pageCount: pdf.numPages, excerpt: excerpt.slice(0, 12000), cover };
  } finally {
    if (pdf) await pdf.destroy();
    URL.revokeObjectURL(url);
  }
}

async function initializePdfReader() {
  const viewer = document.querySelector("[data-pdf-viewer]");
  if (!viewer) return;
  const loading = viewer.querySelector("[data-pdf-loading]");
  const pdfjs = window.pdfjsLib;
  if (!pdfjs) {
    loading.textContent = "The PDF reader could not load. Open the PDF in a new tab instead.";
    return;
  }
  try {
    pdfjs.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
    activePdfDocument = await pdfjs.getDocument(viewer.dataset.src).promise;
    viewer.querySelector("[data-page-count]").textContent = activePdfDocument.numPages;
    await renderPdfPage();
    loading.remove();
    window.addEventListener("resize", handleReaderResize, { passive: true });
  } catch (error) {
    loading.textContent = `This PDF could not be opened: ${error.message}`;
  }
}

async function renderPdfPage() {
  const generation = ++pdfRenderGeneration;
  const viewer = document.querySelector("[data-pdf-viewer]");
  if (!viewer || !activePdfDocument) return;
  if (activePdfRenderTask) {
    const previousRender = activePdfRenderTask;
    previousRender.cancel();
    try { await previousRender.promise; } catch (error) {
      if (error.name !== "RenderingCancelledException") throw error;
    }
    activePdfRenderTask = undefined;
  }
  if (generation !== pdfRenderGeneration) return;
  const page = await activePdfDocument.getPage(readerPageNumber);
  if (generation !== pdfRenderGeneration) return;
  const canvas = viewer.querySelector("[data-pdf-canvas]");
  const baseViewport = page.getViewport({ scale: 1 });
  const shellWidth = viewer.querySelector(".pdf-canvas-shell").clientWidth;
  const fitScale = Math.min(1.5, Math.max(0.2, (shellWidth - 24) / baseViewport.width));
  const viewport = page.getViewport({ scale: fitScale * readerZoom });
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.floor(viewport.width * pixelRatio);
  canvas.height = Math.floor(viewport.height * pixelRatio);
  canvas.style.width = `${viewport.width}px`;
  canvas.style.height = `${viewport.height}px`;
  const context = canvas.getContext("2d", { alpha: false });
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  const task = page.render({
    canvasContext: context,
    viewport,
    transform: pixelRatio === 1 ? null : [pixelRatio, 0, 0, pixelRatio, 0, 0],
  });
  activePdfRenderTask = task;
  try {
    await task.promise;
  } catch (error) {
    if (error.name !== "RenderingCancelledException") throw error;
  } finally {
    if (activePdfRenderTask === task) activePdfRenderTask = undefined;
  }
  viewer.querySelector("[data-page-input]").value = readerPageNumber;
  viewer.querySelector("[data-page-prev]").disabled = readerPageNumber <= 1;
  viewer.querySelector("[data-page-next]").disabled = readerPageNumber >= activePdfDocument.numPages;
  viewer.querySelector("[data-zoom-label]").textContent = readerZoom === 1 ? "Fit" : `${Math.round(readerZoom * 100)}%`;
}

function handleReaderResize() {
  if (readerZoom === 1) renderPdfPage().catch((error) => notify(error.message, true));
}

document.addEventListener("click", async (event) => {
  const link = event.target.closest("[data-link]");
  if (link && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !link.target) {
    event.preventDefault();
    go(link.getAttribute("href"));
    return;
  }
  if (event.target.closest("[data-menu]")) document.querySelector(".public-nav")?.classList.toggle("nav-open");
  if (event.target.closest("[data-retry]")) render();
  if (event.target.closest("[data-page-prev]") && readerPageNumber > 1) {
    readerPageNumber--;
    renderPdfPage().catch((error) => notify(error.message, true));
  }
  if (event.target.closest("[data-page-next]") && activePdfDocument && readerPageNumber < activePdfDocument.numPages) {
    readerPageNumber++;
    renderPdfPage().catch((error) => notify(error.message, true));
  }
  if (event.target.closest("[data-zoom-in]")) {
    readerZoom = Math.min(2.5, Math.round((readerZoom + 0.2) * 10) / 10);
    renderPdfPage().catch((error) => notify(error.message, true));
  }
  if (event.target.closest("[data-zoom-out]")) {
    readerZoom = Math.max(0.6, Math.round((readerZoom - 0.2) * 10) / 10);
    renderPdfPage().catch((error) => notify(error.message, true));
  }
  const like = event.target.closest("[data-like]");
  if (like) {
    like.disabled = true;
    try {
      const result = await api(`/public/books/${encodeURIComponent(like.dataset.like)}/like`, { method: "POST" });
      document.querySelectorAll(`[data-like="${CSS.escape(like.dataset.like)}"]`).forEach((button) => {
        const count = button.querySelector("span");
        if (count) count.textContent = result.likes;
        button.classList.toggle("liked", result.liked);
        button.disabled = false;
      });
    } catch (error) { notify(error.message, true); like.disabled = false; }
  }
  const publish = event.target.closest("[data-publish]");
  if (publish) {
    try {
      await api(`/admin/books/${encodeURIComponent(publish.dataset.publish)}`, {
        method: "PATCH", headers: { "content-type": "application/json" },
        body: JSON.stringify({ published: publish.dataset.state !== "true" }),
      });
      notify(publish.dataset.state === "true" ? "Book unpublished." : "Book published.");
      render();
    } catch (error) { notify(error.message, true); }
  }
  const deleteBook = event.target.closest("[data-delete-book]");
  if (deleteBook && confirm("Permanently delete this book and its PDF?")) {
    try { await api(`/admin/books/${encodeURIComponent(deleteBook.dataset.deleteBook)}`, { method: "DELETE" }); notify("Book deleted."); render(); }
    catch (error) { notify(error.message, true); }
  }
  const editCategory = event.target.closest("[data-edit-category]");
  if (editCategory) {
    const name = prompt("Category name", editCategory.dataset.name);
    if (name === null || !name.trim()) return;
    try { await api(`/admin/categories/${encodeURIComponent(editCategory.dataset.editCategory)}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) }); notify("Category updated."); render(); }
    catch (error) { notify(error.message, true); }
  }
  const deleteCategory = event.target.closest("[data-delete-category]");
  if (deleteCategory && confirm(`Delete "${deleteCategory.dataset.name}"? Books in this category will become uncategorized.`)) {
    try { await api(`/admin/categories/${encodeURIComponent(deleteCategory.dataset.deleteCategory)}`, { method: "DELETE" }); notify("Category deleted."); render(); }
    catch (error) { notify(error.message, true); }
  }
  const statusButton = event.target.closest("[data-comment-status]");
  if (statusButton) {
    try { await api(`/admin/comments/${encodeURIComponent(statusButton.dataset.commentStatus)}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ status: statusButton.dataset.status }) }); notify(`Comment marked ${statusButton.dataset.status}.`); render(); }
    catch (error) { notify(error.message, true); }
  }
  const deleteComment = event.target.closest("[data-delete-comment]");
  if (deleteComment && confirm("Delete this comment?")) {
    try { await api(`/admin/comments/${encodeURIComponent(deleteComment.dataset.deleteComment)}`, { method: "DELETE" }); notify("Comment deleted."); render(); }
    catch (error) { notify(error.message, true); }
  }
  const editLink = event.target.closest("[data-edit-link]");
  if (editLink) {
    const form = document.querySelector("[data-link-form]");
    const item = JSON.parse(editLink.dataset.linkData);
    for (const [key, value] of Object.entries(item)) {
      if (form.elements[key]) form.elements[key].type === "checkbox" ? form.elements[key].checked = Boolean(value) : form.elements[key].value = value;
    }
    form.querySelector("[data-link-form-title]").textContent = "Edit link";
    form.querySelector("[data-link-submit]").textContent = "Save link";
    form.querySelector("[data-link-cancel]").classList.remove("hidden");
    form.scrollIntoView({ behavior: "smooth", block: "center" });
  }
  const deleteLink = event.target.closest("[data-delete-link]");
  if (deleteLink && confirm("Delete this link?")) {
    try { await api(`/admin/links/${encodeURIComponent(deleteLink.dataset.deleteLink)}`, { method: "DELETE" }); notify("Link deleted."); render(); }
    catch (error) { notify(error.message, true); }
  }
  if (event.target.closest("[data-link-cancel]")) render();
  if (event.target.closest("[data-logout]")) {
    try { await api("/auth/logout", { method: "POST" }); navigate("/admin/login"); }
    catch (error) { notify(error.message, true); }
  }
});

document.addEventListener("submit", async (event) => {
  const search = event.target.closest("[data-search]");
  if (search) {
    event.preventDefault();
    const query = search.elements.q.value.trim();
    go(`/books${query ? `?q=${encodeURIComponent(query)}` : ""}`);
    return;
  }
  const commentForm = event.target.closest("[data-comment]");
  if (commentForm) {
    event.preventDefault();
    const button = commentForm.querySelector("button");
    button.disabled = true;
    try {
      const result = await api(`/public/books/${encodeURIComponent(commentForm.dataset.comment)}/comments`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: commentForm.elements.name.value, body: commentForm.elements.body.value }),
      });
      commentForm.reset();
      commentForm.querySelector("[data-form-message]").textContent = result.message;
    } catch (error) { notify(error.message, true); }
    finally { button.disabled = false; }
    return;
  }
  const editForm = event.target.closest("[data-edit-book]");
  if (editForm) {
    event.preventDefault();
    try {
      await api(`/admin/books/${encodeURIComponent(editForm.dataset.editBook)}`, {
        method: "PATCH", headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: editForm.elements.title.value,
          author: editForm.elements.author.value,
          description: editForm.elements.description.value,
          category_id: editForm.elements.category_id.value,
          featured: editForm.elements.featured.checked,
        }),
      });
      notify("Book details saved.");
      render();
    } catch (error) { notify(error.message, true); }
    return;
  }
  const uploadForm = event.target.closest("[data-upload-form]");
  if (uploadForm) {
    event.preventDefault();
    const files = [...uploadForm.elements.files.files];
    if (!files.length) return;
    const submit = uploadForm.querySelector(".upload-submit");
    const message = uploadForm.querySelector("[data-upload-message]");
    submit.disabled = true;
    let completed = 0;
    const failures = [];
    for (const file of files) {
      message.textContent = `Reading ${file.name} (${completed + 1} of ${files.length})…`;
      try {
        const details = await extractPdf(file);
        let description = "";
        if (details.excerpt.trim()) {
          message.textContent = `Writing a description for ${file.name}…`;
          const generated = await api("/admin/ai-description", {
            method: "POST", headers: { "content-type": "application/json" },
            body: JSON.stringify({ title: details.title, author: details.author, excerpt: details.excerpt }),
          });
          description = generated.description;
        }
        message.textContent = `Uploading ${file.name} as a draft…`;
        const form = new FormData();
        form.set("file", file);
        form.set("title", details.title);
        form.set("author", details.author);
        form.set("description", description);
        form.set("page_count", details.pageCount);
        form.set("cover", details.cover);
        const category = uploadForm.querySelector("[name=category_id]");
        if (category) form.set("category_id", category.value);
        await api("/admin/books", { method: "POST", body: form });
        completed++;
      } catch (error) {
        failures.push(`${file.name}: ${error.message}`);
      }
    }
    submit.disabled = false;
    message.textContent = failures.length ? `${completed} uploaded. ${failures.join(" | ")}` : `${completed} PDF${completed === 1 ? "" : "s"} uploaded as drafts. Review and publish in Manage books.`;
    message.classList.toggle("error-copy", failures.length > 0);
    if (completed) notify(`${completed} PDF${completed === 1 ? "" : "s"} uploaded.`);
    if (completed && !failures.length) setTimeout(() => go("/admin/books"), 1200);
    return;
  }
  const createCategory = event.target.closest("[data-create-category]");
  if (createCategory) {
    event.preventDefault();
    try { await api("/admin/categories", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: createCategory.elements.name.value }) }); notify("Category added."); render(); }
    catch (error) { notify(error.message, true); }
    return;
  }
  const linkForm = event.target.closest("[data-link-form]");
  if (linkForm) {
    event.preventDefault();
    const id = linkForm.elements.id.value;
    const body = { title: linkForm.elements.title.value, url: linkForm.elements.url.value, type: linkForm.elements.type.value, description: linkForm.elements.description.value, published: linkForm.elements.published.checked };
    try {
      await api(`/admin/links${id ? `/${encodeURIComponent(id)}` : ""}`, { method: id ? "PATCH" : "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      notify(id ? "Link updated." : "Link added.");
      render();
    } catch (error) { notify(error.message, true); }
    return;
  }
  const settingsForm = event.target.closest("[data-settings-form]");
  if (settingsForm) {
    event.preventDefault();
    const featured = [...settingsForm.querySelectorAll("[name=featured_books]:checked")].map((input) => input.value);
    try {
      await api("/admin/settings", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: settingsForm.elements.title.value, description: settingsForm.elements.description.value, about: settingsForm.elements.about.value, featured_books: featured }) });
      notify("Website settings saved.");
    } catch (error) { notify(error.message, true); }
  }
});

document.addEventListener("change", (event) => {
  if (event.target.matches("[data-sort]")) {
    const params = new URLSearchParams(location.search);
    params.set("sort", event.target.value);
    go(`/books?${params}`);
  }
  if (event.target.name === "files") {
    const list = document.querySelector("[data-upload-list]");
    if (list) list.innerHTML = [...event.target.files].map((file) => `<span>${esc(file.name)} <small>${(file.size / 1024 / 1024).toFixed(1)} MB</small></span>`).join("");
  }
  if (event.target.matches("[data-page-input]") && activePdfDocument) {
    const requestedPage = Number(event.target.value);
    if (Number.isInteger(requestedPage) && requestedPage >= 1 && requestedPage <= activePdfDocument.numPages) {
      readerPageNumber = requestedPage;
      renderPdfPage().catch((error) => notify(error.message, true));
    } else {
      event.target.value = readerPageNumber;
    }
  }
});

document.addEventListener("dragover", (event) => {
  if (event.target.closest(".upload-dropzone")) event.preventDefault();
});
document.addEventListener("drop", (event) => {
  const dropzone = event.target.closest(".upload-dropzone");
  if (!dropzone) return;
  event.preventDefault();
  const input = dropzone.querySelector('input[type="file"]');
  const transfer = new DataTransfer();
  [...event.dataTransfer.files].filter((file) => file.name.toLowerCase().endsWith(".pdf")).forEach((file) => transfer.items.add(file));
  input.files = transfer.files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
});

window.addEventListener("popstate", render);
render();
