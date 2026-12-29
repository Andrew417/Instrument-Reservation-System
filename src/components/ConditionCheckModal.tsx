import React, { useState, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useAuth } from "../contexts/AuthContext.tsx";
import {
  AlertCircle,
  AlertTriangle,
  Camera,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { getReservationInstrumentDisplayName } from "../lib/instrument-display";

export interface ConditionCheckModalProps {
  isOpen: boolean;
  onClose: () => void;
  reservation: any;
  onSaved: (updatedReservation: any) => void;
}

export const CONDITION_TAG_OPTIONS = [
  {
    id: "scratches_dents",
    ar: "خدوش أو انبعاجات",
    en: "Scratches or dents",
  },
  {
    id: "broken_missing_string",
    ar: "وتر مقطوع أو ناقص",
    en: "Broken or missing string",
  },
  {
    id: "sticky_key_loose_knob",
    ar: "مفتاح يعلق أو مقبض مرتخٍ",
    en: "Sticky key or loose knob",
  },
  {
    id: "missing_pedal_stand",
    ar: "دواسة أو حامل مفقود",
    en: "Missing pedal or stand",
  },
  {
    id: "pedal_not_working",
    ar: "الدواسة لا تعمل",
    en: "Pedal not working",
  },
  {
    id: "power_adapter_not_working",
    ar: "محول الكهرباء لا يعمل",
    en: "Power adapter not working",
  },
  {
    id: "power_adapter_missing",
    ar: "محول الكهرباء مفقود",
    en: "Power adapter missing",
  },
  {
    id: "damaged_cable",
    ar: "كابل تالف أو لا يعمل",
    en: "Damaged or non-working cable",
  },
  {
    id: "case_torn_zipper_broken",
    ar: "حقيبة الآلة ممزقة أو سحّابها تالف",
    en: "Instrument case torn or zipper broken",
  },
  {
    id: "stand_damaged_unstable",
    ar: "الحامل تالف أو غير ثابت",
    en: "Stand damaged or unstable",
  },
  {
    id: "loose_broken_part",
    ar: "قطعة مرتخية أو مكسورة",
    en: "Loose or broken part",
  },
  {
    id: "audio_jack_noise",
    ar: "مشكلة في مخرج الصوت",
    en: "Audio jack problem",
  },
  {
    id: "drum_skin_cymbal",
    ar: "جلد طبلة ممزق أو صاج مشروخ",
    en: "Torn drum head or cracked cymbal",
  },
];

export const ConditionCheckModal: React.FC<ConditionCheckModalProps> = ({
  isOpen,
  onClose,
  reservation,
  onSaved,
}) => {
  const { profile, sessionToken } = useAuth();
  const { i18n } = useTranslation();
  const isAr = i18n.language === "ar";
  const isAdmin = Boolean(
    profile?.role === "admin" ||
      profile?.role === "super_admin" ||
      profile?.isSuperAdmin,
  );
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [notes, setNotes] = useState("");
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [photoChanged, setPhotoChanged] = useState(false);
  const [removePhoto, setRemovePhoto] = useState(false);
  const [isDraggingPhoto, setIsDraggingPhoto] = useState(false);
  const [isProcessingPhoto, setIsProcessingPhoto] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;

    setSelectedTags(
      reservation?.condition_status === "reported_issues" &&
        reservation?.condition_tags
        ? reservation.condition_tags
            .split(",")
            .map((tag: string) => tag.trim())
            .filter((tag: string) =>
              CONDITION_TAG_OPTIONS.some((option) => option.id === tag),
            )
        : [],
    );
    setNotes(
      reservation?.condition_status === "reported_issues"
        ? reservation?.condition_notes || ""
        : "",
    );
    setPhotoUrl(
      reservation?.condition_status === "reported_issues"
        ? reservation?.condition_photo_url || null
        : null,
    );
    setPhotoChanged(false);
    setRemovePhoto(false);
    setIsDraggingPhoto(false);
    setIsProcessingPhoto(false);
    setErrorMsg(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }, [
    isOpen,
    reservation?.id,
    reservation?.condition_status,
    reservation?.condition_tags,
    reservation?.condition_notes,
    reservation?.condition_photo_url,
  ]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !reservation) return null;

  const handleToggleTag = (tagId: string) => {
    setSelectedTags((prev) =>
      prev.includes(tagId)
        ? prev.filter((tag) => tag !== tagId)
        : [...prev, tagId],
    );
  };

  const processPhotoFile = (file: File) => {
    setErrorMsg(null);
    if (!/^image\/(jpeg|jpg|png|webp|gif)$/i.test(file.type)) {
      setErrorMsg(
        isAr
          ? "يرجى اختيار صورة صالحة (PNG، JPG، WebP، GIF)."
          : "Please select a valid image file (PNG, JPG, WebP, or GIF).",
      );
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setErrorMsg(
        isAr
          ? "يجب أن يكون حجم الصورة أقل من 10 ميجابايت."
          : "Image must be smaller than 10MB.",
      );
      return;
    }

    setIsProcessingPhoto(true);
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        try {
          const MAX_DIM = 1200;
          let { width, height } = img;
          if (width > MAX_DIM || height > MAX_DIM) {
            if (width > height) {
              height = Math.round((height * MAX_DIM) / width);
              width = MAX_DIM;
            } else {
              width = Math.round((width * MAX_DIM) / height);
              height = MAX_DIM;
            }
          }
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            setErrorMsg(
              isAr ? "تعذرت معالجة الصورة." : "Failed to process image.",
            );
            setIsProcessingPhoto(false);
            return;
          }
          ctx.drawImage(img, 0, 0, width, height);
          const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
          setPhotoUrl(dataUrl);
          setPhotoChanged(true);
          setRemovePhoto(false);
        } catch {
          setErrorMsg(
            isAr ? "تعذرت معالجة الصورة." : "Failed to resize image.",
          );
        } finally {
          setIsProcessingPhoto(false);
        }
      };
      img.onerror = () => {
        setErrorMsg(isAr ? "تعذر قراءة الصورة." : "Failed to decode image.");
        setIsProcessingPhoto(false);
      };
      img.src = reader.result as string;
    };
    reader.onerror = () => {
      setErrorMsg(isAr ? "تعذر قراءة ملف الصورة." : "Failed to read image file.");
      setIsProcessingPhoto(false);
    };
    reader.readAsDataURL(file);
  };

  const handleRemovePhoto = () => {
    setPhotoUrl(null);
    setPhotoChanged(false);
    setRemovePhoto(true);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (selectedTags.length === 0 && !notes.trim() && !photoUrl) {
      setErrorMsg(
        isAr
          ? "اختر مشكلة أو اكتب وصفاً أو أرفق صورة قبل الإرسال."
          : "Select a problem, add a note, or attach a photo before submitting.",
      );
      return;
    }

    setSubmitting(true);
    try {
      const payload: Record<string, any> = {
        notes: notes.trim() || null,
        tags: selectedTags.join(","),
      };
      if (removePhoto) {
        payload.removePhoto = true;
      } else if (photoChanged && photoUrl) {
        payload.photoUrl = photoUrl;
      }

      const res = await fetch(
        `/api/reservations/${reservation.id}/condition-check`,
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${sessionToken || ""}`,
          },
          body: JSON.stringify(payload),
        },
      );

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to save problem report.");
      }

      onSaved(data.reservation);
      onClose();
    } catch (err: any) {
      setErrorMsg(err.message || "Failed to save problem report.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[115] bg-stone-900/60 backdrop-blur-xs flex items-stretch sm:items-center justify-center p-0 sm:p-4">
      <div
        id="condition-check-modal"
        className="bg-stone-50 sm:rounded-3xl sm:border sm:border-stone-200 shadow-2xl w-full sm:max-w-xl z-10 flex flex-col h-full sm:h-auto sm:max-h-[90vh] overflow-hidden pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
        dir={isAr ? "rtl" : "ltr"}
      >
        <div className="shrink-0 bg-stone-900 text-white px-4 sm:px-5 py-3 sm:py-3.5 flex items-center justify-between border-b border-stone-800">
          <div className="flex items-center gap-3 min-w-0">
            <AlertTriangle className="w-5 h-5 text-amber-300 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-white leading-tight">
                {isAr
                  ? "الإبلاغ عن مشكلة في الآلة"
                  : "Report an Instrument Problem"}
              </h2>
              <p className="text-[11px] text-stone-300 truncate mt-0.5">
                {getReservationInstrumentDisplayName(reservation, isAdmin) ||
                  (isAr ? "الآلة" : "Instrument")}
              </p>
            </div>
          </div>
          <button
            id="btn-close-condition-modal"
            type="button"
            onClick={onClose}
            aria-label={isAr ? "إغلاق" : "Close"}
            className="w-9 h-9 flex items-center justify-center rounded-xl bg-stone-800 text-stone-300 hover:text-white hover:bg-stone-700 transition cursor-pointer border border-stone-700 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-4">
            <p className="text-sm text-stone-700 leading-relaxed">
              {isAr
                ? "هل لاحظت مشكلة عند استلام الآلة؟ اختر كل ما ينطبق أو اكتب وصفاً. لا حاجة لإرسال تقرير إذا لم توجد مشكلة."
                : "Notice a problem when picking up the instrument? Select any that apply or describe it below. No report is needed if everything is fine."}
            </p>

            {errorMsg && (
              <div
                id="condition-error-banner"
                role="alert"
                className="bg-red-50 border border-red-200 rounded-xl p-3 text-red-900 flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <span className="text-xs font-medium">{errorMsg}</span>
              </div>
            )}

            <fieldset className="bg-white rounded-2xl border border-stone-200 p-3.5 space-y-3">
              <legend className="px-1 text-xs font-bold text-stone-800">
                {isAr
                  ? "ما المشكلة؟ (اختر كل ما ينطبق)"
                  : "What is the problem? (Select all that apply)"}
              </legend>
              <div className="flex flex-wrap gap-2">
                {CONDITION_TAG_OPTIONS.map((tag) => {
                  const isSelected = selectedTags.includes(tag.id);
                  return (
                    <button
                      key={tag.id}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => handleToggleTag(tag.id)}
                      className={`px-3 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer touch-manipulation ${
                        isSelected
                          ? "bg-amber-100 border-amber-700 text-amber-950"
                          : "bg-stone-50 border-stone-200 text-stone-700 hover:bg-amber-50 hover:border-amber-300"
                      }`}
                    >
                      {isAr ? tag.ar : tag.en}
                    </button>
                  );
                })}
              </div>
            </fieldset>

            <div className="bg-white rounded-2xl border border-stone-200 p-3.5 space-y-2">
              <label
                htmlFor="condition-problem-notes"
                className="block text-xs font-bold text-stone-800"
              >
                {isAr ? "تفاصيل إضافية" : "Additional details"}
                <span className="font-normal text-stone-500">
                  {isAr ? " (اختياري)" : " (optional)"}
                </span>
              </label>
              <textarea
                id="condition-problem-notes"
                rows={3}
                maxLength={2000}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={
                  isAr
                    ? "صف المشكلة أو اذكر مشكلة أخرى..."
                    : "Describe the problem or report something else..."
                }
                className="w-full bg-stone-50 border border-stone-200 rounded-xl px-3.5 py-2.5 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-amber-700/40 focus:border-amber-700 transition resize-y placeholder:text-stone-400"
              />
            </div>

            {/* Optional Photo Upload */}
            <div className="bg-white rounded-2xl border border-stone-200 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-bold text-stone-800 flex items-center gap-1.5">
                  <Camera className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                  <span>
                    {isAr ? "إرفاق صورة" : "Attach a photo"}
                    <span className="font-normal text-stone-500">
                      {isAr ? " (اختياري)" : " (optional)"}
                    </span>
                  </span>
                </label>
                {photoUrl && (
                  <button
                    type="button"
                    onClick={handleRemovePhoto}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-700 hover:text-red-900 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3 shrink-0" />
                    <span>{isAr ? "إزالة الصورة" : "Remove photo"}</span>
                  </button>
                )}
              </div>

              <input
                ref={fileInputRef}
                id="condition-problem-photo-input"
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) processPhotoFile(file);
                }}
                className="hidden"
              />

              {photoUrl ? (
                <div className="relative rounded-xl overflow-hidden border border-stone-200 bg-stone-900/5">
                  <img
                    src={photoUrl}
                    alt={isAr ? "معاينة صورة المشكلة" : "Issue report preview"}
                    className="w-full max-h-52 object-contain bg-stone-100"
                  />
                  <div className="p-2 flex items-center justify-end gap-2 bg-stone-50 border-t border-stone-200">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-stone-100 border border-stone-200 text-stone-700 text-[11px] font-semibold cursor-pointer"
                    >
                      <Upload className="w-3 h-3 shrink-0" />
                      <span>{isAr ? "تغيير الصورة" : "Change photo"}</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div
                  id="condition-photo-dropzone"
                  onClick={() => fileInputRef.current?.click()}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setIsDraggingPhoto(true);
                  }}
                  onDragLeave={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setIsDraggingPhoto(false);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setIsDraggingPhoto(false);
                    const file = e.dataTransfer.files?.[0];
                    if (file) processPhotoFile(file);
                  }}
                  className={`border-2 border-dashed rounded-xl p-4 text-center cursor-pointer transition flex flex-col items-center justify-center gap-1.5 select-none ${
                    isDraggingPhoto
                      ? "border-amber-600 bg-amber-50/90"
                      : "border-stone-300 bg-stone-50 hover:border-amber-600 hover:bg-amber-50/40"
                  }`}
                >
                  {isProcessingPhoto ? (
                    <RefreshCw className="w-5 h-5 text-amber-700 animate-spin" />
                  ) : (
                    <Upload className="w-5 h-5 text-amber-700" />
                  )}
                  <span className="text-xs font-semibold text-stone-700">
                    {isProcessingPhoto
                      ? isAr
                        ? "جارٍ معالجة الصورة..."
                        : "Processing photo..."
                      : isAr
                        ? "اضغط لالتقاط أو رفع صورة (أو اسحب وأفلت)"
                        : "Tap to take or upload a photo (or drag & drop)"}
                  </span>
                  <span className="text-[10px] text-stone-500">
                    {isAr
                      ? "PNG، JPG، WebP، GIF — يتم تصغيرها تلقائياً"
                      : "PNG, JPG, WebP, or GIF — automatically compressed"}
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="shrink-0 flex items-center gap-2 p-3 sm:px-5 sm:pb-4 border-t border-stone-200 bg-white">
            <button
              type="button"
              onClick={onClose}
              className="py-2.5 px-4 bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-bold rounded-xl transition cursor-pointer"
            >
              {isAr ? "إلغاء" : "Cancel"}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="flex-1 py-2.5 px-4 rounded-xl text-xs font-bold text-white transition bg-amber-700 hover:bg-amber-800 disabled:opacity-50 cursor-pointer"
            >
              {submitting
                ? isAr
                  ? "جارٍ الإرسال..."
                  : "Submitting..."
                : isAr
                  ? "إرسال البلاغ"
                  : "Submit Problem Report"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
