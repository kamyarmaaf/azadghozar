import logging
from time import sleep

from django.core.management.base import BaseCommand
from django.db import OperationalError, close_old_connections

from apps.catalog.auction_results import finalize_due_auctions

logger = logging.getLogger(__name__)


class Command(BaseCommand):
    help = "Finalize ended auctions and notify their participants."

    def add_arguments(self, parser):
        parser.add_argument("--watch", action="store_true")

    def handle(self, *args, **options):
        if not options["watch"]:
            self.stdout.write(str(finalize_due_auctions()))
            return
        while True:
            close_old_connections()
            try:
                finalize_due_auctions()
            except OperationalError:
                logger.exception("Auction finalization database operation failed")
            sleep(15)
