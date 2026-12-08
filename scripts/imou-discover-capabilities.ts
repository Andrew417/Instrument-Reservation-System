import "dotenv/config";
import { mkdir, writeFile } from "node:fs/promises";
import { callImouV2, loadImouConfig } from "../src/lib/door-lock/imou-client";

interface Capability {
  capabilityId: string;
  name: string;
  scope: string;
  properties: { propertyId: string; accessMode: string }[];
  services: { serviceId: string; name: string }[];
  events: { eventId: string; name: string }[];
}

interface CapabilityListData {
  productId?: string;
  capabilities: Capability[];
}

const INTEREST_PATTERN =
  /lock|key|code|pass|pin|user|unlock|battery|door|tamper|siren|doorbell|dnd|volume|time/i;

async function fetchCapabilities(deviceId: string, channelId?: string) {
  const config = loadImouConfig();
  const result = await callImouV2<CapabilityListData>(
    config,
    "device.capability.list",
    {
      deviceId,
      ...(channelId !== undefined ? { channelId } : {}),
    },
  );
  if (result.code !== "0") {
    throw new Error(
      `device.capability.list failed: ${result.code} ${result.msg}`,
    );
  }
  return result.data;
}

function printSummary(label: string, data: CapabilityListData) {
  console.log(
    `\n=== ${label} (${data.capabilities.length} capability groups) ===`,
  );
  for (const capability of data.capabilities) {
    const flagged = INTEREST_PATTERN.test(capability.capabilityId)
      ? "  <-- relevant"
      : "";
    console.log(
      `\n[${capability.capabilityId}] ${capability.name} (scope: ${capability.scope})${flagged}`,
    );
    capability.properties.forEach((p) =>
      console.log(`  property ${p.propertyId} (${p.accessMode})`),
    );
    capability.services.forEach((s) =>
      console.log(`  service  ${s.serviceId}`),
    );
    capability.events.forEach((e) => console.log(`  event    ${e.eventId}`));
  }
}

async function main() {
  const deviceId = process.env.IMOU_LOCK_DEVICE_ID;
  if (!deviceId) throw new Error("Missing env var IMOU_LOCK_DEVICE_ID");

  // Device level and channel level can differ, so query both.
  const deviceLevel = await fetchCapabilities(deviceId);
  const channelLevel = await fetchCapabilities(deviceId, "0").catch((error) => {
    console.warn(`Channel "0" query failed: ${error.message}`);
    return null;
  });

  await mkdir("scripts/output", { recursive: true });
  await writeFile(
    "scripts/output/capabilities-device.json",
    JSON.stringify(deviceLevel, null, 2),
  );
  if (channelLevel) {
    await writeFile(
      "scripts/output/capabilities-channel0.json",
      JSON.stringify(channelLevel, null, 2),
    );
  }

  printSummary("Device level", deviceLevel);
  if (channelLevel) printSummary("Channel 0", channelLevel);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
