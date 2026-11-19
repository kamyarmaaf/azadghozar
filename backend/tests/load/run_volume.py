"""Read-only HTTP load on loopback, requiring the isolated test DB."""
import json
import math
import random
import threading
import time
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urlsplit
import requests
from django.db import connection
from rest_framework_simplejwt.tokens import AccessToken
from apps.accounts.models import User
from apps.catalog.models import VehicleListing

assert connection.settings_dict["NAME"] == "karvo_test_db"
assert VehicleListing.objects.filter(owner__username="ops-load-owner").count() >= 50000
base = "http://127.0.0.1:8000"
assert urlsplit(base).hostname == "127.0.0.1"
token = str(AccessToken.for_user(User.objects.get(username="ops-load-admin")))
endpoints = [
    ("listings", "/api/v1/catalog/listings/?summary=true&page_size=20", False),
    ("filtered_listings", "/api/v1/catalog/listings/?summary=true&page_size=20&brand=Toyota&price_min=3500000000", False),
    ("deep_listing_page", "/api/v1/catalog/listings/?summary=true&page_size=20&page=1000", False),
    ("articles", "/api/v1/content/articles/?summary=1&page_size=12&q=آزمایشی", False),
    ("videos", "/api/v1/content/videos/?summary=1&page_size=12&category=guide", False),
    ("admin_users", "/api/v1/auth/admin/users/", True),
    ("notifications", "/api/v1/operations/notifications/?page=100", True),
    ("public_config", "/api/v1/operations/public/", False),
]

def percentile(samples, p):
    return round(sorted(samples)[max(0, math.ceil(len(samples) * p) - 1)], 2) if samples else None

def phase(name, concurrency, seconds):
    records, failures = defaultdict(list), []
    lock = threading.Lock()
    deadline = time.monotonic() + seconds
    def client(index):
        rng = random.Random(720 + index)
        with requests.Session() as session:
            while time.monotonic() < deadline:
                endpoint, path, private = rng.choice(endpoints)
                start = time.monotonic()
                status, size, problem = 0, 0, ""
                try:
                    response = session.get(base + path, headers={"Authorization": "Bearer " + token} if private else {}, timeout=15)
                    status, size = response.status_code, len(response.content)
                    if status != 200:
                        problem = f"http_{status}"
                    else:
                        data = response.json()
                        if endpoint != "public_config":
                            rows = data.get("results", [])
                            if len(rows) > 50:
                                problem = "unbounded_page"
                            if endpoint in {"articles", "videos"} and any("content" in row for row in rows):
                                problem = "full_content_in_list"
                            if endpoint == "filtered_listings" and any(row.get("brand_name") != "Toyota" for row in rows):
                                problem = "filter_not_applied"
                        if size > 524288:
                            problem = "oversized_response"
                except Exception as exc:
                    problem = type(exc).__name__
                elapsed = (time.monotonic() - start) * 1000
                with lock:
                    records[endpoint].append((elapsed, size))
                    if problem:
                        failures.append({"endpoint": endpoint, "problem": problem})
                time.sleep(0.05)
    started = time.monotonic()
    with ThreadPoolExecutor(max_workers=concurrency) as executor:
        list(executor.map(client, range(concurrency)))
    duration = time.monotonic() - started
    samples = [row[0] for rows in records.values() for row in rows]
    result = {"phase": name, "clients": concurrency, "duration_seconds": round(duration, 2),
        "requests": len(samples), "rps": round(len(samples) / duration, 2), "p95_ms": percentile(samples, .95),
        "errors": len(failures), "failure_examples": failures[:10],
        "endpoints": {key: {"requests": len(rows), "p50_ms": percentile([x[0] for x in rows], .5),
            "p95_ms": percentile([x[0] for x in rows], .95), "max_bytes": max(x[1] for x in rows)} for key, rows in records.items()}}
    print(json.dumps(result), flush=True)
    return result

# A deployment restart is not HTTP load. Wait for readiness before starting the clock.
startup = time.monotonic()
while True:
    try:
        if requests.get(base + "/api/ready/", timeout=5).status_code == 200:
            break
    except requests.RequestException:
        pass
    if time.monotonic() - startup > 45:
        raise RuntimeError("Backend did not become ready for the load test")
    time.sleep(.5)
for _, path, private in endpoints:
    response = requests.get(base + path, headers={"Authorization": "Bearer " + token} if private else {}, timeout=15)
    assert response.status_code == 200, "Load preflight failed"

warmup_seconds = round(time.monotonic() - startup, 2)
results = [phase(*spec) for spec in [("baseline", 5, 15), ("steady", 20, 30), ("spike", 50, 15), ("recovery", 5, 15)]]
report = {"environment": "isolated local Docker / Daphne / PostgreSQL / Redis; not production capacity",
    "warmup_seconds": warmup_seconds,
    "slo": {"baseline_recovery_p95_ms": 2000, "http_or_contract_errors": 0}, "phases": results}
report["passed"] = all(p["errors"] == 0 for p in results) and all(p["p95_ms"] < 2000 for p in results if p["phase"] in {"baseline", "recovery"})
report["capacity_warning"] = any(p["p95_ms"] > 2000 for p in results if p["phase"] == "steady") or any(p["p95_ms"] > 5000 for p in results if p["phase"] == "spike")
out = Path("/app/artifacts/ops/load.json")
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(json.dumps(report, indent=2), encoding="utf-8")
assert report["passed"], "Load acceptance failed; inspect private report"
