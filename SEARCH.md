# Search and AI visibility

Use the canonical property `https://www.keyframe.it.com/` in [Google Search Console](https://search.google.com/search-console/) and [Bing Webmaster Tools](https://www.bing.com/webmasters/). Submit [the sitemap](https://www.keyframe.it.com/sitemap.xml) once in each verified account. The build checks that each public page is canonical, has connected JSON-LD and a unique preview, and appears in both AI text files.

## Compare two periods

1. In Google Search Console, export Performance → Search results → Pages. In Bing, export Search Performance by page. Use the same 28 complete days for each and save each Pages CSV separately. Repeat for the preceding period.
2. In Bing [AI Performance](https://blogs.bing.com/webmaster/2026/2/Introducing-AI-Performance-in-Bing-Webmaster-Tools-Public-Preview/), review citations and grounding queries. Use a cited-page export if available, or save page counts in a CSV with columns `URL,Citations`. Citations measure references in supported AI responses. Track clicks separately.
3. Keep files outside the repository or under ignored `release/private/`. Run `npm run search:report -- release/private/google.csv release/private/bing.csv release/private/citations.csv`. Each file is optional. Use English column headers. The report runs locally and prints separate tables, scoped to the public sitemap. Missing pages may simply have no reported data.
4. Check the new converter pages, gallery and /pixelforge first. For pages with growing impressions but low clicks, inspect top queries and compare the title with the task on the page. Use URL inspection if a new page never appears.

## IndexNow

After Vercel reports a successful Production deployment of the current main commit, the GitHub workflow compares it with the preceding successful deployment and submits changed public URLs. Check the workflow logs for acceptance. To preview a range locally, run `npm run ping-indexnow -- --dry-run --base=<previous full SHA>`. Without a base the manual command targets the entire public sitemap. Submission does not guarantee indexing.
