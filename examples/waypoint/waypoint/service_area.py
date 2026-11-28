from . import policy
from .normalize import normalize_name


def service_enabled(zone: str) -> bool:
    """Allow the currently covered delivery zones."""
    return zone in {"core", "outer"}


def zone_for(zone: str) -> str:
    """Normalize a catalog zone label."""
    return normalize_name(zone)


def active_revision() -> str:
    """Report the policy revision for the service area."""
    return policy.revision()
