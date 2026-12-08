from imou_door_api import IMOU_LOCK_DEVICE_ID, IMOU_ACCESS_TOKEN, call_imou, print_response

params = {
    "token": IMOU_ACCESS_TOKEN,
    "deviceId": IMOU_LOCK_DEVICE_ID,
}

response = call_imou("getDevicePowerInfo", params)
print_response("getDevicePowerInfo", response)