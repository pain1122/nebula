import { normalizeProductLocale } from "../preferences/localization";
import { useEffect, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { articleLanguages, isArticleLanguage, type ArticleLanguage } from "../content/audience";

export const articleAudienceViewEnabled = () => import.meta.env.VITE_ARTICLE_AUDIENCE_VIEW === "1";
export const articleLanguagePresenceEnabled = () =>
  import.meta.env.VITE_ARTICLE_LANGUAGE_PRESENCE === "1";
const key = "checkupino.articleAudience.v1";
const subscribers = new Set<() => void>();
let memory: ArticleLanguage | null = null;
let memoryOnly = false;
const subscribe = (callback: () => void) => {
  subscribers.add(callback);
  return () => {
    subscribers.delete(callback);
  };
};
const current = (): ArticleLanguage | null => {
  if (memoryOnly) return memory;
  try {
    const stored = window.sessionStorage.getItem(key);
    return isArticleLanguage(stored) ? stored : null;
  } catch {
    return memory;
  }
};
const set = (language: ArticleLanguage) => {
  if (
    !articleAudienceViewEnabled() ||
    articleLanguagePresenceEnabled() ||
    !isArticleLanguage(language)
  )
    return;
  memory = language;
  try {
    window.sessionStorage.setItem(key, language);
  } catch {
    memoryOnly = true;
  }
  for (const callback of subscribers) callback();
};
export function useArticleAudience() {
  const { i18n } = useTranslation();
  const preferred = normalizeProductLocale(i18n.resolvedLanguage);
  const chosen = useSyncExternalStore(subscribe, current, () => null);
  const enabled = articleAudienceViewEnabled();
  const panelLanguageOnly = enabled && articleLanguagePresenceEnabled();
  // Pin the initial reader preference once, including when the first audience
  // matches the panel. Later panel switches affect labels only.
  useEffect(() => {
    if (enabled && !panelLanguageOnly && !current()) set(preferred);
  }, [enabled, panelLanguageOnly, preferred]);
  const labelQuery: { readonly label_language?: ArticleLanguage } = enabled
    ? { label_language: preferred }
    : {};
  return {
    enabled,
    panelLanguageOnly,
    language: enabled
      ? panelLanguageOnly
        ? preferred
        : (chosen ?? preferred)
      : preferred === "fa"
        ? "fa"
        : "en",
    labelLanguage: preferred,
    labelQuery,
    setLanguage: set,
    languages: articleLanguages,
  } as const;
}
