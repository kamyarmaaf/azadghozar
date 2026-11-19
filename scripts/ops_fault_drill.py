"""Fault/recovery proof restricted to the isolated test project."""
import json
from pathlib import Path
import subprocess
import time
from urllib.request import urlopen
from urllib.error import HTTPError

compose = ["docker", "compose", "-p", "karvo-test", "-f", "compose.yaml", "-f", "compose.test.yaml", "-f", "compose.ops-test.yaml"]
subprocess.run(["docker", "exec", "karvo-test-backend-1", "python", "manage.py", "shell", "-c",
    "from django.db import connection; assert connection.settings_dict['NAME']=='karvo_test_db'"], check=True, stdout=subprocess.DEVNULL)

def probe():
    try:
        with urlopen("http://localhost:8001/api/ready/", timeout=6) as response:
            return response.status
    except HTTPError as error:
        return error.code


def monitor():
    process = subprocess.run(["docker", "exec", "karvo-test-backend-1", "python", "manage.py", "ops_check"], capture_output=True, text=True)
    data = json.loads(next(line for line in process.stdout.splitlines() if line.startswith('{')))
    return process.returncode, data


def healthy(timeout=45):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            code, report = monitor()
            if code == 0 and probe() == 200:
                return report
        except Exception:
            pass
        time.sleep(1)
    raise RuntimeError("Test services did not recover")

results = {"before": healthy()}
try:
    subprocess.run(compose + ["stop", "celery_worker"], check=True)
    code, report = monitor()
    assert code != 0 and report["checks"]["worker"] is False
    assert probe() == 200  # Read APIs can be ready while background delivery is unavailable.
    results["worker_stopped"] = report
finally:
    subprocess.run(compose + ["up", "-d", "--no-build", "celery_worker"], check=True)
results["worker_recovered"] = healthy()
try:
    subprocess.run(compose + ["stop", "redis"], check=True)
    assert probe() == 503
    results["redis_stopped_http"] = 503
finally:
    subprocess.run(compose + ["up", "-d", "--no-build", "redis"], check=True)
results["redis_recovered"] = healthy()
try:
    subprocess.run(compose + ["stop", "db"], check=True)
    assert probe() == 503
    results["database_stopped_http"] = 503
finally:
    subprocess.run(compose + ["up", "-d", "--no-build", "db"], check=True)
results["database_recovered"] = healthy()
results["passed"] = True
folder = Path("artifacts/ops")
folder.mkdir(parents=True, exist_ok=True)
(folder / "monitor-faults.json").write_text(json.dumps(results, indent=2), encoding="utf-8")
print(json.dumps({"passed": True, "worker_failure_detected": True, "redis_failure_http": 503, "database_failure_http": 503, "recovery": True}))
