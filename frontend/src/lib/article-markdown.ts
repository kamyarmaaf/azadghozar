import { fromMarkdown } from 'mdast-util-from-markdown';
import { toMarkdown } from 'mdast-util-to-markdown';
import type { Nodes } from 'mdast';
import { safeArticleImageUrl } from './article-image-url';

export type InlineArticleImage = { start: number; end: number; url: string; alt: string; title: string; block: number | null };
export function articleImages(markdown: string): InlineArticleImage[] {
  const tree = fromMarkdown(markdown), images: InlineArticleImage[] = [];
  function visit(node: Nodes, block: number | null) {
    if (node.type === 'image' && node.position?.start.offset !== undefined && node.position.end.offset !== undefined) images.push({ start: node.position.start.offset, end: node.position.end.offset, url: node.url, alt: node.alt || '', title: node.title || '', block });
    if ('children' in node) node.children.forEach(child => visit(child, block));
  }
  tree.children.forEach((node, index) => visit(node, node.type === 'paragraph' && node.children.length === 1 && node.children[0].type === 'image' ? index : null));
  return images;
}
export function articleImageMarkdown(image: Pick<InlineArticleImage, 'url' | 'alt' | 'title'>) {
  const url = safeArticleImageUrl(image.url);
  if (!url) throw new Error('آدرس تصویر باید مسیر داخلی یا آدرس کامل HTTP یا HTTPS باشد.');
  return toMarkdown({ type: 'root', children: [{ type: 'paragraph', children: [{ type: 'image', url, alt: image.alt, title: image.title || null }] }] }).trim();
}
export function replaceArticleImage(markdown: string, image: InlineArticleImage, replacement: string) {
  return markdown.slice(0, image.start) + replacement + markdown.slice(image.end);
}
export function moveArticleImage(markdown: string, image: InlineArticleImage, direction: -1 | 1) {
  if (image.block === null) return markdown;
  const blocks = fromMarkdown(markdown).children, target = image.block + direction;
  if (target < 0 || target >= blocks.length) return markdown;
  const [a, b] = [blocks[Math.min(image.block, target)], blocks[Math.max(image.block, target)]];
  const start = a.position?.start.offset, middle = a.position?.end.offset, next = b.position?.start.offset, end = b.position?.end.offset;
  if (start === undefined || middle === undefined || next === undefined || end === undefined) return markdown;
  return markdown.slice(0, start) + markdown.slice(next, end) + markdown.slice(middle, next) + markdown.slice(start, middle) + markdown.slice(end);
}
