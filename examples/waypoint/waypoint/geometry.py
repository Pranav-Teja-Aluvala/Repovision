from math import hypot

from .models import Stop
from .settings import average_speed


def distance_between(start: Stop, end: Stop) -> float:
    """Compute planar distance between two stops."""
    return hypot(start.x - end.x, start.y - end.y)


def estimate_minutes(kilometers: float) -> int:
    """Convert distance to estimated journey time."""
    return max(1, round(60 * kilometers / average_speed()))
