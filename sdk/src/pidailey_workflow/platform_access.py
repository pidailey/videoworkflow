"""Private, server-issued platform authority (separate from workflow access)."""
from .errors import AccessDeniedError, ProtocolError

CAPABILITIES = ("use_workspace", "view_technical", "manage_technical", "manage_admins")
ROLES = {"user", "admin", "owner"}


def projection(payload):
    """Old servers have neither field; never guess a platform role from Full."""
    if "platform_role" not in payload and "capabilities" not in payload:
        return {}
    role, caps = payload.get("platform_role"), payload.get("capabilities")
    if (not isinstance(caps, dict) or any(type(caps.get(k)) is not bool for k in CAPABILITIES)
            or role is not None and (not isinstance(role, str) or role not in ROLES)):
        raise ProtocolError("Invalid platform access response.")
    if ((not role or payload.get("status") != "approved" or payload.get("access") not in ("full", "read_only")) and any(caps[k] for k in CAPABILITIES)
            or not caps["use_workspace"] and (caps["view_technical"] or caps["manage_technical"] or caps["manage_admins"])
            or role not in ("owner", "admin") and (caps["view_technical"] or caps["manage_technical"])
            or role != "owner" and (caps["manage_admins"] or payload.get("can_admin_users") is True)):
        raise ProtocolError("Inconsistent platform access response.")
    return {"platform_role": role, "capabilities": {k: caps[k] for k in CAPABILITIES}}


def require(workspace, name):
    access = projection(workspace)
    if access.get("capabilities", {}).get(name) is not True:
        raise AccessDeniedError(workspace.get("status"), workspace.get("access"),
                                owner=name == "manage_admins", capability=name)


def require_monitor(workspace):
    # Preserve the existing, server-enforced Full-only monitor on older servers.
    # This cannot grant a new platform scope or any role-management right.
    if "platform_role" in workspace or "capabilities" in workspace:
        return require(workspace, "view_technical")
    if workspace.get("status") != "approved" or workspace.get("access") != "full":
        raise AccessDeniedError(workspace.get("status"), workspace.get("access"), full=True)
