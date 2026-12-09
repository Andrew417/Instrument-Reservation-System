export const DOOR_PASSCODES_CHANGED_EVENT = "irs:door-passcodes-changed";

export type DoorPasscodeSyncSource = "tab" | "modal";

export function notifyDoorPasscodesChanged(
  source: DoorPasscodeSyncSource,
): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<{ source: DoorPasscodeSyncSource }>(
      DOOR_PASSCODES_CHANGED_EVENT,
      { detail: { source } },
    ),
  );
}

export function onDoorPasscodesChanged(
  handler: (source: DoorPasscodeSyncSource) => void,
): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }
  const listener = (event: Event) => {
    const customEvent = event as CustomEvent<{
      source?: DoorPasscodeSyncSource;
    }>;
    handler(customEvent.detail?.source ?? "tab");
  };
  window.addEventListener(DOOR_PASSCODES_CHANGED_EVENT, listener);
  return () => {
    window.removeEventListener(DOOR_PASSCODES_CHANGED_EVENT, listener);
  };
}
