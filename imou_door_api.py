import base64
import hashlib
import hmac
import json
import os
import time
import uuid

import requests
from dotenv import load_dotenv

load_dotenv()

IMOU_OPENAPI_BASE_URL = os.getenv("IMOU_OPENAPI_BASE_URL", "").rstrip("/")
IMOU_APP_ID = os.getenv("IMOU_APP_ID", "")
IMOU_APP_SECRET = os.getenv("IMOU_APP_SECRET", "")
IMOU_ACCESS_TOKEN = os.getenv("IMOU_ACCESS_TOKEN", "")
IMOU_DEVICE_CODE = os.getenv("IMOU_DEVICE_CODE", "")
IMOU_LOCK_DEVICE_ID = os.getenv("IMOU_LOCK_DEVICE_ID", "")


def require_env() -> None:
    missing = []

    if not IMOU_OPENAPI_BASE_URL:
        missing.append("IMOU_OPENAPI_BASE_URL")
    if not IMOU_APP_ID:
        missing.append("IMOU_APP_ID")
    if not IMOU_APP_SECRET:
        missing.append("IMOU_APP_SECRET")
    if not IMOU_ACCESS_TOKEN:
        missing.append("IMOU_ACCESS_TOKEN")
    if not IMOU_LOCK_DEVICE_ID:
        missing.append("IMOU_LOCK_DEVICE_ID")

    if missing:
        raise ValueError(f"Missing .env values: {', '.join(missing)}")


def make_sign(timestamp: int, nonce: str) -> str:
    template = f"time:{timestamp},nonce:{nonce},appSecret:{IMOU_APP_SECRET}"

    password = hashlib.sha256(
        IMOU_APP_SECRET.encode("utf-8")
    ).hexdigest().lower()

    digest = hmac.new(
        password.encode("utf-8"),
        template.encode("utf-8"),
        hashlib.sha256,
    ).digest()

    return base64.b64encode(digest).decode("utf-8")


def call_imou(method: str, params: dict) -> dict:
    require_env()

    timestamp = int(time.time())
    nonce = str(uuid.uuid4())
    sign = make_sign(timestamp, nonce)

    url = f"{IMOU_OPENAPI_BASE_URL}/openapi/{method}"

    body = {
        "system": {
            "ver": "1.0",
            "appId": IMOU_APP_ID,
            "sign": sign,
            "time": timestamp,
            "nonce": nonce,
        },
        "id": str(uuid.uuid4()),
        "params": params,
    }

    response = requests.post(
        url,
        data=json.dumps(body).encode("utf-8"),
        headers={
            "Content-Type": "application/json;charset=UTF-8"
        },
        timeout=30,
    )

    response.raise_for_status()
    return response.json()


def print_response(method: str, response: dict) -> None:
    print(f"=== {method} ===")
    print(json.dumps(response, indent=2, ensure_ascii=False))