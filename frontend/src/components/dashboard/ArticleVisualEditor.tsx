'use client';
import { BlockTypeSelect, BoldItalicUnderlineToggles, CreateLink, headingsPlugin, imagePlugin, InsertImage, linkDialogPlugin, linkPlugin, ListsToggle, listsPlugin, markdownShortcutPlugin, MDXEditor, quotePlugin, Separator, thematicBreakPlugin, toolbarPlugin, UndoRedo, type MDXEditorMethods } from '@mdxeditor/editor';
import type { Ref } from 'react';
import { articleImageSource } from '@/components/magazine/ArticleMarkdown';
import '@mdxeditor/editor/style.css';
import './article-editor.css';

const translations: Record<string, string> = {
  'toolbar.undo': 'واگرد', 'toolbar.redo': 'انجام دوباره', 'toolbar.bold': 'پررنگ', 'toolbar.removeBold': 'حذف پررنگ', 'toolbar.italic': 'مورب', 'toolbar.removeItalic': 'حذف مورب',
  'toolbar.blockTypes.paragraph': 'پاراگراف', 'toolbar.blockTypes.quote': 'نقل‌قول', 'toolbar.blockTypeSelect.selectBlockTypeTooltip': 'نوع متن', 'toolbar.blockTypeSelect.placeholder': 'نوع متن',
  'toolbar.blockTypes.heading': 'تیتر {{level}}', 'toolbar.bulletedList': 'فهرست نقطه‌ای', 'toolbar.numberedList': 'فهرست شماره‌دار', 'toolbar.link': 'افزودن لینک', 'toolbar.image': 'درج تصویر',
  'uploadImage.dialogTitle': 'درج یا ویرایش تصویر', 'uploadImage.uploadInstructions': 'بارگذاری تصویر از دستگاه:', 'uploadImage.addViaUrlInstructions': 'یا آدرس تصویر:', 'uploadImage.addViaUrlInstructionsNoUpload': 'آدرس تصویر:', 'uploadImage.autoCompletePlaceholder': 'آدرس کامل یا مسیر تصویر', 'uploadImage.alt': 'متن جایگزین تصویر (Alt)', 'uploadImage.title': 'توضیح زیر تصویر',
  'dialogControls.save': 'ذخیره', 'dialogControls.cancel': 'انصراف', 'createLink.url': 'آدرس لینک', 'createLink.urlPlaceholder': 'آدرس کامل یا مسیر داخلی', 'createLink.text': 'متن لینک', 'createLink.title': 'عنوان لینک', 'createLink.saveTooltip': 'ذخیره لینک', 'createLink.cancelTooltip': 'انصراف',
  'imageEditor.deleteImage': 'حذف تصویر از متن', 'imageEditor.editImage': 'ویرایش تصویر', 'dialogControls.closeDialog': 'بستن پنجره',
  'linkPreview.open': 'بازکردن {{url}} در پنجرهٔ جدید', 'linkPreview.edit': 'ویرایش لینک', 'linkPreview.copyToClipboard': 'کپی لینک', 'linkPreview.copied': 'کپی شد', 'linkPreview.remove': 'حذف لینک',
};
export default function ArticleVisualEditor({ markdown, onChange, editorRef, disabled, onError }: { markdown: string; onChange: (value: string) => void; editorRef: Ref<MDXEditorMethods>; disabled: boolean; onError: () => void }) {
  return <MDXEditor ref={editorRef} markdown={markdown} trim={false} readOnly={disabled} onChange={(value, initial) => { if (!initial) onChange(value); }} onError={onError} placeholder="متن مقاله را اینجا بنویسید…" className="article-editor" contentEditableClassName="article-editor-content" translation={(key, fallback, values) => (translations[key] || fallback).replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(values?.[name] ?? ''))} plugins={[
    headingsPlugin({ allowedHeadingLevels: [2, 3, 4] }), listsPlugin(), quotePlugin(), thematicBreakPlugin(),
    linkPlugin({ validateUrl: url => /^(https?:\/\/|mailto:|tel:|\/(?!\/)|#)/i.test(url) }), linkDialogPlugin(),
    imagePlugin({ imagePreviewHandler: async url => articleImageSource(url), disableImageResize: true, allowSetImageDimensions: false }),
    markdownShortcutPlugin(), toolbarPlugin({ toolbarContents: () => <><UndoRedo /><Separator /><BoldItalicUnderlineToggles options={['Bold', 'Italic']} /><Separator /><BlockTypeSelect /><ListsToggle options={['bullet', 'number']} /><CreateLink /><InsertImage /></> }),
  ]} />;
}
