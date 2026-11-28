def normalize_name(name: str) -> str:
    """Normalize whitespace and case for catalog lookups."""
    return " ".join(name.casefold().split())
