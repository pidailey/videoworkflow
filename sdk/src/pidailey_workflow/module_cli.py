"""Strict CLI framework routing. Namespace selection never implies execution."""
import argparse
from .pipeline_resolver import ALIASES
from .pipeline_tools import VIEWS

MODULES = {
    "video": "Video",
    "builder": "Universal Workflow Builder",
    "software": "Software Engineering",
    "research": "Deep Research",
    "projects": "Project Management",
    "orchestration": "Agent Orchestration",
    "data-analysis": "Data Analysis",
    "security": "Defensive Security Audit",
    "knowledge": "Knowledge Management",
    "design": "UI/UX Design",
    "business-intelligence": "Business Intelligence",
    "marketing": "Marketing Campaigns",
    "documents": "Document Generation",
    "game-development": "Game Development",
    "support": "Customer Support",
    "social-media": "Social Media",
    "audio": "Audio Production",
    "education": "Education",
    "seo": "SEO Optimization",
    "localization": "Translation & Localization",
    "productivity": "Personal Productivity",
}
if set(MODULES) != set(ALIASES):
    raise RuntimeError("CLI modules and starter aliases differ")

VIDEO = {
    "create": ("native-create", "RUN FORMAT TOPIC BRIEF [--route topic|reference] [--reference URL] [--minutes N] [--direction original|default] --public-safe", "Create a verified native run"),
    "delete": ("run-delete", "RUN", "Delete your own verified run"),
    "repair-drive": ("run-repair-drive", "RUN [--creation-instance ID]", "Repair a previously committed managed Drive operation"),
    "repair-list": ("run-repair-list", "", "List pending creator-owned Drive operations"),
    "list-runs": ("list-runs", "", "List native Video runs"),
    "run": ("run", "RUN", "Inspect native Video run"),
    "status": ("status", "RUN", "Show run status"),
    "assignments": ("assignments", "[RUN]", "Show Video assignments"),
    "plan": ("plan", "RUN", "Read reviewed assignment plan"),
    "draft": ("draft", "FORMAT [--route topic|reference]", "Create/refresh versioned private draft (Short v7, Video v8, Clip v9)"),
    "assign": ("assign", "RUN STEP AGENT PLAN_REV SOURCE_REV [--source-review SOURCE_REVIEW]", "Save reviewed private choice"),
    "assign-live": ("assign-live", "RUN STEP AGENT SOURCE_REV SOURCE_REVIEW", "Record one confirmed canonical assignment; no dispatch"),
}
UNIVERSAL = {
    "list-runs": ("pipeline-module-list", "", "List only this framework's runs"),
    "definition": ("pipeline-module-definition", "", "Read this framework's stage definition"),
    "run": ("pipeline-run", "RUN", "Inspect a run"),
    "status": ("pipeline-run", "RUN", "Inspect a run"),
    "view": ("pipeline-view", "RUN VIEW", "Read verified scoped view"),
    "report": ("pipeline-report", "RUN STEP", "Read hash-verified completion report"),
    "create": ("pipeline-create", "RUN OBJECTIVE INPUTS_JSON --public-safe", "Create confirmed public-safe manual run"),
    "delete": ("run-delete", "RUN", "Delete your own verified run"),
    "repair-drive": ("run-repair-drive", "RUN [--creation-instance ID]", "Repair a previously committed managed Drive operation"),
    "repair-list": ("run-repair-list", "", "List pending creator-owned Drive operations"),
    "assign": ("pipeline-assign", "RUN REVISION CHANGES_JSON", "Commit reviewed assignment batch"),
    "claim": ("pipeline-claim", "RUN REVISION STEP AGENT", "Record actual manual claim"),
    "complete": ("pipeline-complete", "RUN REVISION STEP AGENT REPORT --public-safe", "Record actual public-safe completion"),
    "approve": ("pipeline-approve", "RUN REVISION STEP QUOTE --public-safe", "Record explicit public-safe approval"),
    "release": ("pipeline-release", "RUN REVISION STEP AGENT", "Release claim; clear approval and retain assignment"),
}
for _view in sorted(VIEWS):
    UNIVERSAL[_view]=("pipeline-view", "RUN", "Read verified "+_view+" projection")
ACCOUNT = {
    "workspace": ("workspace", "", "Show approved workspace and Video run summaries"),
    "resources": ("resources", "", "Show shared safe resource usage (Full)"),
    "users": ("users", "[all] [CURSOR]", "List portal accounts (Workflow owner)"),
    "restore": ("restore-user", "ACCOUNT_ID REVISION ROLE", "Restore revoked account (Workflow owner; confirmed)"),
    "set-user-access": ("set-user-access", "ACCOUNT_ID REVISION ROLE", "Change account access (Workflow owner; confirmed)"),
    "revoke-user": ("revoke-user", "ACCOUNT_ID REVISION", "Revoke account and its sessions (Workflow owner; confirmed)"),
}
INTERNAL_READS=frozenset(("pipeline-module-list","pipeline-module-definition"))

