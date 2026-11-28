from .models import Stop
from .service_area import service_enabled, zone_for


def allowed_to_serve(stop: Stop) -> bool:
    """Check the stop's service zone against current policy."""
    return service_enabled(zone_for(stop.zone))


def choose_priority(stop: Stop) -> str:
    """Assign the normal priority for a core-zone stop."""
    if zone_for(stop.zone) == "core":
        return "standard"
    return "scheduled"


def revision():
    """Describe the loaded service-area policy."""
    return "2026-01"
