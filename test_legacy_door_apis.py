import argparse
import json
from datetime import datetime, timedelta

from imou_door_api import (
    IMOU_ACCESS_TOKEN,
    IMOU_LOCK_DEVICE_ID,
    call_imou,
    print_response,
)

WEEKDAY_NAMES = [
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
    "Sunday",
]


def test_power() -> None:
    params = {
        "token": IMOU_ACCESS_TOKEN,
        "deviceId": IMOU_LOCK_DEVICE_ID,
    }

    response = call_imou("getDevicePowerInfo", params)
    print_response("getDevicePowerInfo", response)


def test_door_keys() -> None:
    params = {
        "token": IMOU_ACCESS_TOKEN,
        "deviceId": IMOU_LOCK_DEVICE_ID,
    }

    response = call_imou("getDoorKeys", params)
    print_response("getDoorKeys", response)


def test_snapkey_list() -> None:
    params = {
        "token": IMOU_ACCESS_TOKEN,
        "deviceId": IMOU_LOCK_DEVICE_ID,
    }

    response = call_imou("getSnapkeyList", params)
    print_response("getSnapkeyList", response)


def test_open_door_records() -> None:
    params = {
        "token": IMOU_ACCESS_TOKEN,
        "deviceId": IMOU_LOCK_DEVICE_ID,
        "recordId": "-1",
        "count": 30,
    }

    response = call_imou("getOpenDoorRecord", params)
    print_response("getOpenDoorRecord", response)


def test_wake_up() -> None:
    params = {
        "token": IMOU_ACCESS_TOKEN,
        "deviceId": IMOU_LOCK_DEVICE_ID,
    }

    response = call_imou("wakeUpDevice", params)
    print_response("wakeUpDevice", response)


def test_generate_snapkey() -> None:
    now = datetime.now()
    begin_time = (now + timedelta(minutes=5)).strftime("%H:%M:%S")
    end_time = "23:59:00"
    period = WEEKDAY_NAMES[now.weekday()]
    key_name = f"IRS-TEST-{now.strftime('%Y%m%d-%H%M%S')}"

    params = {
        "token": IMOU_ACCESS_TOKEN,
        "deviceId": IMOU_LOCK_DEVICE_ID,
        "name": key_name,
        "effectiveNum": -1,
        "effectiveDay": 1,
        "effectPeriod": [
            {
                "period": period,
                "beginTime": begin_time,
                "endTime": end_time,
            }
        ],
    }

    print("Creating ONE temporary test key.")
    print(f"Name: {key_name}")
    print(f"Valid on: {period}")
    print(f"From: {begin_time}")
    print(f"Until: {end_time}")

    response = call_imou("generateSnapkey", params)
    print_response("generateSnapkey", response)

    if response.get("result", {}).get("code") == "0":
        generated_key = response["result"]["data"]["key"]

        with open("last_test_key.json", "w", encoding="utf-8") as file:
            json.dump(
                {
                    "name": key_name,
                    "key": generated_key,
                    "period": period,
                    "beginTime": begin_time,
                    "endTime": end_time,
                },
                file,
                indent=2,
            )

        print("Saved test key details to last_test_key.json")


def test_delete_door_key(key_id: str, key_type: str) -> None:
    params = {
        "token": IMOU_ACCESS_TOKEN,
        "deviceId": IMOU_LOCK_DEVICE_ID,
        "type": key_type,
        "keyId": key_id,
    }

    print(f"Deleting key ID: {key_id}")
    print(f"Key type: {key_type}")

    response = call_imou("deleteDoorKey", params)
    print_response("deleteDoorKey", response)


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Test Imou legacy door APIs for IRS passcode support."
    )

    parser.add_argument(
        "test",
        choices=[
            "power",
            "keys",
            "snapkeys",
            "records",
            "wake",
            "generate",
            "delete",
        ],
    )

    parser.add_argument("--key-id", help="Key ID required only for delete.")
    parser.add_argument(
        "--key-type",
        choices=["password", "card", "fingerPrint", "face", "snapkey"],
        help="Key type required only for delete.",
    )

    args = parser.parse_args()

    if args.test == "power":
        test_power()

    elif args.test == "keys":
        test_door_keys()

    elif args.test == "snapkeys":
        test_snapkey_list()

    elif args.test == "records":
        test_open_door_records()

    elif args.test == "wake":
        test_wake_up()

    elif args.test == "generate":
        test_generate_snapkey()

    elif args.test == "delete":
        if not args.key_id or not args.key_type:
            raise SystemExit(
                "delete requires both --key-id and --key-type."
            )

        test_delete_door_key(args.key_id, args.key_type)


if __name__ == "__main__":
    main()