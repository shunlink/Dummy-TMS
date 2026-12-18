# HERE API usage, cost, and caching plan (TMS live tracking)

This document explains **which HERE products TMS uses**, **when they are called today**, **estimated call volume**, **how to reduce cost**, and **tradeoffs** for each change. It is written for engineers and ops planning map/tracking spend.

**Scope:** TMS with `MAPS_PROVIDER=here`, interactive map on trip live tracking (dashboard, client portal, vendor portal).

**Keys in `.env`:**

| Variable | Used for |
|----------|----------|
| `HERE_API_KEY` | Server: **Routing**, **forward geocode**, **reverse geocode** |
| `NEXT_PUBLIC_HERE_API_KEY` | Browser: **Map (JS + tiles)** |
| `HERE_ROUTING_TRANSPORT_MODE` | Optional; default `truck` (falls back to `car` if truck routing fails) |

---

## 1. HERE products we use (plain English)

TMS does **not** call a separate “ETA API.” ETA is **computed in TMS** as `now + driving duration` from **Routing**.

| # | HERE product | What it does for us | Where in code |
|---|----------------|---------------------|---------------|
| 1 | **Maps (JS + vector tiles)** | Shows the map, markers (truck, pickup, drop), draws route lines from data TMS already fetched | Browser: `src/components/maps/here-trip-map.tsx` |
| 2 | **Routing v8** (`router.hereapi.com/v8/routes`) | Truck/car driving route between two points → **polyline**, **distance**, **duration** (used for map lines + ETA) | Server: `src/lib/maps/routing.ts` via `getTripMapDisplay` |
| 3 | **Forward geocode** | Address text → lat/lng for **pickup** and **drop** on a trip | Server: `src/lib/geocode.ts` → `ensureTripRouteGeocoded` |
| 4 | **Reverse geocode** | GPS lat/lng → human-readable **address** under “Location” on tracking UI | Server: `GET /api/geocode` → `reverseGeocode` |

**Not HERE (fallback):** If HERE map is unavailable, tracking can show an OSM/Google **iframe** embed instead (no HERE tiles).

---

## 2. When each API is called **today**

### 2.1 Map (browser → HERE)

| Trigger | Calls HERE? | Notes |
|---------|-------------|--------|
| Open live tracking with HERE map | **Yes** | Loads HERE Maps JS + initial tiles |
| Pan / zoom | **Yes (often)** | New **map tiles** when the viewport needs areas/zoom levels not already loaded/cached in the browser |
| Auto-refresh of route data | **No extra routing in browser** | Polylines come from TMS `map-display` JSON; map only redraws them |
| Driver POST GPS | **No** | GPS is saved in DB only |

**TMS backend is not involved** in tile requests; the user’s browser talks to HERE directly.

---

### 2.2 Routing + ETA (server → HERE)

All of this runs inside **`GET …/map-display`** → `getTripMapDisplay()` (`src/lib/services/trip-map-display.service.ts`).

| Trigger | Calls HERE Routing? |
|---------|---------------------|
| Driver / app sends new GPS | **No** (on ingest) |
| Live tracking page open (HERE map) | **Yes** — at least one `map-display` request |
| Live trip (`DISPATCHED` / `IN_TRANSIT`) | **Yes** — `map-display` runs again on **every 60s poll** (same cycle as tracking fetch) |
| Manual refresh on tracking UI | **Yes** |

**Routing calls per single `map-display` request** (when pickup/drop are geocoded and `MAPS_PROVIDER=here`):

| Trip phase | HERE Routing calls | Legs |
|------------|-------------------|------|
| **Before pickup** (e.g. Nagpur → Chennai → Surat) | **2** | ① pickup → drop (planned) ② current → pickup (approach) |
| **After pickup, en route to drop** | **2** | ① pickup → drop (planned) ② current → drop (remaining) |
| **Truck mode failure** | **+1 per failed leg** | Retry same leg with `car` |

ETA and “remaining distance/time” on the UI come from these same routing results — **no separate HERE ETA product**.

**Separate endpoint:** `GET /api/trips/{id}/eta` performs **1** routing call (current → drop only). The **live map UI does not use this** today; only `map-display` is used in `live-tracking-view.tsx`.

---

### 2.3 Forward geocode (server → HERE)

| Trigger | Calls HERE? |
|---------|-------------|
| First need for trip map/routes when **pickup or drop lat/lng missing** | **Up to 2** (origin + destination queries) |
| After coords stored on `Trip` | **0** on later `map-display` calls |
| Also from trip route APIs / vendor sync when geocoding runs | Same rules |

