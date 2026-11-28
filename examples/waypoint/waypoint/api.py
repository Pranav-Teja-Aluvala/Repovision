from fastapi import FastAPI

from .routing import plan_route
from .catalog import list_stops
from .metrics import record_request

app = FastAPI(title="Waypoint")


@app.get("/health")
def health():
    """Report API availability."""
    return {"status": "ok"}


@app.get("/stops")
def stops():
    """List the stops available to the route planner."""
    return list_stops()


@app.post("/routes")
def create_route(origin: str, destination: str):
    """Plan and score a delivery route."""
    record_request("route")
    return plan_route(origin, destination)
