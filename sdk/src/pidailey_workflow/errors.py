"""Exceptions that never contain response bodies, credentials or tokens."""

class WorkflowError(Exception):
    """Base class for SDK request errors."""


class TransportError(WorkflowError):
    """A connection, timeout or response read failed."""


class RequestTimeoutError(TransportError):
    """The portal did not respond before the network timeout."""


class ProtocolError(WorkflowError):
    """The server returned an unexpected response."""


class HTTPStatusError(WorkflowError):
    """The server rejected the request."""

    def __init__(self, status):
        self.status = status
        super().__init__(f"Workflow request failed (HTTP {status}).")


class AuthenticationError(HTTPStatusError):
    """The session is absent, expired or no longer authorized."""


class InvalidCredentialsError(HTTPStatusError):
    """The server rejected an unavailable account without exposing its status."""

    def __init__(self, status):
        self.code = "INVALID_CREDENTIALS"
        super().__init__(status)


class InvalidVerificationCodeError(HTTPStatusError):
    """The server rejected an invalid or expired verification code."""


class RateLimitError(HTTPStatusError):
    """The server limited requests; do not retry automatically."""

    def __init__(self, status, retry_after=None):
        self.retry_after = retry_after
        super().__init__(status)


class AccessDeniedError(WorkflowError):
    """The current owner-assigned access does not permit the requested operation."""

    def __init__(self, status, access, *, full=False, owner=False, capability=None):
        self.status = status
        self.access = access
        self.full_required = full
        self.owner_required = owner
        self.capability = capability
        if status == "pending":
            message = "Account is not active."
        elif access == "none":
            message = "The owner has not granted operational access."
        elif owner:
            message = "Verified Workflow owner authority is required."
        elif capability:
            message = ("An Admin or Owner account is required." if capability in ("view_technical", "manage_technical")
                       else "This action is not available for your account.")
        else:
            message = "Full access is required."
        super().__init__(message)
