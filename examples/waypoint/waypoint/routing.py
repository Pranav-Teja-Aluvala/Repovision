from .catalog import find_stop
from .geometry import distance_between, estimate_minutes
from .models import Route, Stop
from .policy import allowed_to_serve, choose_priority


def plan_route(origin: str, destination: str) -> Route:
    """Resolve both stops, check service eligibility, and build a scored route."""
    start = find_stop(origin)
    end = find_stop(destination)
    if not allowed_to_serve(end):
        raise ValueError("Destination is outside the service area.")
    return build_route(start, end)


def build_route(start: Stop, end: Stop) -> Route:
    """Calculate distance, ETA, and priority for one route."""
    distance = distance_between(start, end)
    return Route(start, end, distance, estimate_minutes(distance), choose_priority(end))


def compare_routes(first: Route, second: Route) -> Route:
    """Prefer the lower estimated duration."""
    if first.minutes <= second.minutes:
        return first
    return second
