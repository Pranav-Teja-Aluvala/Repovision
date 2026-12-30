# Trace a Waypoint request

**Where does a route request go, and what rejects an unsupported destination?**

1. [Open the POST handler](../examples/waypoint/waypoint/api.py#L23-L27). It records the request and passes the origin and destination to the planner.
2. [Follow the call to plan_route](../examples/waypoint/waypoint/routing.py#L7-L13). The planner resolves both stops before checking whether it can serve the destination.
3. [Inspect the rejection](../examples/waypoint/waypoint/routing.py#L11-L12). An unsupported destination raises a ValueError before distance or ETA is calculated.
4. [Follow the successful path](../examples/waypoint/waypoint/routing.py#L16-L19). The result combines distance, estimated minutes, and priority.

[Open Repovision locally](../README.md#try-it-locally) to trace other paths in the interactive graph.
