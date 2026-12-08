export interface LinkedReservation {
  id: string;
  seriesId: string | null;
  userId: string | null;
  musicianName: string | null;
  userName: string | null;
  status: string;
  start: string;
  end: string;
  startTime: string;
  endTime: string;
}

export interface DoorPasscode {
  id: string;
  slotNumber: number;
  code: string;
  label: string | null;
  confirmedOnLock: boolean;
  createdAt: string;
  isStale: boolean;
  linkedReservations: LinkedReservation[];
}
