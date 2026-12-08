const TZ = "Africa/Cairo";

function cairoParts(date: Date) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TZ,
    weekday: "long",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)!.value;
  return {
    weekday: get("weekday"),
    date: `${get("year")}-${get("month")}-${get("day")}`,
    time: `${get("hour")}:${get("minute")}:${get("second")}`,
  };
}

const now = new Date();
const at = (minutes: number) =>
  cairoParts(new Date(now.getTime() + minutes * 60_000)).time;
const today = cairoParts(now);

console.log(`Cairo now:      ${today.weekday} ${today.date} ${today.time}`);
console.log("");
console.log("Test key 1 (reuse + revoke test):");
console.log(`  period:     ${today.weekday}`);
console.log(`  beginTime:  ${at(5)}   (now + 5 min)`);
console.log(`  endTime:    23:59:00`);
console.log("");
console.log("Test key 2 (expiry test):");
console.log(`  period:     ${today.weekday}`);
console.log(`  beginTime:  ${at(1)}   (now + 1 min)`);
console.log(`  endTime:    ${at(7)}   (now + 7 min)`);
console.log("");
console.log(
  "Only valid if the result stays on the same Cairo date. Do not run near midnight.",
);
