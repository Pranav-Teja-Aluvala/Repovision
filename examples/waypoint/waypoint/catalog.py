from .models import Depot, Stop
from .normalize import normalize_name


def list_stops() -> list[Stop]:
    """Provide the current in-memory stop catalog."""
    return [
        Depot("North Depot", 0, 0, "core", 25),
        Stop("Central Market", 3, 4, "core"),
        Stop("East Terminal", 8, 2, "outer"),
    ]


def find_stop(name: str) -> Stop:
    """Find a stop using its normalized display name."""
    key = normalize_name(name)
    for stop in list_stops():
        if normalize_name(stop.name) == key:
            return stop
    raise LookupError(name)
