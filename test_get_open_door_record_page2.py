from imou_door_api import IMOU_LOCK_DEVICE_ID, IMOU_ACCESS_TOKEN, call_imou, print_response

LAST_RECORD_ID = "1172089288085449616"

params = {
    "token": IMOU_ACCESS_TOKEN,
    "deviceId": IMOU_LOCK_DEVICE_ID,
    "recordId": LAST_RECORD_ID,
    "count": 30,
}

response = call_imou("getOpenDoorRecord", params)
print_response("getOpenDoorRecord", response)