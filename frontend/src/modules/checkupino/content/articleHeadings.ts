export type ArticleHeading = { id: string; title: string; level: string };

export function indexArticleHeadings(body: HTMLTemplateElement, prefix = "article-section") {
  const headings: ArticleHeading[] = [];
  for (const heading of body.content.querySelectorAll("h2, h3, h4")) {
    const title = heading.textContent.replace(/\s+/g, " ").trim();
    if (!title) continue;
    const id = prefix + "-" + (headings.length + 1);
    heading.id = id;
    heading.setAttribute("tabindex", "-1");
    headings.push({ id, title, level: heading.localName });
  }
  return { headings, html: body.innerHTML };
}

// Mirror the approved Sapiba display cleanup for previews of unsaved editor text.
export function withoutSapibaContents(html: string): string {
  const body = html.replace(/<h4>[ \t\r\n]*فهرست مطالب[ \t\r\n]*<\/h4>/g, "");
  return body === html
    ? html
    : body.replace(/^([ \t]*)فهرست(?=[ \t]*\r?\n[ \t\r\n]*<(?:h[234]|p)>)/gm, "$1");
}
