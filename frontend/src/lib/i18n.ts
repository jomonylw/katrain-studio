import cn from "@/locales/cn.json";
import en from "@/locales/en.json";
import jp from "@/locales/jp.json";
import ko from "@/locales/ko.json";
import tw from "@/locales/tw.json";

export const LOCALES: Record<string, Record<string, string>> = {
  en,
  cn,
  tw,
  jp,
  ko,
};

export const LANGUAGE_NAMES: { code: string; label: string; short: string }[] = [
  { code: "en", label: "English", short: "EN" },
  { code: "cn", label: "简体中文", short: "简中" },
  { code: "tw", label: "繁體中文", short: "繁中" },
  { code: "jp", label: "日本語", short: "JP" },
  { code: "ko", label: "한국어", short: "KR" },
];

const CJK_RE = /[\u3000-\u303f\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/;

export function translate(
  lang: string,
  key: string,
  vars?: Record<string, string | number>,
  fallback?: string
): string {
  const dict = LOCALES[lang] || LOCALES.en;
  let template = dict[key] ?? LOCALES.en[key] ?? fallback ?? key;
  // Locale strings imported from the PO files sometimes embed line breaks meant for the
  // old Kivy layout; collapse them so they fit compact UI chips (CJK joins without a space).
  if (template.includes("\n")) {
    template = template.replace(/(\S*)\s*\n\s*(\S*)/g, (_match, before: string, after: string) =>
      CJK_RE.test(before) || CJK_RE.test(after) ? `${before}${after}` : `${before} ${after}`.trim()
    );
  }
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      template = template.replace(new RegExp(`\\{${k}(?::[^}]*)?\\}`, "g"), String(v));
    }
  }
  return template;
}
