# Gyanu Mayank

[Personal portfolio](https://portfolio-gyanu.vercel.app/) featuring applied AI engineering, backend systems and open-source work.

The projects, selected fixes and contact links are static HTML. Expanding the recent contributions list loads public merged pull requests through Vercel's cached `/api/prs` endpoint, with a direct GitHub fallback.

Open `index.html` or serve the folder with `python3 -m http.server`. No build step is required. The Vercel endpoint optionally reads a server-side `GITHUB_TOKEN` for rate limits.
