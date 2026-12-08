import "dotenv/config";
import {
  callImouV2,
  getAccessToken,
  loadImouConfig,
} from "../src/lib/door-lock/imou-client";

async function step(label: string, fn: () => Promise<unknown>) {
  console.log(`\n--- ${label}`);
  try {
    console.log(JSON.stringify(await fn(), null, 2));
  } catch (error) {
    console.log(`THREW: ${(error as Error).message}`);
  }
}

async function main() {
  const config = loadImouConfig();
  const deviceId = process.env.IMOU_LOCK_DEVICE_ID;
  if (!deviceId) throw new Error("Missing env var IMOU_LOCK_DEVICE_ID");

  console.log(`Base URL: ${config.baseUrl}`);
  console.log(`Device:   ${deviceId} (length ${deviceId.length})`);

  // 1. Auth only. If this fails, the problem is appId, appSecret or data center.
  await step("accessToken", async () => {
    const token = await getAccessToken(config);
    return { ok: true, tokenPreview: `${token.slice(0, 7)}...` };
  });

  // 2-5. Read-only diagnostics. Params are guesses: only deviceId.
  for (const method of [
    "device.bindstate.get",
    "device.prebind.get",
    "device.status.get",
    "device.detail.get",
  ]) {
    await step(method, () => callImouV2(config, method, { deviceId }));
  }

  // 6. The call that failed with OP1009.
  await step("device.capability.list", () =>
    callImouV2(config, "device.capability.list", { deviceId }),
  );
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
