import json
import time
from datetime import datetime, timezone
from django.core.management.base import BaseCommand, CommandError
from apps.operations.health import operational_checks


class Command(BaseCommand):
    help = "Check dependencies, worker, queue depth and disk; output safe JSON."

    def add_arguments(self, parser):
        parser.add_argument("--loop", action="store_true")
        parser.add_argument("--interval", type=int, default=60)

    def handle(self, *args, **options):
        while True:
            checks = operational_checks()
            healthy = all(checks.values())
            self.stdout.write(json.dumps({"at": datetime.now(timezone.utc).isoformat(),
                "status": "ok" if healthy else "alert", "checks": checks}))
            self.stdout.flush()
            if not options["loop"]:
                if not healthy:
                    raise CommandError("Operational checks failed; see component flags above.")
                return
            time.sleep(max(10, options["interval"]))
