"""Pipe into the production image with isolated test DB environment only."""
import json
import os
import subprocess
import time
from urllib.request import Request, urlopen
import django

django.setup()
from django.db import connection
from apps.accounts.models import User
from rest_framework_simplejwt.tokens import AccessToken
assert connection.settings_dict["NAME"] == "karvo_test_db"
assert os.getuid() == 10001
server = subprocess.Popen(["daphne", "-b", "127.0.0.1", "-p", "8000", "--access-log", "/dev/null", "config.asgi:application"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
try:
    deadline = time.monotonic() + 20
    while True:
        try:
            with urlopen("http://127.0.0.1:8000/api/ready/", timeout=5) as response:
                if response.status == 200:
                    break
        except Exception:
            if time.monotonic() >= deadline:
                raise RuntimeError("Production ASGI image did not become ready")
            time.sleep(.5)
    headers = {"Host": "example.com", "X-Forwarded-Proto": "https"}
    checks = {}
    for name, path in [("listings", "/api/v1/catalog/listings/?summary=true&page_size=20"),
            ("articles", "/api/v1/content/articles/?summary=1&page_size=12"),
            ("videos", "/api/v1/content/videos/?summary=1&page_size=12")]:
        with urlopen(Request("http://127.0.0.1:8000" + path, headers=headers), timeout=10) as response:
            data = json.load(response)
            assert response.status == 200 and 0 < len(data["results"]) <= 20
            if name != "listings":
                assert all("content" not in row for row in data["results"])
            assert not data.get("next") or data["next"].startswith("https://example.com/")
            checks[name] = True
    token = str(AccessToken.for_user(User.objects.get(username="ops-load-admin")))
    with urlopen(Request("http://127.0.0.1:8000/api/v1/auth/admin/users/", headers={**headers, "Authorization": "Bearer " + token}), timeout=10) as response:
        assert response.status == 200
        checks["admin_auth"] = True
    print(json.dumps({"passed": True, "uid": os.getuid(), "checks": checks}))
finally:
    server.terminate()
    try:
        server.wait(timeout=10)
    except subprocess.TimeoutExpired:
        server.kill()
        server.wait()
