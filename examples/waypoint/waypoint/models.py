from dataclasses import dataclass


@dataclass(frozen=True)
class Stop:
    """A delivery stop in the service catalog."""

    name: str
    x: float
    y: float
    zone: str


@dataclass(frozen=True)
class Route:
    """A delivery route and its planning estimates."""

    origin: Stop
    destination: Stop
    kilometers: float
    minutes: int
    priority: str

    def description(self) -> str:
        return f"{self.origin.name} → {self.destination.name}"


@dataclass(frozen=True)
class Depot(Stop):
    """A stop capable of dispatching vehicles."""

    capacity: int
