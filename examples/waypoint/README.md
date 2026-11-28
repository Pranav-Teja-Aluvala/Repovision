# Waypoint

Waypoint is a small Python service for planning delivery routes. Give it a starting point and destination, and it checks the service area before returning a route with a distance, estimated travel time, and delivery priority.

The API exposes the available stops and accepts new route requests. Start with the `create_route` handler and follow it into `plan_route` to see how a request becomes a route.

## Run locally

From this sample folder, install the server dependencies and start Waypoint.

```sh
python -m pip install fastapi uvicorn
python -m uvicorn waypoint.api:app --reload
```

Open the API’s `/docs` page to try `GET /stops` and `POST /routes`.