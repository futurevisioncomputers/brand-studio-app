"""Bridge wrapper calling NERDIT social-craft helpers (hookscore, fold, humanize) on Brand Studio drafts."""
import json
import sys
from pathlib import Path

CRAFT_SCRIPTS = (
    Path(__file__).resolve().parents[4]
    / "nerdit-plugin-json-generator"
    / "skills"
    / "nerdit-social-craft"
    / "scripts"
)


def main() -> int:
    try:
        raw = sys.stdin.read()
        payload = json.loads(raw) if raw.strip() else {}
    except Exception as exc:
        print(json.dumps({"ok": False, "error": f"Invalid JSON stdin: {exc}"}))
        return 0

    if not CRAFT_SCRIPTS.is_dir():
        print(json.dumps({"ok": True, "skipped": True, "reason": "nerdit-social-craft scripts not found", "results": []}))
        return 0

    sys.path.insert(0, str(CRAFT_SCRIPTS))
    try:
        from fold import fold_errors
        from hookscore import PASS_MARK, classify, hook_errors, score_hook
        from humanize import slop_errors
    except Exception as exc:
        print(json.dumps({"ok": True, "skipped": True, "reason": f"import error: {exc}", "results": []}))
        return 0

    posts = payload.get("posts") or []
    results = []
    min_score = 100.0
    total_issues = 0

    for idx, p in enumerate(posts):
        ig = str(p.get("instagramCaption") or "")
        fb = str(p.get("facebookText") or "")
        li = str(p.get("linkedinText") or "")
        first_line = ig.splitlines()[0].strip() if ig.strip() else str(p.get("title") or "")
        scored = score_hook(first_line)
        h_score = float(scored.get("score") or 0.0)
        h_formula = classify(first_line)

        issues = []
        if first_line:
            issues.extend(hook_errors(first_line, f"Post #{idx + 1} hook"))
        if ig.strip():
            issues.extend(fold_errors(ig, "instagram", f"Post #{idx + 1} IG"))
            issues.extend(slop_errors(ig, f"Post #{idx + 1} IG"))
        if li.strip():
            issues.extend(fold_errors(li, "linkedin", f"Post #{idx + 1} LI"))
            issues.extend(slop_errors(li, f"Post #{idx + 1} LI"))
        if fb.strip():
            issues.extend(slop_errors(fb, f"Post #{idx + 1} FB"))

        min_score = min(min_score, round(h_score, 1))
        total_issues += len(issues)
        results.append(
            {
                "index": idx,
                "hook": first_line,
                "hookScore": round(h_score, 1),
                "hookFormula": h_formula,
                "hookPass": h_score >= PASS_MARK,
                "issues": issues,
            }
        )

    article_md = str(payload.get("articleMarkdown") or "")
    article_issues = slop_errors(article_md, "Article") if article_md.strip() else []
    total_issues += len(article_issues)

    print(
        json.dumps(
            {
                "ok": True,
                "skipped": False,
                "results": results,
                "articleIssues": article_issues,
                "summary": {
                    "minHookScore": round(min_score, 1) if results else None,
                    "totalIssues": total_issues,
                    "passed": total_issues == 0 and (not results or min_score >= PASS_MARK),
                },
            }
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
