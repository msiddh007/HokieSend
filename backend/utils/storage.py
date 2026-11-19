import logging
import os
import re
import uuid
from functools import lru_cache
from typing import Optional

import boto3
from botocore.config import Config
from botocore.exceptions import ClientError

from backend.utils.video_meta import mp4_duration_seconds

logger = logging.getLogger(__name__)

# Videos live in a private Backblaze B2 bucket. The app never gets the B2 key:
# it asks the backend for short-lived signed URLs to upload and to play videos.

MAX_VIDEO_BYTES = 100 * 1024 * 1024  # 100 MB
MAX_VIDEO_SECONDS = 90
# trimmed clips often come out a few hundredths of a second over, so allow a little slack
DURATION_TOLERANCE_SECONDS = 1
UPLOAD_URL_SECONDS = 15 * 60
PLAYBACK_URL_SECONDS = 60 * 60

# content types we accept, mapped to the file extension we store them under
VIDEO_TYPES = {
    "video/mp4": "mp4",
    "video/quicktime": "mov",
}

REQUIRED_SETTINGS = ("B2_ENDPOINT", "B2_BUCKET", "B2_KEY_ID", "B2_APP_KEY")


class StorageNotConfigured(RuntimeError):
    pass


# True when every B2 setting is present. Without them the backend still runs; only video features are off.
def is_configured() -> bool:
    return all(os.getenv(name) for name in REQUIRED_SETTINGS)


def _region(endpoint: str) -> str:
    # B2 endpoints look like https://s3.us-east-005.backblazeb2.com
    if os.getenv("B2_REGION"):
        return os.environ["B2_REGION"]
    match = re.search(r"s3\.([a-z0-9-]+)\.backblazeb2\.com", endpoint)
    if not match:
        raise StorageNotConfigured("Set B2_REGION, or use a B2 endpoint like https://s3.<region>.backblazeb2.com")
    return match.group(1)


# Created on first use, so a missing key never stops the backend from starting
@lru_cache(maxsize=1)
def _client():
    if not is_configured():
        raise StorageNotConfigured("Video storage isn't set up. Add the B2_* settings to .env.")

    endpoint = os.environ["B2_ENDPOINT"]
    if not endpoint.startswith("http"):
        endpoint = f"https://{endpoint}"

    return boto3.client(
        "s3",
        endpoint_url=endpoint,
        region_name=_region(endpoint),
        aws_access_key_id=os.environ["B2_KEY_ID"],
        aws_secret_access_key=os.environ["B2_APP_KEY"],
        config=Config(
            signature_version="s3v4",
            # newer boto3 adds checksum requirements to signed URLs that the phone's plain PUT can't satisfy
            request_checksum_calculation="when_required",
            response_checksum_validation="when_required",
        ),
    )


def _bucket() -> str:
    return os.environ["B2_BUCKET"]


# A fresh, unguessable key under the uploader's own folder
def new_video_key(user_id, content_type: str) -> str:
    return f"posts/{user_id}/{uuid.uuid4().hex}.{VIDEO_TYPES[content_type]}"


# True only for keys new_video_key would have made for this user, so nobody can attach someone else's file
def is_own_video_key(key: str, user_id) -> bool:
    extensions = "|".join(VIDEO_TYPES.values())
    return re.fullmatch(rf"posts/{re.escape(str(user_id))}/[0-9a-f]{{32}}\.({extensions})", key) is not None


# Signed URL the app PUTs the video file to. The Content-Type header must match.
def create_upload_url(key: str, content_type: str) -> str:
    return _client().generate_presigned_url(
        "put_object",
        Params={"Bucket": _bucket(), "Key": key, "ContentType": content_type},
        ExpiresIn=UPLOAD_URL_SECONDS,
    )


# Signed URL for watching a video. Signing happens locally, so this is cheap to call for a whole feed.
def create_playback_url(key: Optional[str]) -> Optional[str]:
    if not key or not is_configured():
        return None
    try:
        return _client().generate_presigned_url(
            "get_object",
            Params={"Bucket": _bucket(), "Key": key},
            ExpiresIn=PLAYBACK_URL_SECONDS,
        )
    except Exception:
        logger.exception("Couldn't sign playback URL for %s", key)
        return None


# Size and type of an uploaded video, or None if nothing was uploaded under that key
def get_video_info(key: str) -> Optional[dict]:
    try:
        head = _client().head_object(Bucket=_bucket(), Key=key)
    except ClientError as e:
        if e.response.get("Error", {}).get("Code") in ("404", "NoSuchKey", "NotFound"):
            return None
        raise
    return {"size": head["ContentLength"], "content_type": head.get("ContentType")}


# Length of an uploaded video in seconds, read from its header with a few small range requests.
# None if the file isn't a readable MP4/MOV.
def get_video_duration(key: str, file_size: int) -> Optional[float]:
    def read(start: int, length: int) -> bytes:
        end = min(start + length, file_size) - 1
        if end < start:
            return b""
        response = _client().get_object(Bucket=_bucket(), Key=key, Range=f"bytes={start}-{end}")
        return response["Body"].read()

    return mp4_duration_seconds(read, file_size)


# Sites that may upload to and play from the bucket in a browser. Phones don't need this; browsers
# block the web app's direct-to-bucket upload unless its site is listed here.
DEFAULT_CORS_ORIGINS = (
    "https://hokiesend.discovery.cs.vt.edu",  # production web app (k8s ingress host)
    "http://localhost:8081",  # `npx expo start --web`
    "http://127.0.0.1:8081",
)


# Replaces the bucket's CORS rules so those sites can PUT uploads and GET videos.
# Run once per bucket: `make b2-cors`
def set_bucket_cors(origins) -> None:
    _client().put_bucket_cors(
        Bucket=_bucket(),
        CORSConfiguration={
            "CORSRules": [
                {
                    "AllowedOrigins": list(origins),
                    "AllowedMethods": ["PUT", "GET", "HEAD"],
                    "AllowedHeaders": ["content-type", "range"],
                    "ExposeHeaders": ["ETag", "Content-Length", "Content-Range"],
                    "MaxAgeSeconds": 3600,
                }
            ]
        },
    )


def get_bucket_cors() -> list:
    try:
        return _client().get_bucket_cors(Bucket=_bucket()).get("CORSRules", [])
    except ClientError as e:
        if e.response.get("Error", {}).get("Code") == "NoSuchCorsConfiguration":
            return []
        raise


# Best effort: a failed delete is logged, never shown to the user
def delete_video(key: Optional[str]) -> None:
    if not key or not is_configured():
        return
    try:
        _client().delete_object(Bucket=_bucket(), Key=key)
    except Exception:
        logger.exception("Couldn't delete video %s", key)