Coords are persisted in `ensureTripRouteGeocoded` (`src/lib/services/trip-route.service.ts`).

---

### 2.4 Reverse geocode (server → HERE)

| Trigger | Calls HERE? |
|---------|-------------|
| Tracking UI has a GPS point and needs address text | **1** per request to `GET /api/geocode?lat=&lng=` |
| When | When **`latest` ping lat/lng changes** (not necessarily every 60s if position unchanged) |
| Driver POST GPS alone | **No** — only when a client loads/refreshes pings and then geocodes |

---

## 3. Current call volume (examples)

Assumptions for “before caching”:

- One trip, pickup/drop geocoded once.
- One user with **live tracking open for 1 hour** on a live trip (60s poll).
- Truck moves enough that **reverse geocode** runs ~**10** times (distinct positions).
- User **pans/zooms moderately** on the map.

### 3.1 Per HERE product — **before** optimization

| HERE product | Rough calls (1 hr, 1 tab) | How we get that number |
|--------------|---------------------------|-------------------------|
| **Routing** | **~120** | ~60 `map-display` refreshes × **2** routing calls each |
| **Forward geocode** | **~2 once per trip** | First time only (then ~0) |
| **Reverse geocode** | **~10** | ~10 distinct GPS positions shown |
| **Map tiles** | **Highly variable** | Initial load + pan/zoom; often **tens to hundreds** of tile requests per session (browser cache reduces repeats) |

**If 3 users watch the same trip for 1 hour:** routing ≈ **360**/hour (each tab polls `map-display` independently). GPS uploads still **0** routing on ingest.

**If nobody opens tracking:** ongoing routing ≈ **0**; forward geocode may still run **0–2** when route is first resolved.

---

## 4. Improvement plan (reduce HERE calls)

Priority is **Routing + map-display polling** (largest server-side cost).

### 4.1 Phase 1 — Smart refresh (highest ROI)

**Problem:** Every 60s we call `map-display`, which triggers **2 HERE routing calls**, even if the truck barely moved.

**Changes:**

1. **Split polls in `live-tracking-view.tsx`:**
   - **Every 60s:** `GET …/tracking` only (no HERE).
   - **`map-display`:** only when:
     - first map load,
     - GPS moved ≥ **500 m** (configurable),
     - OR ≥ **10 minutes** since last route refresh (safety net),
     - OR user clicks Refresh.

2. **Server cache for dynamic routing legs** (Redis or in-memory + optional DB):
   - Key: trip + leg type + rounded lat/lng bucket.
   - TTL: 5–15 minutes or invalidate on movement threshold.

**Tradeoffs:**

| Pros | Cons |
|------|------|
| Large routing savings | ETA/distance can be stale until next refresh |
| Better UX if tracking stays snappy at 60s | Must tune meters/minutes for urban vs highway |

---

### 4.2 Phase 2 — Cache planned route (pickup → drop) for the trip

**Problem:** We recompute pickup → drop on **every** `map-display`.

**Changes:**

- After first successful planned route, store polylines + distance + duration on the trip (or cache keyed by trip + origin/dest coords).
- Reuse until pickup/drop coordinates or route text changes.

**Tradeoffs:**

| Pros | Cons |
|------|------|
| Saves **1 routing call per map-display** forever for that trip | If pickup/drop coords are corrected mid-trip, cache must be invalidated |
| Simple mental model | Needs migration/field or cache invalidation rules |

---

### 4.3 Phase 3 — Reverse geocode cache

**Problem:** Same or nearby GPS points may geocode repeatedly (multiple viewers, re-renders).

**Changes:**

- Round lat/lng (~100–150 m) before calling HERE.
- Cache `reverse:{roundedLat}:{roundedLng}` → address (Redis or DB), TTL 24h–7d.
- Client: skip `/api/geocode` if coords unchanged beyond threshold.

**Tradeoffs:**

| Pros | Cons |
|------|------|
| Cheap to implement; big win with many viewers | Address label slightly generic within grid cell |
| Works across trips in same area | Rare edge cases near grid boundaries |

**Note:** `geocode.ts` uses Next.js `fetch` revalidate (1h) for some paths; explicit app cache is more reliable across routes and deployments.

---

### 4.4 Phase 4 — Forward geocode hardening (low volume already)

**Changes:**

- Ensure `ensureTripRouteGeocoded` never calls forward geocode when both coords exist.
- Optional global cache: normalized address query → lat/lng for repeated lanes.

