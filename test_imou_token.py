import hashlib
import hmac
import base64
import json
import os
import time
import uuid
import urllib.request

from dotenv import load_dotenv

load_dotenv()

APP_ID = os.getenv("IMOU_APP_ID")
APP_SECRET = os.getenv("IMOU_APP_SECRET")
DATACENTER = os.getenv("IMOU_DATACENTER", "fk")

if not APP_ID or not APP_SECRET:
    raise SystemExit("Missing IMOU_APP_ID or IMOU_APP_SECRET in .env")

HOST = f"https://openapi-{DATACENTER}.easy4ip.com"


def calc_sign(ts: int, nonce: str, secret: str) -> str:
    template = f"time:{ts},nonce:{nonce},appSecret:{secret}"
    password = hashlib.sha256(secret.encode("utf-8")).hexdigest().lower()
    digest = hmac.new(
        password.encode("utf-8"),
        template.encode("utf-8"),
        hashlib.sha256,
    ).digest()
    return base64.b64encode(digest).decode("utf-8")


def get_token() -> dict:
    ts = int(time.time())
    nonce = str(uuid.uuid4())
    sign = calc_sign(ts, nonce, APP_SECRET)

    body = {
        "system": {
            "ver": "1.0",
            "appId": APP_ID,
            "sign": sign,
            "time": ts,
            "nonce": nonce,
        },
        "id": str(uuid.uuid4()),
        "params": {},
    }

    url = f"{HOST}/openapi/accessToken"
    req = urllib.request.Request(
        url,
        data=json.dumps(body).encode("utf-8"),
        headers={"Content-Type": "application/json;charset=UTF-8"},
        method="POST",
    )

    with urllib.request.urlopen(req, timeout=30) as resp:
        result = json.loads(resp.read().decode("utf-8"))
        print(json.dumps(result, indent=2, ensure_ascii=False))
        return result


if __name__ == "__main__":
    get_token()