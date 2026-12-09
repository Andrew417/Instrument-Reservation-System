export interface SortableDoorPasscode {
  slotNumber: number;
  label: string | null;
  confirmedOnLock: boolean;
}

export function doesPasscodeLabelMatchReservation(
  label: string | null | undefined,
  ownerName: string | null | undefined,
  musicianName: string | null | undefined,
): boolean {
  const normalizedLabel = (label ?? "").trim().toLowerCase();
  if (!normalizedLabel) {
    return false;
  }

  const normalizedOwner = (ownerName ?? "").trim().toLowerCase();
  if (normalizedOwner && normalizedLabel === normalizedOwner) {
    return true;
  }

  const normalizedMusician = (musicianName ?? "").trim().toLowerCase();
  if (normalizedMusician && normalizedLabel === normalizedMusician) {
    return true;
  }

  return false;
}

export function sortConfirmedPasscodesForReservation<
  T extends SortableDoorPasscode,
>(
  passcodes: readonly T[],
  ownerName: string | null | undefined,
  musicianName: string | null | undefined,
): Array<T & { isNameMatch: boolean }> {
  return passcodes
    .filter((p) => p.confirmedOnLock)
    .map((p) => ({
      ...p,
      isNameMatch: doesPasscodeLabelMatchReservation(
        p.label,
        ownerName,
        musicianName,
      ),
    }))
    .sort((a, b) => {
      if (a.isNameMatch !== b.isNameMatch) {
        return a.isNameMatch ? -1 : 1;
      }
      return a.slotNumber - b.slotNumber;
    });
}
