#!/usr/bin/env python3
"""Generate a single domain-aware menu for both independently deployed Workers."""
import argparse
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
VIEWS = ("dashboard","live","handoffs","assignments","recovery","quality","agents","review","analytics")
# Phase 1 removes duplicate Portal UI views; Console still has the prior menu.
# Canonical backend projections and CLI are deliberately independent of this list.
PORTAL_VIEWS = tuple(view for view in VIEWS if view not in {"live", "agents"})
# Domain-specific terms for dashboard, quality, review and analytics. The other
# labels deliberately match the shared workflow operations so users can find
# the same action in every domain.
TERMS = {
    "builder": ("Workflow builder", "Definition quality", "Workflow review", "Workflow analytics"),
    "software": ("Engineering dashboard", "Code quality", "Code review", "Delivery analytics"),
    "research": ("Research dashboard", "Evidence quality", "Findings review", "Research analytics"),
    "projects": ("Project dashboard", "Milestone quality", "Project review", "Project analytics"),
    "orchestration": ("Orchestration dashboard", "Task quality", "Execution review", "Task analytics"),
    "data-analysis": ("Analysis dashboard", "Data quality", "Analysis review", "Analysis analytics"),
    "security": ("Audit dashboard", "Audit quality", "Defensive review", "Audit analytics"),
    "knowledge": ("Knowledge dashboard", "Knowledge quality", "Knowledge review", "Knowledge analytics"),
    "design": ("Design dashboard", "Design quality", "Design review", "Design analytics"),
    "business-intelligence": ("Intelligence dashboard", "Metric quality", "Insight review", "Business analytics"),
    "marketing": ("Campaign dashboard", "Campaign quality", "Campaign review", "Campaign analytics"),
    "documents": ("Document dashboard", "Document quality", "Editorial review", "Document analytics"),
    "game-development": ("Game dashboard", "Game quality", "Game review", "Game analytics"),
    "support": ("Support dashboard", "Response quality", "Case review", "Support analytics"),
    "social-media": ("Content dashboard", "Content quality", "Content review", "Content analytics"),
    "audio": ("Audio dashboard", "Audio quality", "Audio review", "Audio analytics"),
    "education": ("Learning dashboard", "Learning quality", "Lesson review", "Learning analytics"),
    "seo": ("SEO dashboard", "SEO quality", "SEO review", "SEO analytics"),
    "localization": ("Localization dashboard", "Language quality", "Translation review", "Localization analytics"),
    "productivity": ("Productivity dashboard", "Task quality", "Progress review", "Productivity analytics"),
}


