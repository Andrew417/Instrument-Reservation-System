import { useState, useEffect, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { adminFetch } from "../../lib/auth-helpers";
import { parseJsonSafe } from "../../lib/safe-fetch";
import type { DoorPasscode } from "../../lib/door-passcode";

export const MAX_DOOR_PASSCODES = 10;

export function useDoorPasscodes() {
  const { t } = useTranslation();
  const [passcodes, setPasscodes] = useState<DoorPasscode[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const fetchPasscodes = useCallback(
    async (options: { silent?: boolean } = {}) => {
      if (!options.silent) {
        setIsLoading(true);
      }
      setError(null);
      try {
        const res = await adminFetch("/door-passcodes");
        const parsed = await parseJsonSafe<{
          success?: boolean;
          passcodes?: DoorPasscode[];
          error?: string;
        }>(res);
        if (!parsed.ok || !parsed.data?.success) {
          throw new Error(
            parsed.data?.error || t("admin.doorPasscodes.errors.loadFailed"),
          );
        }
        setPasscodes(parsed.data.passcodes ?? []);
      } catch (err: any) {
        setError(err?.message || t("admin.doorPasscodes.errors.loadFailed"));
      } finally {
        if (!options.silent) {
          setIsLoading(false);
        }
      }
    },
    [t],
  );

  useEffect(() => {
    fetchPasscodes();
  }, [fetchPasscodes]);

  const reload = useCallback(() => fetchPasscodes(), [fetchPasscodes]);

  const clearActionError = useCallback(() => {
    setActionError(null);
  }, []);

  const generate = useCallback(
    async (length: number = 6): Promise<boolean> => {
      setIsGenerating(true);
      setActionError(null);
      try {
        const res = await adminFetch("/door-passcodes", {
          method: "POST",
          body: JSON.stringify({ length }),
        });
      const parsed = await parseJsonSafe<{
        success?: boolean;
        error?: string;
      }>(res);

      if (!parsed.ok || !parsed.data?.success) {
        if (res.status === 409) {
          setActionError(t("admin.doorPasscodes.errors.allSlotsUsed"));
        } else {
          setActionError(
            parsed.data?.error || t("admin.doorPasscodes.errors.generateFailed"),
          );
        }
        return false;
      }

      await fetchPasscodes({ silent: true });
      return true;
    } catch {
      setActionError(t("admin.doorPasscodes.errors.generateFailed"));
      return false;
    } finally {
      setIsGenerating(false);
    }
  }, [fetchPasscodes, t]);

  const updateLabel = useCallback(
    async (id: string, label: string): Promise<boolean> => {
      setActionError(null);
      try {
        const res = await adminFetch(`/door-passcodes/${id}`, {
          method: "PUT",
          body: JSON.stringify({ label }),
        });
        const parsed = await parseJsonSafe<{
          success?: boolean;
          error?: string;
        }>(res);

        if (!parsed.ok || !parsed.data?.success) {
          setActionError(
            parsed.data?.error || t("admin.doorPasscodes.errors.saveFailed"),
          );
          return false;
        }

        await fetchPasscodes({ silent: true });
        return true;
      } catch {
        setActionError(t("admin.doorPasscodes.errors.saveFailed"));
        return false;
      }
    },
    [fetchPasscodes, t],
  );

  const updateConfirmed = useCallback(
    async (id: string, confirmedOnLock: boolean): Promise<boolean> => {
      setActionError(null);
      try {
        const res = await adminFetch(`/door-passcodes/${id}`, {
          method: "PUT",
          body: JSON.stringify({ confirmedOnLock }),
        });
        const parsed = await parseJsonSafe<{
          success?: boolean;
          error?: string;
        }>(res);

        if (!parsed.ok || !parsed.data?.success) {
          setActionError(
            parsed.data?.error || t("admin.doorPasscodes.errors.saveFailed"),
          );
          return false;
        }

        await fetchPasscodes({ silent: true });
        return true;
      } catch {
        setActionError(t("admin.doorPasscodes.errors.saveFailed"));
        return false;
      }
    },
    [fetchPasscodes, t],
  );

  const remove = useCallback(
    async (id: string): Promise<boolean> => {
      setActionError(null);
      try {
        const res = await adminFetch(`/door-passcodes/${id}`, {
          method: "DELETE",
        });
        const parsed = await parseJsonSafe<{
          success?: boolean;
          error?: string;
        }>(res);

        if (!parsed.ok || !parsed.data?.success) {
          setActionError(
            parsed.data?.error || t("admin.doorPasscodes.errors.deleteFailed"),
          );
          return false;
        }

        await fetchPasscodes({ silent: true });
        return true;
      } catch {
        setActionError(t("admin.doorPasscodes.errors.deleteFailed"));
        return false;
      }
    },
    [fetchPasscodes, t],
  );

  const usedCount = passcodes.length;
  const isFull = usedCount >= MAX_DOOR_PASSCODES;

  return {
    passcodes,
    isLoading,
    isGenerating,
    error,
    actionError,
    clearActionError,
    reload,
    generate,
    updateLabel,
    updateConfirmed,
    remove,
    usedCount,
    isFull,
  };
}
