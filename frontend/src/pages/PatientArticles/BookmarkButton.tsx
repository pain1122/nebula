import { useArticleAudience } from "../../modules/checkupino/patientArticles/audienceView";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useShellAuth } from "../../Layouts/ShellAuthContext";
import {
  useArticleBookmarksQuery,
  useSaveArticleBookmarkMutation,
} from "../../modules/checkupino/patientArticles/api";

export default function BookmarkButton({ articleId }: { readonly articleId: string }) {
  const { t } = useTranslation();
  const { userProfile } = useShellAuth();
  const { enabled, language } = useArticleAudience();
  const read = useArticleBookmarksQuery(enabled ? language : undefined);
  const [save, mutation] = useSaveArticleBookmarkMutation();
  const [failed, setFailed] = useState(false);
  const active = useRef<{ abort(): void } | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  const ready = !read.isError && !read.isFetching && read.currentData?.owner_id === userProfile?.id;
  const saved = ready && read.currentData?.article_ids.includes(articleId) === true;
  const label = t(saved ? "patientArticles.unsave" : "patientArticles.save");
  return (
    <span>
      <button
        type="button"
        className="btn btn-soft-primary btn-sm"
        aria-label={label}
        aria-pressed={saved}
        disabled={!ready || mutation.isLoading}
        title={ready ? label : t("patientArticles.savedUnavailable")}
        onClick={async () => {
          if (!ready || active.current) return;
          setFailed(false);
          const request = save({ articleId, saved: !saved, ...(enabled ? { language } : {}) });
          active.current = request;
          try {
            await request.unwrap();
          } catch {
            setFailed(true);
          } finally {
            active.current = null;
          }
        }}
      >
        <i
          className={`article-bookmark-icon me-1 ${saved ? "ri-bookmark-fill" : "ri-bookmark-line"}`}
          aria-hidden="true"
        />
        <span className="article-bookmark-label">{label}</span>
      </button>
      {failed && (
        <output className="small text-danger d-block mt-1">
          {t("patientArticles.saveFailed")}
        </output>
      )}
    </span>
  );
}
