"""Resolve explicit natural-language starter names without execution or access."""
import re
ALIASES = {
    "video": ("video", "video production", "video workflow"),
    "builder": ("builder", "universal workflow builder", "custom workflow", "workflow builder"),
    "software": ("software", "software engineering", "coding", "development"),
    "research": ("research", "deep research", "fact checking"),
    "projects": ("projects", "project", "project management"),
    "orchestration": ("orchestration", "agent orchestration"),
    "data-analysis": ("data analysis", "data analytics"),
    "security": ("security", "defensive security", "defensive security audit", "security audit"),
    "knowledge": ("knowledge", "knowledge management"),
    "design": ("design", "ui ux", "ui ux design", "ui design", "ux design"),
    "business-intelligence": ("business intelligence", "bi"),
    "marketing": ("marketing", "marketing campaigns", "marketing campaign"),
    "documents": ("documents", "document", "document generation"),
    "game-development": ("game development", "game", "gaming"),
    "support": ("support", "customer support"),
    "social-media": ("social media",),
    "audio": ("audio", "audio production", "music", "music production"),
    "education": ("education", "educational", "learning", "education pipeline"),
    "seo": ("seo", "seo optimization"),
    "localization": ("localization", "translation", "translation and localization"),
    "productivity": ("productivity", "personal productivity"),
}

def _normalize(value):
    if not isinstance(value, str) or not value.strip() or len(value) > 200 or not re.fullmatch(r"[a-zA-Z0-9\s/_&-]+[.!?]?",value.strip()):
        raise ValueError("Use a specific workflow name or explicit start request.")
    return " ".join(re.sub(r"[/_-]", " ", value.lower().strip().rstrip(".!?")).replace("&","and").split())

_LOOKUP={}
for _id,_aliases in ALIASES.items():
    for _name in (_id,*_aliases):
        _key=_normalize(_name)
        if _key in _LOOKUP and _LOOKUP[_key]!=_id:
            raise RuntimeError("Ambiguous workflow alias")
        _LOOKUP[_key]=_id

def resolve_pipeline(request):
    """Resolve a single exact name; never create a run or dispatch an agent."""
    text=_normalize(request)
    text=re.sub(r"^(?:please )?(?:start|open|select|create) (?:a |an |the )?", "",text)
    # First preserve aliases such as "workflow builder", then strip one suffix.
    pipeline=_LOOKUP.get(text) or _LOOKUP.get(re.sub(r" (?:workflow|pipeline)$","",text))
    if not pipeline:
        raise ValueError("Unknown or ambiguous workflow; choose one of the 21 explicit names.")
    return {"pipeline":pipeline,"route":"native-video" if pipeline=="video" else "universal",
            "creation_authorized":False,"execution_authorized":False}
