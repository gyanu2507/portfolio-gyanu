# Gyanu Mayank

[Personal portfolio](https://portfolio-gyanu.vercel.app/) featuring agent evaluation, applied AI engineering and open-source work.

The grader comparison uses the [published test results](https://github.com/gyanu2507/agent-eval-suite#readme). The projects, selected fixes and contact links are static HTML. Expanding the recent contributions list loads public merged pull requests through Vercel's cached `/api/prs` endpoint, with a direct GitHub fallback.

Open `index.html` or serve the folder with `python3 -m http.server`. No build step is required. The Vercel endpoint optionally reads a server-side `GITHUB_TOKEN` for rate limits.
