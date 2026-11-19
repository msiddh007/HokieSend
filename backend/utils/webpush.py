import base64
import json
import os
import threading
from typing import Any, Dict, Optional, Tuple
from sqlalchemy import text
from backend.database import SessionLocal

try:
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import ec
    from py_vapid import Vapid
    from pywebpush import WebPushException, webpush
    WEBPUSH_AVAILABLE = True
except Exception:
    Vapid = None  # type: ignore[misc,assignment]
    WebPushException = Exception  # type: ignore[misc,assignment]
    webpush = None  # type: ignore[assignment]
    WEBPUSH_AVAILABLE = False

_vapid_lock = threading.Lock()
_cached_vapid: Optional[Tuple[str, str]] = None  # (public_key_b64url, private_key_pem)


def _generate_vapid_keypair() -> Tuple[str, str]:
    private_key = ec.generate_private_key(ec.SECP256R1())
    private_pem = private_key.private_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PrivateFormat.PKCS8,
        encryption_algorithm=serialization.NoEncryption(),
    ).decode("utf-8")

    public_bytes = private_key.public_key().public_bytes(
        encoding=serialization.Encoding.X962,
        format=serialization.PublicFormat.UncompressedPoint,
    )
    public_b64url = base64.urlsafe_b64encode(public_bytes).rstrip(b"=").decode("ascii")
    return public_b64url, private_pem


def get_vapid_keys() -> Tuple[Optional[str], Optional[str]]:
    """
    Returns (vapid_public_key_b64url, vapid_private_key_pem).
    Uses env vars if provided; otherwise loads or auto-generates a persistent
    VAPID key pair stored in PostgreSQL (`app_settings`) so keys survive deploys.
    """
    global _cached_vapid
    if not WEBPUSH_AVAILABLE:
        return None, None

    if _cached_vapid is not None:
        return _cached_vapid

    env_pub = os.getenv("VAPID_PUBLIC_KEY", "").strip()
    env_priv = os.getenv("VAPID_PRIVATE_KEY", "").strip()
    if env_pub and env_priv:
        _cached_vapid = (env_pub, env_priv.replace("\\n", "\n"))
        return _cached_vapid

    if not SessionLocal:
        return None, None

    with _vapid_lock:
        if _cached_vapid is not None:
            return _cached_vapid

        db = SessionLocal()
        try:
            rows = db.execute(
                text(
                    "SELECT key, value FROM app_settings "
                    "WHERE key IN ('vapid_public_key', 'vapid_private_key')"
                )
            ).fetchall()
            found = {row.key: row.value for row in rows}

            if "vapid_public_key" in found and "vapid_private_key" in found:
                _cached_vapid = (found["vapid_public_key"], found["vapid_private_key"])
                return _cached_vapid

            pub, priv = _generate_vapid_keypair()
            db.execute(
                text("""
                    INSERT INTO app_settings (key, value)
                    VALUES ('vapid_public_key', :pub), ('vapid_private_key', :priv)
                    ON CONFLICT (key) DO NOTHING
                """),
                {"pub": pub, "priv": priv},
            )
            db.commit()

            rows = db.execute(
                text(
                    "SELECT key, value FROM app_settings "
                    "WHERE key IN ('vapid_public_key', 'vapid_private_key')"
                )
            ).fetchall()
            found = {row.key: row.value for row in rows}
            _cached_vapid = (found["vapid_public_key"], found["vapid_private_key"])
            return _cached_vapid
        except Exception as exc:
            db.rollback()
            print(f"VAPID key init warning: {exc}", flush=True)
            return None, None
        finally:
            db.close()


def _deliver_push_sync(recipient_id: str, payload: Dict[str, Any]) -> None:
    if not WEBPUSH_AVAILABLE or webpush is None or Vapid is None or not SessionLocal:
        return

    _, private_pem = get_vapid_keys()
    if not private_pem:
        return

    if "BEGIN" in private_pem:
        vapid_key = Vapid.from_pem(private_pem.encode("utf-8"))
    else:
        vapid_key = Vapid.from_string(private_key=private_pem)

    subject = os.getenv("VAPID_SUBJECT", "mailto:hokiesend@vt.edu")
    data_str = json.dumps(payload, default=str)

    db = SessionLocal()
    try:
        subs = db.execute(
            text("""
                SELECT subscription_id, endpoint, p256dh, auth
                FROM push_subscriptions
                WHERE user_id = :uid
            """),
            {"uid": str(recipient_id)},
        ).fetchall()

        if not subs:
            return

        stale_ids: list[int] = []
        for sub in subs:
            try:
                webpush(
                    subscription_info={
                        "endpoint": sub.endpoint,
                        "keys": {
                            "p256dh": sub.p256dh,
                            "auth": sub.auth,
                        },
                    },
                    data=data_str,
                    vapid_private_key=vapid_key,
                    vapid_claims={"sub": subject},
                    headers={"Urgency": "high"},
                    ttl=86400,
                )
            except WebPushException as exc:
                status_code = getattr(getattr(exc, "response", None), "status_code", None)
                if status_code in (404, 410):
                    stale_ids.append(sub.subscription_id)
                else:
                    print(f"WebPush delivery warning (status={status_code}): {exc}", flush=True)
            except Exception as exc:
                print(f"WebPush unexpected warning: {exc}", flush=True)

        if stale_ids:
            db.execute(
                text("DELETE FROM push_subscriptions WHERE subscription_id = ANY(:ids)"),
                {"ids": stale_ids},
            )
            db.commit()
    except Exception as exc:
        db.rollback()
        print(f"WebPush DB warning: {exc}", flush=True)
    finally:
        db.close()


def send_web_push_async(recipient_id: str, payload: Dict[str, Any]) -> None:
    """Fire-and-forget background Web Push delivery so API responses stay fast."""
    if not WEBPUSH_AVAILABLE:
        return
    thread = threading.Thread(
        target=_deliver_push_sync,
        args=(str(recipient_id), payload),
        daemon=True,
    )
    thread.start()