def _normalized(value):
    return " ".join(value.lower().replace("-"," ").replace("_"," ").replace("/"," ").replace("&","and").split())

# Explicit aliases only, never substring/fuzzy resolution.
NAMES={}
for _id,_names in ALIASES.items():
    for _name in (_id,*_names):
        _name=_normalized(_name)
        for variant in (_name,_name+" framework"):
            if variant in NAMES and NAMES[variant]!=_id:
                raise RuntimeError("Ambiguous CLI framework alias")
            NAMES[variant]=_id
NAMES["account"]="account"

def _match(parts):
    # Stop at known option boundaries and prefer the longest explicit name.
    for n in range(min(5,len(parts)),0,-1):
        if any(x.startswith("-") for x in parts[:n]):
            continue
        key=_normalized(" ".join(parts[:n]))
        if key in NAMES:
            return NAMES[key],n
    return None,0

def top_help():
    return ("Pidailey Workflow\n\nAvailable modules (21 frameworks):\n" +
            "\n".join(f"  {id:<24} {label}" for id,label in MODULES.items()) +
            "\n\nUse pidailey MODULE or pidailey MODULE help for its commands.\n"
            "General: pidailey login | readiness | logout | account | help\n"
            "Operational commands require a registered auth token, email verification and current access.\n"
            "Help is local; it does not access runs or dispatch agents.\n"
            "Tip: run pidailey in a terminal for the guided menu, or pidailey version to see the installed version.\n"
            "Examples:\n  pidailey video\n  pidailey education help\n  pidailey audio\n")

def module_help(module):
    table=VIDEO if module=="video" else ACCOUNT if module=="account" else UNIVERSAL
    label="Shared account and resources" if module=="account" else MODULES[module]+" Framework"
    out=[label,"","Commands:"]
    for name,(_,args,_) in table.items():
        if module=="builder" and name=="create":
            args += " [--definition-json JSON]"
        syntax="pidailey "+module+" "+name+(" "+args if args else "")
        out.append(f"  {syntax}")
    out.extend(("","A registered auth token, email verification and current access are required for operations.",
                "Workflow changes require Full access, explicit confirmation and reviewed revisions. Account administration is sole-owner only. Create/delete require verified account; delete is creator-only. No automatic dispatch."))
    if module=="account":
        out.append("Registered accounts onboard automatically. Restore is only for revoked accounts.")
    return "\n".join(out)

def route(parts):
    """Return None for a legacy command, or (mode, value) for a scoped request."""
    module,count=_match(parts)
    if not module:
        return None
    rest=parts[count:]
    if not rest or rest in (["help"],["-h"],["--help"]):
        return "help",module_help(module)
    name=rest[0]
    if module=="account" and name=="approve-user":
        name="restore"  # Private compatibility alias; backend restricts restoration to revoked accounts.
    table=VIDEO if module=="video" else ACCOUNT if module=="account" else UNIVERSAL
    if name not in table:
        return "error",f"Unknown {module} command. Use pidailey {module} help."
    cmd,_,_=table[name]
    args=rest[1:]
    if cmd in INTERNAL_READS:
        if args in (["-h"],["--help"]):
            return "help",module_help(module)
        if args:
            return "error",f"{module} {name} takes no arguments."
        return "namespace",argparse.Namespace(command=cmd,pipeline=module)
    if module in ("video","account"):
        return "legacy",[cmd,*([module] if cmd in ("run-delete","run-repair-drive","run-repair-list") else []),*args]
    if module!="builder" and any(a=="--definition-json" or a.startswith("--definition-json=") for a in args):
        return "error","Custom workflow definitions are only available in Builder."
    if name in VIEWS:
        # This command has exactly one run argument. Do not allow a caller to
        # append an alternate view or alternate pipeline ID.
        if args in (["-h"],["--help"]):
            return "help",module_help(module)
        if len(args)!=1 or args[0].startswith("-"):
            return "error",f"Use pidailey {module} {name} RUN."
        return "legacy",[cmd,module,args[0],name]
    return "legacy",[cmd,module,*args]

def scoped_catalog(client,command,pipeline):
    """Project only the selected domain; authenticated client validates source."""
    data=client.pipelines()
    if command=="pipeline-module-list":
        return {"pipeline":pipeline,"runs":[row for row in data["runs"] if row["pipeline"]==pipeline],"source_head":data["source_head"]}
    definition=next((d for d in data["catalog"]["pipelines"] if d["id"]==pipeline),None)
    if definition is None:
        raise ValueError("Requested framework definition is unavailable.")
    return {"pipeline":pipeline,"definition":definition,"source_head":data["source_head"]}
