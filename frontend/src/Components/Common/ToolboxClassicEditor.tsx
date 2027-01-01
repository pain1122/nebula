import { useState, useMemo, useRef, type ComponentProps } from "react";
import { CKEditor } from "@ckeditor/ckeditor5-react";
import {
  Autoformat,
  BlockQuote,
  Bold,
  ClassicEditor,
  Essentials,
  Fullscreen,
  Heading,
  Image,
  ImageCaption,
  ImageStyle,
  ImageToolbar,
  ImageUpload,
  Indent,
  Italic,
  Link,
  List,
  MediaEmbed,
  Paragraph,
  PasteFromOffice,
  Table,
  TableToolbar,
  Underline,
  type EditorConfig,
  Plugin,
  ButtonView,
} from "ckeditor5";
import arabic from "ckeditor5/translations/ar.js";
import persian from "ckeditor5/translations/fa.js";

import "ckeditor5/ckeditor5.css";
import "./ToolboxClassicEditor.css";
export type { ClassicEditor, ClipboardPipeline } from "ckeditor5";

const fullscreen = { menuBar: { isVisible: false } };
const persianTranslations = {
  fa: {
    ...persian.fa,
    dictionary: {
      ...persian.fa.dictionary,
      "Enter fullscreen mode": "ورود به حالت تمام‌صفحه",
      "Leave fullscreen mode": "خروج از حالت تمام‌صفحه",
      "Toggle fullscreen mode": "تغییر حالت تمام‌صفحه",
    },
  },
};

export const toolboxClassicEditorConfig = {
  image: {
    toolbar: [
      "imageTextAlternative",
      "toggleImageCaption",
      "imageStyle:inline",
      "imageStyle:block",
      "imageStyle:side",
    ],
  },
  licenseKey: "GPL",
  fullscreen,
  plugins: [
    Autoformat,
    BlockQuote,
    Bold,
    Essentials,
    Fullscreen,
    Heading,
    Image,
    ImageCaption,
    ImageStyle,
    ImageToolbar,
    ImageUpload,
    Indent,
    Italic,
    Link,
    List,
    MediaEmbed,
    Paragraph,
    PasteFromOffice,
    Table,
    TableToolbar,
  ],
  table: {
    contentToolbar: ["tableColumn", "tableRow", "mergeTableCells"],
  },
  toolbar: [
    "fullscreen",
    "|",
    "undo",
    "redo",
    "|",
    "heading",
    "|",
    "bold",
    "italic",
    "link",
    "|",
    "bulletedList",
    "numberedList",
    "|",
    "outdent",
    "indent",
    "|",
    "blockQuote",
    "insertTable",
    "mediaEmbed",
  ],
} satisfies EditorConfig;

type ToolboxClassicEditorProps = Pick<
  ComponentProps<typeof CKEditor>,
  "data" | "onChange" | "onReady"
>;

const ToolboxClassicEditor = (props: ToolboxClassicEditorProps) => (
  <CKEditor editor={ClassicEditor} config={toolboxClassicEditorConfig} {...props} />
);

export default ToolboxClassicEditor;

export const questionnaireEditorConfig = (
  locale: "en" | "fa" | "ar",
  contentLocale: "en" | "fa" | "ar" = locale,
) =>
  ({
    licenseKey: "GPL",
    fullscreen,
    plugins: [
      Essentials,
      Paragraph,
      Heading,
      Bold,
      Italic,
      Underline,
      List,
      BlockQuote,
      Link,
      Fullscreen,
    ],
    toolbar: [
      "fullscreen",
      "|",
      "undo",
      "redo",
      "|",
      "heading",
      "|",
      "bold",
      "italic",
      "underline",
      "|",
      "bulletedList",
      "numberedList",
      "blockQuote",
      "link",
    ],
    heading: {
      options: [
        { model: "paragraph", title: "Paragraph", class: "ck-heading_paragraph" },
        { model: "heading1", view: "h2", title: "Heading 1", class: "ck-heading_heading1" },
        { model: "heading2", view: "h3", title: "Heading 2", class: "ck-heading_heading2" },
        { model: "heading3", view: "h4", title: "Heading 3", class: "ck-heading_heading3" },
      ],
    },
    language: { ui: locale, content: contentLocale },
    translations: locale === "fa" ? [persianTranslations] : locale === "ar" ? [arabic] : undefined,
    link: { defaultProtocol: "https://", allowedProtocols: ["http", "https", "mailto", "tel"] },
  }) satisfies EditorConfig;

type QuestionnaireClassicEditorProps = Pick<
  ComponentProps<typeof CKEditor>,
  "data" | "onChange" | "onReady" | "onError" | "disabled"
> & { readonly locale: "en" | "fa" | "ar"; readonly contentLocale?: "en" | "fa" | "ar" };
export function QuestionnaireClassicEditor({
  locale,
  contentLocale: selectedLocale,
  ...props
}: QuestionnaireClassicEditorProps) {
  // Native document language is independent of the flag-owned UI direction.
  const [contentLocale] = useState(() => {
    const template = document.createElement("template");
    template.innerHTML = props.data ?? "";
    const firstLetter = template.content.textContent?.match(/\p{Letter}/u)?.[0];
    return firstLetter ? (/[\u0590-\u08ff]/u.test(firstLetter) ? "fa" : "en") : locale;
  });
  return (
    <CKEditor
      editor={ClassicEditor}
      config={questionnaireEditorConfig(locale, selectedLocale ?? contentLocale)}
      disableWatchdog
      {...props}
    />
  );
}

export function ArticleClassicEditor({
  locale,
  contentLocale,
  onBrowse,
  ...props
}: QuestionnaireClassicEditorProps & { readonly onBrowse: (editor: ClassicEditor) => void }) {
  const browse = useRef(onBrowse);
  browse.current = onBrowse;
  const config = useMemo<EditorConfig>(() => {
    class ArticleFileManager extends Plugin {
      init() {
        this.editor.ui.componentFactory.add("articleFileManager", (uiLocale) => {
          const button = new ButtonView(uiLocale);
          button.set({
            label: locale === "fa" ? "مدیریت فایل" : locale === "ar" ? "إدارة الملفات" : "File Manager",
            withText: true,
            tooltip: true,
          });
          button.on("execute", () => browse.current(this.editor as ClassicEditor));
          return button;
        });
      }
    }
    const base = questionnaireEditorConfig(locale, contentLocale);
    return {
      ...base,
      plugins: [...base.plugins, Image, ImageCaption, ImageStyle, ImageToolbar, ArticleFileManager],
      image: {
        toolbar: [
          "imageTextAlternative",
          "toggleImageCaption",
          "imageStyle:inline",
          "imageStyle:block",
          "imageStyle:side",
        ],
      },
      toolbar: ["articleFileManager", "|", ...base.toolbar],
    };
  }, [locale, contentLocale]);
  return <CKEditor editor={ClassicEditor} config={config} disableWatchdog {...props} />;
}
