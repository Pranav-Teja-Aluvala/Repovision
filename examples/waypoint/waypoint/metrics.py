from collections import Counter

_request_count = Counter()


def record_request(category: str) -> None:
    """Count an API request by category."""
    _request_count[category] += 1


def request_count(category: str) -> int:
    """Return the current category count."""
    return _request_count[category]
