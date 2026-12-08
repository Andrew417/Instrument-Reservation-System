import json
from datetime import datetime, timedelta

from imou_door_api import IMOU_LOCK_DEVICE_ID, IMOU_ACCESS_TOKEN, call_imou, print_response

now = datetime.now()

begin_time = (now + timedelta(minutes=5)).strftime("%H:%M:%S")
end_time = "23:59:00"

weekday_names = [
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
    "Sunday",
]

period = weekday_names[now.weekday()]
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

print("Creating one temporary test key.")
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

    print("Test key details saved to last_test_key.json")