# Each framework gets a meaningful line-art identity. Each action combines its
# familiar operation glyph with a small domain mark to maintain recognition.
# Every path is static source code, never derived from labels or run data.
DOMAIN_PATHS = {
    "builder": 'M3 3h7v7H3zM14 3h7v7h-7zM8 14h8v7H8zM6.5 10v2h11v-2M12 12v2',
    "software": 'm8 6-6 6 6 6m8-12 6 6-6 6m-2-15-4 18',
    "research": 'M4 20h16M10 20v-3m-2 0a6 6 0 0 0 6-6M9 6l4-3 5 7-4 3zM6 14h8',
    "projects": 'M3 5h7l2 3h9v12H3zM7 13h10M7 16h7',
    "orchestration": 'M9 2h6v5H9zM2 12h6v5H2zM16 12h6v5h-6zM12 7v3M5 12v-2h14v2M5 17v4h14v-4',
    "data-analysis": 'M4 4h16v16H4zM4 9h16M9 4v16M13 16l3-5 3 3',
    "security": 'M12 3 4 6v6c0 5 8 9 8 9s8-4 8-9V6zM9 12l2 2 4-5',
    "knowledge": 'M12 6c-3-2-6-2-10-2v15c4-1 7-1 10 1 3-2 6-2 10-1V4c-4 0-7 0-10 2zM12 6v14',
    "design": 'M4 4h16v16H4zM4 9h16M9 9v11M13 13h4v4h-4z',
    "business-intelligence": 'M3 3v18h18M7 17v-4m5 4V8m5 9V4M5 6l4 4 5-5 5 2',
    "marketing": 'M3 10h5l12-6v16l-12-6H3zM6 14l2 6h4l-2-5M22 9v6',
    "documents": 'M6 3h9l4 4v14H6zM15 3v5h4M9 12h7M9 16h7',
    "game-development": 'M7 7h10a4 4 0 0 1 4 3l1 7c0 4-4 3-7-1H9c-3 4-7 5-7 1l1-7a4 4 0 0 1 4-3zM7 10v5m-2-2.5h4M16 12h.1m3 2h.1',
    "support": 'M4 12a8 8 0 0 1 16 0v5a4 4 0 0 1-4 4h-3M4 11H2v6h4v-6zM20 11h2v6h-4v-6z',
    "social-media": 'M3 4h18v13H10l-5 4v-4H3zM7 9h10M7 13h7',
    "audio": 'M3 12h2m2-6v12m3-15v18m4-15v12m3-8v4m4-2h1',
    "education": 'm2 9 10-5 10 5-10 5-10-5zM6 11v6c3 3 9 3 12 0v-6M22 9v8',
    "seo": 'M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM15 15l6 6M6 13l3-4 2 2 3-5',
    "localization": 'M3 5h10M8 3v2m-3 0c0 5 4 9 8 11M11 5c0 5-4 9-8 11M13 21l4-10 4 10m-7-3h6',
    "productivity": 'M7 4h13v17H4V7zm-3 3h3V4M8 11l2 2 4-4M8 17h8',
}
ACTION_PATHS = {
    "live": "M2 12h4l3-7 4 14 3-7h6",
    "handoffs": "M3 7h17m-4-4 4 4-4 4M21 17H4m4-4-4 4 4 4",
    "assignments": "M8 3h8v4H8zM8 5H5v16h14V5h-3M8 12h8M8 16h8",
    "recovery": "M3 11a9 9 0 1 1 3 7M3 4v7h7M12 8v4l3 2",
    "quality": "M12 3 4 6v6c0 5 8 9 8 9s8-4 8-9V6zM8 12l3 3 5-6",
    "agents": "M4 7h16v12H4zM12 3v4M8 11h.01M16 11h.01M8 16h8",
    "review": "M4 4h11v16H4zM7 8h5M7 12h5M16 13a4 4 0 1 0 0 8 4 4 0 0 0 0-8zm3 7 3 3",
    "analytics": "M3 4v16h18M7 16v-4m5 4V8m5 8V5",
}
SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'
def icon(domain, view):
    domain_path = DOMAIN_PATHS[domain]
    if view == "dashboard":
        return SVG + '<path d="' + domain_path + '"/></svg>'
    # Nonoverlapping regions: main 15.5px action, 9px domain mark.
    return (SVG + '<g transform="scale(.64)"><path d="' + ACTION_PATHS[view] +
            '"/></g><g transform="translate(14 14) scale(.38)" stroke-width="2.3"><path d="' +
            domain_path + '"/></g></svg>')


def generate(worker):
    views = PORTAL_VIEWS if worker == "portal" else VIEWS
    entries = json.loads((ROOT / "pipelines" / "catalog.json").read_text())["pipelines"]
    labels = {entry["id"]: entry["label"] for entry in entries}
    if set(labels) != set(TERMS) or set(labels) != set(DOMAIN_PATHS) or set(ACTION_PATHS) != set(VIEWS)-{"dashboard"}:
        raise ValueError("Menu domains must exactly match the catalog.")
    menus = {}
    for domain in labels:
        dashboard, quality, review, analytics = TERMS[domain]
        menus[domain] = [dict(id=id, label=label) for id, label in zip(VIEWS, (dashboard,"Live","Handoffs","Assignments","Recovery",quality,"Agents",review,analytics)) if id in views]
    icons = {domain: {view: icon(domain, view) for view in views} for domain in labels}
    header = "// Generated by scripts/generate-pipeline-navigation.py. Do not edit.\n"
    return header + "".join(f"export const {name} = {json.dumps(value,ensure_ascii=False,separators=(',',':'))};\n" for name,value in (("pipelineViews", views), ("pipelineLabels", labels), ("pipelineNavigation", menus), ("pipelineIcons", icons)))

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    for worker in ("console", "portal"):
        output = generate(worker)
        path = ROOT / worker / "worker" / "pipeline-navigation.js"
        if args.check:
            if not path.is_file() or path.read_text() != output:
                raise SystemExit(f"Stale navigation projection: {path.relative_to(ROOT)}")
        else:
            path.write_text(output)
if __name__ == "__main__":
    main()
