import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import ArticlePdfPanel, { documentUrl } from "./ArticlePdfPanel";
import { usePatientArticleDocumentsQuery } from "./api";
import type { PatientArticleDocument } from "./api";

vi.mock("./api", () => ({ usePatientArticleDocumentsQuery: vi.fn<typeof usePatientArticleDocumentsQuery>() }));
vi.mock("../content/PdfFlipbook", () => ({
  default: ({ source, byteLimit }: { source: { title: string; bytes: Uint8Array }; byteLimit: number }) =>
    <div data-testid="book">{source.title}:{source.bytes.length}:{byteLimit}</div>,
}));

const articleId = "01j00000000000000000000003";
const versionId = "01j00000000000000000000004";
const releaseId = "01j00000000000000000000005";
const docId = "01j00000000000000000000006";
const bytes = new TextEncoder().encode("%PDF-1.4");
const doc: PatientArticleDocument = {
  id: docId, title: "Synthetic booklet", size_bytes: bytes.length,
  content_path: `/api/my/articles/${articleId}/documents/${docId}?version_id=${versionId}&release_id=${releaseId}&language=en`,
};

describe("version-bound patient PDF panel", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

  it("rejects remote, mismatched article or version and different language paths", () => {
    expect(documentUrl(doc, articleId, versionId, "en")).toContain(doc.content_path);
    expect(() => documentUrl({...doc,content_path:"https://bad.invalid/a.pdf"},articleId,versionId,"en")).toThrow("Document path rejected");
    expect(() => documentUrl(doc,releaseId,versionId,"en")).toThrow("Document path rejected");
    expect(() => documentUrl(doc,articleId,releaseId,"en")).toThrow("Document path rejected");
    expect(() => documentUrl(doc,articleId,versionId,"fa")).toThrow("Document path rejected");
  });

  it("binds hospital-prefixed article, version, release and PDF IDs to the same owner", () => {
    const owner = "h01j00000000000000000000002_";
    const foreign = "h01j00000000000000000000001_";
    const local = { ...doc, id: owner + docId,
      content_path: `/api/my/articles/${owner + articleId}/documents/${owner + docId}?version_id=${owner + versionId}&release_id=${owner + releaseId}&language=ar` };
    expect(documentUrl(local, owner + articleId, owner + versionId, "ar")).toContain(local.content_path);
    expect(() => documentUrl(local, owner + articleId, foreign + versionId, "ar")).toThrow();
    expect(() => documentUrl({...local, id:docId}, owner + articleId, owner + versionId, "ar")).toThrow();
    expect(() => documentUrl({...local, content_path:local.content_path.replace(owner + releaseId, foreign + releaseId)}, owner + articleId, owner + versionId, "ar")).toThrow();
    expect(() => documentUrl({...local, content_path:local.content_path.replace(owner + releaseId, releaseId)}, owner + articleId, owner + versionId, "ar")).toThrow();
    expect(() => documentUrl(local, owner + articleId, owner + versionId, "fa")).toThrow();
  });
  const pdfResponse=()=>new Response(bytes,{headers:{"Content-Type":"application/pdf","Content-Length":String(bytes.length)}});

  it("auto-opens the sole exact private document without a heading or selection button", async () => {
    vi.mocked(usePatientArticleDocumentsQuery).mockReturnValue({currentData:[doc],isError:false} as never);
    const fetchMock=vi.fn<typeof fetch>().mockImplementation(async ()=>pdfResponse());
    vi.stubGlobal("fetch",fetchMock);
    render(<ArticlePdfPanel articleId={articleId} versionId={versionId} language="en" />);
    await screen.findByTestId("book");
    expect(screen.getByTestId("book")).toHaveTextContent(doc.title+":"+bytes.length+":"+(50*1024*1024));
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("heading")).toBeNull();
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(expect.stringContaining(doc.content_path),expect.objectContaining({credentials:"include",redirect:"error",cache:"no-store"}));
  });

  it("opens only the first released PDF by default, retains multiple-document selection, and aborts prior fetch", async () => {
    const secondId = "01j00000000000000000000007";
    const second = {...doc, id:secondId, title:"Second booklet",content_path:doc.content_path.replace(docId,secondId)};
    vi.mocked(usePatientArticleDocumentsQuery).mockReturnValue({currentData:[doc,second],isError:false} as never);
    const fetchMock=vi.fn<typeof fetch>().mockImplementation(async ()=>pdfResponse());
    vi.stubGlobal("fetch",fetchMock);
    render(<ArticlePdfPanel articleId={articleId} versionId={versionId} language="en" />);
    expect(await screen.findByTestId("book")).toHaveTextContent(doc.title);
    expect(screen.getByRole("button",{name:doc.title})).toHaveAttribute("aria-pressed","true");
    expect(screen.getByRole("button",{name:second.title})).toHaveAttribute("aria-pressed","false");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button",{name:second.title}));
    await waitFor(()=>expect(screen.getByTestId("book")).toHaveTextContent(second.title));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    expect(fetchMock).toHaveBeenLastCalledWith(expect.stringContaining(second.content_path),expect.objectContaining({credentials:"include",redirect:"error",cache:"no-store"}));
    expect(screen.getByRole("button",{name:second.title})).toHaveAttribute("aria-pressed","true");
    fireEvent.click(screen.getByRole("button",{name:second.title}));
    expect(screen.getByTestId("book")).toHaveTextContent(second.title);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("resets the selected document and suppresses stale content for another article-language binding", async () => {
    const secondId = "01j00000000000000000000007";
    const second = {...doc, id:secondId, title:"Second booklet",content_path:doc.content_path.replace(docId,secondId)};
    const arabicDocs = [doc,second].map(item=>({...item,title:item.title+" AR",content_path:item.content_path.replace("language=en","language=ar")}));
    vi.mocked(usePatientArticleDocumentsQuery).mockReturnValue({currentData:[doc,second],isError:false} as never);
    const fetchMock=vi.fn<typeof fetch>().mockImplementation(async ()=>pdfResponse());
    vi.stubGlobal("fetch",fetchMock);
    const view=render(<ArticlePdfPanel articleId={articleId} versionId={versionId} language="en" />);
    expect(await screen.findByTestId("book")).toHaveTextContent(doc.title);
    fireEvent.click(screen.getByRole("button",{name:second.title}));
    await waitFor(()=>expect(screen.getByTestId("book")).toHaveTextContent(second.title));
    vi.mocked(usePatientArticleDocumentsQuery).mockReturnValue({currentData:arabicDocs,isError:false} as never);
    view.rerender(<ArticlePdfPanel articleId={articleId} versionId={versionId} language="ar" />);
    expect(screen.queryByTestId("book")).toBeNull();
    expect(await screen.findByTestId("book")).toHaveTextContent(doc.title+" AR");
    expect(fetchMock).toHaveBeenLastCalledWith(expect.stringContaining(arabicDocs[0].content_path),expect.objectContaining({credentials:"include"}));
  });

  it("uses Arabic booklet controls while retaining the selected English source document", async () => {
    const instance = Object.assign(createInstance(), {
      reportNamespaces: { addUsedNamespaces: () => {}, getUsedNamespaces: () => [] },
    });
    await instance.init({ lng: "ar", resources: { ar: { translation: { label: "العربية" } } } });
    vi.mocked(usePatientArticleDocumentsQuery).mockReturnValue({currentData:[doc],isError:false} as never);
    vi.stubGlobal("fetch",vi.fn<typeof fetch>().mockImplementation(async ()=>pdfResponse()));
    render(<I18nextProvider i18n={instance}>
      <ArticlePdfPanel articleId={articleId} versionId={versionId} language="en" />
    </I18nextProvider>);
    expect(screen.getByRole("region", { name: "الكتيبات التعليمية" })).toHaveAttribute("dir", "rtl");
    expect(await screen.findByTestId("book")).toHaveTextContent(doc.title);
    expect(usePatientArticleDocumentsQuery).toHaveBeenLastCalledWith(
      { id: articleId, versionId, language: "en" }, expect.anything(),
    );
  });

  it("refuses HTML and does not render the reader", async () => {
    vi.mocked(usePatientArticleDocumentsQuery).mockReturnValue({currentData:[doc],isError:false} as never);
    vi.stubGlobal("fetch",vi.fn<typeof fetch>().mockResolvedValue(new Response("<html>",{headers:{"Content-Type":"text/html","Content-Length":"6"}})));
    render(<ArticlePdfPanel articleId={articleId} versionId={versionId} language="en" />);
    await waitFor(()=>expect(screen.getByRole("alert")).toHaveTextContent("unavailable"));
    expect(screen.queryByTestId("book")).toBeNull();
  });

  it("does not show a booklet interface for empty or disabled releases", () => {
    vi.mocked(usePatientArticleDocumentsQuery).mockReturnValue({currentData:[],isError:false} as never);
    render(<ArticlePdfPanel articleId={articleId} versionId={versionId} language="en" />);
    expect(screen.queryByRole("region",{name:"Educational booklets"})).toBeNull();
  });
});
