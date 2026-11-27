"""Delete expired encrypted charts for a scheduled deployment maintenance job."""

from __future__ import annotations

import logging

from hd_api.storage import StorageUnavailable, cleanup_expired_charts

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")


def main() -> None:
    try:
        deleted = cleanup_expired_charts()
    except StorageUnavailable:
        logging.exception("Expired chart cleanup failed")
        raise
    logging.info("Expired chart cleanup completed; deleted=%d", deleted)


if __name__ == "__main__":
    main()