**Tradeoffs:**

| Pros | Cons |
|------|------|
| Marginal cost save at scale | Wrong pin if query ambiguous (same city name) — keep trip-level storage as source of truth |

---

### 4.5 Phase 5 — Map tiles (browser)

**Changes:**

- Avoid refitting map bounds on every `mapDisplay` update if only the truck moved slightly (reduces zoom/pan → fewer tiles).
- Optional “Follow vehicle” toggle instead of constant auto-fit.

**Tradeoffs:**

| Pros | Cons |
|------|------|
| Lowers tile churn | Truck may move off-screen if not following |
| No server changes | Smaller $ impact than routing unless users pan a lot |

---

### 4.6 Optional env knobs (recommended)

```env
HERE_ROUTE_REFRESH_MINUTES=10
HERE_ROUTE_REFRESH_MIN_METERS=500
HERE_REVERSE_GEO_CACHE_TTL_SECONDS=86400
```

---

## 5. Estimated call volume — **after** Phases 1 + 2 (+ 3)

Same scenario: **1 hour, 1 tab, live trip**, truck moves ~10 times, moderate pan/zoom.

| HERE product | Before (approx.) | After (approx.) | Notes |
|--------------|------------------|-----------------|--------|
| **Routing** | **~120** | **~10–20** | Planned leg cached → **1** dynamic call per map-display refresh; refresh only on movement (~10×) + 10 min cap (~6×) → order of **10–20** not **120** |
| **Forward geocode** | **~2 per trip (once)** | **~2 per trip (once)** | Unchanged; already minimal |
| **Reverse geocode** | **~10** | **~3–10** | With grid cache: **~3–5** if many repeats; **~10** worst case if every position unique |
| **Map tiles** | Variable | Slightly lower | Bounds/follow tuning; pan/zoom still uses tiles |

**3 tabs, 1 hour, after optimization:** routing ≈ **30–60** total (still per-tab refresh unless you add shared server cache — server cache helps all tabs).

---

## 6. Tradeoffs summary by API

| API | What we use it for | Main cost driver today | Primary save lever | Main tradeoff if we cache/aggressively |
|-----|-------------------|------------------------|--------------------|----------------------------------------|
| **Routing** | Route lines + distance + duration + ETA | 60s `map-display` × 2 calls | Split poll; cache planned leg; cache/throttle dynamic leg | Stale ETA/route until refresh |
| **Forward geocode** | Pickup/drop pins | Once per trip | Already good; optional query cache | Wrong geocode if query ambiguous |
| **Reverse geocode** | Address under GPS | Each new position × viewers | Grid cache + client threshold | Less precise address label |
| **Map tiles** | Basemap display | Pan/zoom + refits | Less auto-fit; optional follow mode | UX if map doesn’t follow truck |

---

## 7. Cache invalidation checklist

| Event | Invalidate |
|-------|------------|
| Trip pickup/drop lat/lng updated | Planned route + all dynamic legs |
| `routeFrom` / `routeTo` changed and re-geocoded | Planned route |
| Trip completed / cancelled | All cache keys for `tripId` |
| GPS moved ≥ threshold | Dynamic leg only |
| User “Refresh” | Bypass cache once |

---

## 8. Code reference (quick)

| Concern | File |
|---------|------|
| Live polling + map-display fetch | `src/components/forms/live-tracking-view.tsx` |
| Route + ETA assembly | `src/lib/services/trip-map-display.service.ts` |
| HERE routing HTTP | `src/lib/maps/routing.ts` |
| Pickup/drop geocode once | `src/lib/services/trip-route.service.ts` |
| Reverse geocode API | `src/app/api/geocode/route.ts`, `src/lib/geocode.ts` |
| Map rendering | `src/components/maps/here-trip-map.tsx` |
| Standalone ETA API (unused by map UI) | `src/app/api/trips/[id]/eta/route.ts` |

---

## 9. Suggested implementation order

1. **Phase 1** — Decouple tracking poll from `map-display`; movement + time gates; server cache for dynamic routes.  
2. **Phase 2** — Persist/cache **planned** pickup → drop route on the trip.  
3. **Phase 3** — Reverse geocode cache (grid + TTL).  
4. **Phase 4/5** — Forward geocode hardening; map bounds/follow UX.  
5. **Metrics** — Log HERE routing/geocode calls per day to validate savings.

---

*Last updated: aligned with TMS live tracking behavior (HERE map, pre-pickup approach route, 60s live poll). Adjust numbers if poll interval or routing logic changes.*
