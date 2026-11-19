"""
Lets the web app upload videos straight to the B2 bucket named in B2_BUCKET.

    make b2-cors
    # or: docker exec backend python -m backend.scripts.setup_b2_cors

Allowed sites default to storage.DEFAULT_CORS_ORIGINS. To use others, set B2_CORS_ORIGINS to a
comma-separated list, e.g. B2_CORS_ORIGINS=https://hokiesend.discovery.cs.vt.edu,http://192.168.1.20:8081
The key in B2_KEY_ID needs the writeBuckets capability.
"""
import os
import sys

from botocore.exceptions import ClientError

from backend.utils import storage


def main() -> int:
    if not storage.is_configured():
        print("B2_* settings are missing, so there's no bucket to set up.")
        return 1

    raw = os.getenv("B2_CORS_ORIGINS", "")
    origins = [o.strip().rstrip("/") for o in raw.split(",") if o.strip()] or list(storage.DEFAULT_CORS_ORIGINS)

    try:
        storage.set_bucket_cors(origins)
        rules = storage.get_bucket_cors()
    except ClientError as e:
        code = e.response.get("Error", {}).get("Code")
        print(f"Couldn't update CORS on bucket {os.environ['B2_BUCKET']}: {code}.")
        if code in ("AccessDenied", "Unauthorized", "InvalidAccessKeyId"):
            print("This key can't change bucket settings. Use a key with writeBuckets, or add the rules in the B2 dashboard.")
        return 1

    print(f"CORS on bucket {os.environ['B2_BUCKET']} now allows:")
    for rule in rules:
        print("  origins:", ", ".join(rule.get("AllowedOrigins", [])))
        print("  methods:", ", ".join(rule.get("AllowedMethods", [])))
    return 0


if __name__ == "__main__":
    sys.exit(main())
