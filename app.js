const documents = [
  {
    id: "attention",
    title: "Attention Is All You Need",
    category: "Ideas",
    description: "The paper that introduced the Transformer architecture and changed how machines understand language.",
    date: "Jun 2017",
    size: "1.1 MB",
    pages: "15 pages",
    cover: "ideas",
    mark: "✳",
    url: "https://arxiv.org/pdf/1706.03762"
  },
  {
    id: "residual",
    title: "Deep Residual Learning",
    category: "Research",
    description: "A practical breakthrough in training much deeper neural networks with residual connections.",
    date: "Dec 2015",
    size: "1.8 MB",
    pages: "10 pages",
    cover: "research",
    mark: "↗",
    url: "https://arxiv.org/pdf/1512.03385"
  },
  {
    id: "bert",
    title: "BERT: Pre-training of Deep Bidirectional Transformers",
    category: "Guides",
    description: "A clear look at a language representation model built to understand context from both directions.",
    date: "Oct 2018",
    size: "0.8 MB",
    pages: "16 pages",
    cover: "guides",
    mark: "B",
    url: "https://arxiv.org/pdf/1810.04805"
  },
  {
    id: "stochastic-parrots",
    title: "On the Dangers of Stochastic Parrots",
    category: "Ideas",
    description: "A thoughtful discussion of language models, their limits, and the people affected by them.",
    date: "Mar 2021",
    size: "0.7 MB",
    pages: "14 pages",
    cover: "coral",
    mark: "“",
    url: "https://arxiv.org/pdf/2103.03874"
  },
  {
    id: "language-models",
    title: "A Survey of Large Language Models",
    category: "Research",
    description: "An accessible map of the ideas, methods, and open questions behind large language models.",
    date: "Mar 2023",
    size: "2.5 MB",
    pages: "68 pages",
    cover: "blue",
    mark: "◎",
    url: "https://arxiv.org/pdf/2303.18223"
  },
  {
    id: "chain-of-thought",
    title: "Chain-of-Thought Prompting Elicits Reasoning",
    category: "Design",
    description: "An exploration of how carefully structured prompts can encourage multi-step reasoning.",
    date: "Jan 2022",
    size: "0.9 MB",
    pages: "11 pages",
    cover: "design",
    mark: "↝",
    url: "https://arxiv.org/pdf/2201.11903"
  }
];

const publicView = document.querySelector("#public-view");
const adminView = document.querySelector("#admin-view");
const adminToggle = document.querySelector("#admin-toggle");
const grid = document.querySelector("#all-books");
const searchInput = document.querySelector("#search");
const readerDialog = document.querySelector("#reader-dialog");
const readerFrame = document.querySelector("#reader-frame");
const readerTitle = document.querySelector("#reader-title");
const readerDownload = document.querySelector("#reader-download");
const toast = document.querySelector("#toast");
let selectedCategory = "All";
let toastTimeout;

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

function visibleDocuments() {
  const query = searchInput.value.trim().toLowerCase();
  return documents.filter((document) => {
    const matchesCategory = selectedCategory === "All" || document.category === selectedCategory;
    const searchable = `${document.title} ${document.category} ${document.description}`.toLowerCase();
    return matchesCategory && searchable.includes(query);
  });
}

function renderLibrary() {
  const filtered = visibleDocuments();
  document.querySelector("#all-count").textContent = String(documents.length).padStart(2, "0");
  grid.innerHTML = filtered.map((document, index) => `
    <article class="pdf-card" style="animation-delay:${index * 45}ms">
      <div class="cover ${escapeHTML(document.cover)}">
        <div class="cover-top"><span>GOLDENAGE BOOKS · READER ${String(index + 1).padStart(2, "0")}</span><span class="cover-stamp">${escapeHTML(document.mark)}</span></div>
        <span class="cover-mark" aria-hidden="true">${escapeHTML(document.mark)}</span>
        <div class="cover-title"><small>${escapeHTML(document.category.toUpperCase())} / ${escapeHTML(document.date.toUpperCase())}</small>${escapeHTML(document.title)}</div>
      </div>
      <div class="card-content">
        <div class="card-meta"><span class="category-label">${escapeHTML(document.category)}</span><span class="date-label">${escapeHTML(document.date)}</span></div>
        <h3>${escapeHTML(document.title)}</h3>
        <p class="card-description">${escapeHTML(document.description)}</p>
        <div class="card-footer">
          <span class="file-info"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3.5h8l4 4v13H6z"/><path d="M14 3.5v4h4M9 13h6m-6 3h6"/></svg>PDF · ${escapeHTML(document.pages)}</span>
          <div class="card-actions"><button class="read-action" type="button" data-read="${escapeHTML(document.id)}">Read</button><a href="${escapeHTML(document.url)}" download>Download ↓</a></div>
        </div>
      </div>
    </article>`).join("");
  document.querySelector("#empty-state").hidden = filtered.length !== 0;
}

