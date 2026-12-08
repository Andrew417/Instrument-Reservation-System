export interface PasscodeRequest {
  /** Our own label, e.g. "IRS-<reservationId>". Used to find and revoke the key later. */
  name: string;
  /** Calendar date in Africa/Cairo, "YYYY-MM-DD". */
  date: string;
  /** Local Cairo time of day the code becomes valid, "HH:mm:ss". */
  beginTime: string;
  /** Local Cairo time of day the code expires, "HH:mm:ss". */
  endTime: string;
  /** English weekday of `date`, e.g. "Wednesday". */
  weekday: Weekday;
}

export interface CreatedPasscode {
  /** Provider reference used to revoke (never the secret code itself). */
  reference: string;
  /** The numeric code the member types. Treat as a secret. */
  code: string;
}

export interface DoorLockProvider {
  createPasscode(
    deviceId: string,
    request: PasscodeRequest,
  ): Promise<CreatedPasscode>;
  revokePasscode(deviceId: string, reference: string): Promise<void>;
  listPasscodes(
    deviceId: string,
  ): Promise<{ reference: string; name: string }[]>;
}

export type Weekday =
  | "Monday"
  | "Tuesday"
  | "Wednesday"
  | "Thursday"
  | "Friday"
  | "Saturday"
  | "Sunday";
