"""Resolve the authorized GitHub repository by immutable identity, not its name."""
import json
from urllib.request import Request, urlopen

REPOSITORY_ID = 1510420184
OWNER_ID = 316597086
NAMES = {"pidailey/videoworkflow", "pidailey/workflow"}
METADATA_URL = f"https://api.github.com/repositories/{REPOSITORY_ID}"


def canonical_repo_name(*, opener=urlopen):
    request = Request(METADATA_URL, headers={
        "Accept": "application/vnd.github+json",
        "User-Agent": "Pidailey-canonical-repository",
    })
    try:
        with opener(request, timeout=10) as response:
            if response.geturl() != METADATA_URL:
                raise ValueError("Unexpected repository identity endpoint")
            raw = response.read(131073)
        if len(raw) > 131072:
            raise ValueError("Oversized repository identity response")
        data = json.loads(raw)
        owner = data["owner"]
        name = data["full_name"]
        if (type(data["id"]) is not int or data["id"] != REPOSITORY_ID
                or type(owner["id"]) is not int or owner["id"] != OWNER_ID
                or owner["login"] != "pidailey" or name not in NAMES):
            raise ValueError("Repository identity mismatch")
        return name
    except (OSError, ValueError, KeyError, TypeError) as exc:
        raise ValueError("Cannot verify authorized GitHub repository identity") from exc


def canonical_repo_url(*, opener=urlopen):
    return "https://github.com/" + canonical_repo_name(opener=opener) + ".git"
