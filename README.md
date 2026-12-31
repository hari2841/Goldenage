# Golden Age Books by Dr. Harikrishna

A public digital library and a separate, GitHub-authenticated administration panel. The Cloudflare Worker serves the website and API from the same origin; D1 stores shared records and R2 stores PDFs and generated cover images.

## Routes

Public pages: `/`, `/books`, `/books/:slug`, `/read/:slug`, `/categories`, `/links`, and `/about`.

Administrator pages: `/admin/login`, `/admin/dashboard`, `/admin/books`, `/admin/books/upload`, `/admin/categories`, `/admin/comments`, `/admin/links`, and `/admin/settings`. Public navigation does not expose an admin link. Every admin API request verifies a signed session against `ADMIN_GITHUB_ID`; hiding admin UI is not used as access control.

## Cloudflare setup

Prerequisites: a Cloudflare account with Workers, D1, R2, and Workers AI enabled; Node.js/npm; and a GitHub OAuth App.

1. Install Wrangler and authenticate:

   ```sh
   npm install --global wrangler
   wrangler login
   ```

2. Create the shared database and PDF bucket:

   ```sh
   wrangler d1 create golden-age-books
   wrangler r2 bucket create golden-age-books
   ```

   Copy the D1 `database_id` from the command output into `wrangler.toml` in place of `replace-with-your-d1-database-id`. Apply the schema:

   ```sh
   wrangler d1 execute golden-age-books --remote --file=./schema.sql
   ```

3. Create a GitHub OAuth App. Set its callback URL to `https://YOUR-WORKER-DOMAIN/api/auth/callback`. Find the numeric account ID with `https://api.github.com/users/hari2841`; set that ID as `ADMIN_GITHUB_ID`. Authorization requires both that exact GitHub user ID and the verified `hari2841@gmail.com` address on that account.

4. Store credentials as Worker secrets (never in browser code or committed files):

   ```sh
   wrangler secret put GITHUB_CLIENT_ID
   wrangler secret put GITHUB_CLIENT_SECRET
   wrangler secret put ADMIN_GITHUB_ID
   wrangler secret put ADMIN_GITHUB_EMAIL
   wrangler secret put SESSION_SECRET
   ```

   Use `hari2841@gmail.com` for `ADMIN_GITHUB_EMAIL`. Generate a strong session key with `openssl rand -hex 32` and enter it when prompted for `SESSION_SECRET`. Sessions are signed, HttpOnly, SameSite=Lax cookies with an eight-hour lifetime.

5. Deploy and use the printed `workers.dev` URL or attach a custom domain:

   ```sh
   wrangler deploy
   ```

   Open `/admin/login` to authenticate. The public site works without an account.

## Continuous deployment

The GitHub Actions workflow deploys on pushes to `main`. Add repository Actions secrets named `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. The API token needs permission to deploy Workers and upload Worker assets. Create the D1 database, apply the schema, create the R2 bucket, configure the Worker secrets, and set the real D1 ID before the first deployment.

For local development, use `wrangler dev`. Configure local Worker secrets in `.dev.vars` (keep that file out of version control), use a local D1 database, and use the Cloudflare OAuth callback for the local callback URL if testing OAuth. Do not reuse production credentials in a local environment.

Run the built-in administrator authorization checks with `node --test tests/worker.test.mjs`.

## Publishing books

In the admin panel, upload one or more PDFs (40 MB maximum each). The browser extracts document title/author, text, page count, and a first-page cover with PDF.js. Workers AI generates a draft description from extracted text. Scanned PDFs with no extractable text need a manually entered description. Uploads remain unpublished until reviewed and published; only published book details, PDFs, and covers are served publicly. PDF responses support byte ranges for in-browser reading.

New comments require administrator approval. Likes are anonymous and stored once per book per visitor cookie. Views are counted when the reader page is opened; downloads are counted when a PDF download succeeds. Website and YouTube links must use HTTPS.

## Storage and security notes

- D1 is the shared source of truth for published books, categories, likes, comments, links, counters, and site settings.
- R2 object keys are generated server-side. Public file routes resolve only published books; upload, mutation, AI, moderation, and analytics APIs require an administrator session.
- OAuth checks GitHub's numeric user ID and verified account email on the backend. The OAuth client secret and session-signing key are Worker secrets.
- Back up D1 and R2 independently. Deleting a book removes its PDF, cover, likes, and comments.
- The workflow deploys to Cloudflare Workers rather than GitHub Pages because a static-only host cannot protect OAuth secrets or provide the shared database and PDF upload API.
