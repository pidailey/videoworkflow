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
    "design": "UI/UX Design",
    "marketing": "Marketing Campaigns",
    "documents": "Document Generation",
    "game-development": "Game Development",
    "support": "Customer Support",
    "audio": "Audio Production",
    "education": "Education",
    "e-commerce": "Shopify",
}
WORKFLOW_MODULES = {key: label for key, label in MODULES.items() if key != "e-commerce"}
CATEGORIES = {"workflow": "Workflow", "e-commerce": "E-commerce"}
if set(MODULES) != set(ALIASES):
    raise RuntimeError("CLI modules and starter aliases differ")

VIDEO = {
    "create": ("native-create", "RUN FORMAT TOPIC BRIEF [--route topic|reference] [--reference URL] [--minutes N] [--direction original|default] [--effort low|medium|high | --saved-style STYLE_ID] --public-safe", "Create a verified native run"),
    "visual-styles": ("visual-styles", "", "List saved visual styles"),
    "save-style": ("save-visual-style", "RUN NAME", "Save verified reference style"),
    "delete": ("run-delete", "RUN", "Delete your own verified run"),
    "repair-drive": ("run-repair-drive", "RUN [--creation-instance ID]", "Repair managed storage for a committed run"),
    "repair-list": ("run-repair-list", "", "List pending storage repairs for your runs"),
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
    "repair-drive": ("run-repair-drive", "RUN [--creation-instance ID]", "Repair managed storage for a committed run"),
    "repair-list": ("run-repair-list", "", "List pending storage repairs for your runs"),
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

def category_list():
    return ("Available modules:\n" +
            "\n".join(f"  {key:<15} {label}" for key, label in CATEGORIES.items()) +
            "\n\nUse pidailey module NAME to explore a module.")


def category_help(category):
    if category == "workflow":
        return ("Workflow\n\nFrameworks:\n" +
                "\n".join(f"  {key:<24} {label}" for key, label in WORKFLOW_MODULES.items()) +
                "\n\nUse pidailey module workflow FRAMEWORK to inspect commands.")
    return ("E-commerce\n\n  shopify    Shopify\n"
            "\nUse pidailey module e-commerce shopify to inspect commands."
            "\nShopify workflow planning; no direct store actions.")


def command_prefix(module):
    if module == "e-commerce":
        return ["module", "e-commerce", "shopify"]
    if module == "account":
        return ["account"]
    return ["module", "workflow", module]


def top_help():
    return ("Pidailey Workflow\n\n" + category_list() +
            "\n\nGeneral: pidailey login | readiness | logout | account | help\n"
            "pidailey resources | version\n"
            "Private file transfers: pidailey handoff-put --help | pidailey handoff-get --help\n"
            "Operational commands require a registered email, verification code and current access.\n"
            "Help is local; it does not access runs or dispatch agents.\n"
            "Run pidailey in a terminal for the guided menu.")


def module_help(module, prefix=None):
    prefix = prefix or ["account" if module == "account" else module]
    table=VIDEO if module=="video" else ACCOUNT if module=="account" else UNIVERSAL
    label="Shared account and resources" if module=="account" else MODULES[module]+" Framework"
    out=[label,"","Commands:"]
    for name,(_,args,_) in table.items():
        if module=="builder" and name=="create":
            args += " [--definition-json JSON]"
        syntax="pidailey "+" ".join(prefix)+" "+name+(" "+args if args else "")
        out.append(f"  {syntax}")
    out.extend(("","A registered email, verification code and current access are required for operations.",
                "Workflow changes require Full access, explicit confirmation and reviewed revisions. Account administration is sole-owner only. Create/delete require verified account; delete is creator-only. No automatic dispatch."))
    if module=="account":
        out.append("Registered accounts onboard automatically. Restore is only for revoked accounts.")
    if module=="e-commerce":
        out.append("Shopify planning and reviewed workflow runs; no direct storefront, order, or payment operations.")
    return "\n".join(out)

def route(parts):
    """Return None for a legacy command, or (mode, value) for a scoped request."""
    prefix=None
    if parts and parts[0].lower() == "module":
        rest=parts[1:]
        if not rest or rest in (["list"],["help"],["-h"],["--help"]):
            return "help",category_list()
        category=_normalized(rest[0])
        if category not in ("workflow","e commerce","ecommerce"):
            return "error","Unknown module. Use pidailey module list."
        category="workflow" if category=="workflow" else "e-commerce"
        rest=rest[1:]
        if not rest or rest in (["list"],["help"],["-h"],["--help"]):
            return "help",category_help(category)
        if category=="e-commerce":
            if _normalized(rest[0])!="shopify":
                return "error","Unknown E-commerce feature. Use pidailey module e-commerce."
            module,count="e-commerce",1
        else:
            module,count=_match(rest)
            if module not in WORKFLOW_MODULES:
                return "error","Unknown workflow. Use pidailey module workflow."
        rest=rest[count:]
        prefix=command_prefix(module)
    else:
        module,count=_match(parts)
        if not module:
            return None
        if module=="e-commerce":
            return "error","Use pidailey module e-commerce shopify."
        rest=parts[count:]
        prefix=[module]
    syntax="pidailey "+" ".join(prefix)
    if not rest or rest in (["help"],["-h"],["--help"]):
        return "help",module_help(module,prefix)
    name=rest[0]
    if module=="account" and name=="approve-user":
        name="restore"  # Private compatibility alias; backend restricts restoration to revoked accounts.
    table=VIDEO if module=="video" else ACCOUNT if module=="account" else UNIVERSAL
    if name not in table:
        return "error",f"Unknown {module} command. Use {syntax} help."
    cmd,_,_=table[name]
    args=rest[1:]
    if cmd in INTERNAL_READS:
        if args in (["-h"],["--help"]):
            return "help",module_help(module,prefix)
        if args:
            return "error",f"{syntax} {name} takes no arguments."
        return "namespace",argparse.Namespace(command=cmd,pipeline=module)
    if module in ("video","account"):
        return "legacy",[cmd,*([module] if cmd in ("run-delete","run-repair-drive","run-repair-list") else []),*args]
    if module!="builder" and any(a=="--definition-json" or a.startswith("--definition-json=") for a in args):
        return "error","Custom workflow definitions are only available in Builder."
    if name in VIEWS:
        # This command has exactly one run argument. Do not allow a caller to
        # append an alternate view or alternate pipeline ID.
        if args in (["-h"],["--help"]):
            return "help",module_help(module,prefix)
        if len(args)!=1 or args[0].startswith("-"):
            return "error",f"Use {syntax} {name} RUN."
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
