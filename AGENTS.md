# Brand Studio app: rules for AI coding tools

This folder is its own git repository, so a tool opened here may not see the workspace rules one folder up.
Before any design, post, Reel, cover or article work, read and follow `../AGENTS.md` (the NERDIT workspace rules).
If this file and `../AGENTS.md` ever differ, `../AGENTS.md` wins.

Owner rules that always apply here (details in `../AGENTS.md` and the fix list):

- **Designs:** start every post, Reel, story, carousel and article cover from a fresh Canva gallery template. Every post gets its own colour style, font feel and layout, one logo, and the footer with branches and website.
  - **Weekly series (owner, 2026-12-15):** a post with a `seriesId` uses its series' own approved Canva template from `brand-studio-plugin/brands/<brand>/series.json`, every week. One-off posts and covers keep the fresh-template rule.
  - **Reels first (owner rule books, 2026-12-15):** Future Vision, NERDIT and Shaurya Creation make Reels with one cover each; no carousels or feed posters. The rule books are in `brand-studio-plugin/skills/brand-playbook/` and `brand-studio-plugin/brands/<brand>/`. The checks are in `apps/cli-bridge/src/seriesKit.mjs`. Address and website are on a Reel's last frame only.
  - Canva not connected: the design job waits (`waiting_for_canva`) and does no work. Never make the design with another tool, and never make a design twice. When Canva connects, each waiting job runs once and its design is added to its post or article (fix 53).
- **Fixes before features:** build the fixes in `docs/superpowers/plans/2026-12-10-path-a-automation-fixes.md`, in the order at its top, before any new feature.
- **No cloud AI writing:** articles and posts are written only through the CLI Bridge or the plugin pack (fix 53).
- **PC hours:** no automatic PC work before 11:00 or after 20:00 IST (fix 55).
- **Owner approval:** never deploy, push or publish without the owner's explicit OK.
- **Data:** the Brand Studio app never reads NERDIT's Firestore.
- **Scheduler:** one scheduler job only; never add a new `onSchedule`.