function renderAdminList() {
  const list = document.querySelector("#admin-document-list");
  list.innerHTML = documents.map((document) => `
    <div class="admin-document">
      <div class="admin-document-info"><span class="pdf-icon">PDF</span><div><strong>${escapeHTML(document.title)}</strong><small>${escapeHTML(document.category)} · ${escapeHTML(document.size)}</small></div></div>
      <span class="status-badge">Published</span>
      <button class="delete-document" type="button" data-delete="${escapeHTML(document.id)}" aria-label="Remove ${escapeHTML(document.title)}">Remove</button>
    </div>`).join("");
  document.querySelector("#published-count").textContent = String(documents.length).padStart(2, "0");
  document.querySelector("#admin-list-count").textContent = `${documents.length} document${documents.length === 1 ? "" : "s"}`;
}

function render() {
  renderLibrary();
  renderAdminList();
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => toast.classList.remove("show"), 2800);
}

function setAdminVisible(visible) {
  publicView.hidden = visible;
  adminView.hidden = !visible;
  adminToggle.setAttribute("aria-pressed", String(visible));
  adminToggle.querySelector("span").textContent = visible ? "Library" : "Admin";
  if (visible) window.scrollTo({ top: 0, behavior: "smooth" });
}

function openReader(document) {
  readerTitle.textContent = document.title;
  readerFrame.src = document.url;
  readerDownload.href = document.url;
  readerDownload.download = `${document.title}.pdf`;
  readerDialog.showModal();
}

document.querySelectorAll(".category-chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    selectedCategory = chip.dataset.category;
    document.querySelectorAll(".category-chip").forEach((item) => item.classList.toggle("selected", item === chip));
    renderLibrary();
  });
});

searchInput.addEventListener("input", renderLibrary);
document.addEventListener("click", (event) => {
  const readButton = event.target.closest("[data-read]");
  if (readButton) {
    const document = documents.find((item) => item.id === readButton.dataset.read);
    if (document) openReader(document);
  }
  const deleteButton = event.target.closest("[data-delete]");
  if (deleteButton) {
    const index = documents.findIndex((item) => item.id === deleteButton.dataset.delete);
    if (index !== -1) {
      const [removed] = documents.splice(index, 1);
      if (removed.objectUrl) URL.revokeObjectURL(removed.objectUrl);
      render();
      showToast("PDF removed from this session.");
    }
  }
});

document.querySelector(".close-reader").addEventListener("click", () => readerDialog.close());
readerDialog.addEventListener("close", () => { readerFrame.src = "about:blank"; });
readerDialog.addEventListener("click", (event) => {
  if (event.target === readerDialog) readerDialog.close();
});
document.querySelectorAll(".brand, .main-nav a").forEach((link) => {
  link.addEventListener("click", () => {
    if (!adminView.hidden) setAdminVisible(false);
  });
});
adminToggle.addEventListener("click", () => setAdminVisible(adminView.hidden));
document.querySelector("#back-to-library").addEventListener("click", () => setAdminVisible(false));

const themeToggle = document.querySelector(".theme-toggle");
const savedTheme = localStorage.getItem("goldenage-books-theme");
if (savedTheme === "dark" || savedTheme === "light") document.documentElement.dataset.theme = savedTheme;
themeToggle.setAttribute("aria-label", `Switch to ${document.documentElement.dataset.theme === "dark" ? "light" : "dark"} mode`);
themeToggle.addEventListener("click", () => {
  const nextTheme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = nextTheme;
  localStorage.setItem("goldenage-books-theme", nextTheme);
  themeToggle.setAttribute("aria-label", `Switch to ${nextTheme === "dark" ? "light" : "dark"} mode`);
});

document.addEventListener("keydown", (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    searchInput.focus();
  }
});

const fileInput = document.querySelector("#pdf-file");
fileInput.addEventListener("change", () => {
  document.querySelector("#file-label").textContent = fileInput.files[0]?.name || "Choose a PDF to upload";
});

document.querySelector("#upload-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const file = fileInput.files[0];
  const feedback = document.querySelector("#upload-feedback");
  feedback.textContent = "";
  if (!file) return;
  if (file.size > 20 * 1024 * 1024) {
    feedback.textContent = "That file is larger than 20 MB. Choose a smaller PDF.";
    return;
  }
  const signature = new TextDecoder().decode(await file.slice(0, 5).arrayBuffer());
  if (signature !== "%PDF-") {
    feedback.textContent = "This file doesn’t appear to be a valid PDF.";
    return;
  }

  const formData = new FormData(form);
  const objectUrl = URL.createObjectURL(file);
  documents.unshift({
    id: `upload-${crypto.randomUUID()}`,
    title: formData.get("title").trim(),
    category: formData.get("category"),
    description: formData.get("description").trim(),
    date: new Intl.DateTimeFormat("en", { month: "short", year: "numeric" }).format(new Date()),
    size: `${(file.size / (1024 * 1024)).toFixed(1)} MB`,
    pages: "PDF",
    cover: "blue",
    mark: "＋",
    url: objectUrl,
    objectUrl
  });
  form.reset();
  document.querySelector("#file-label").textContent = "Choose a PDF to upload";
  selectedCategory = "All";
  document.querySelectorAll(".category-chip").forEach((chip) => chip.classList.toggle("selected", chip.dataset.category === "All"));
  render();
  feedback.textContent = "Published for this browser session.";
});

document.querySelector("#newsletter-form").addEventListener("submit", (event) => {
  event.preventDefault();
  showToast("Email signup is not connected yet.");
});

document.querySelector("#year").textContent = new Date().getFullYear();
render();
