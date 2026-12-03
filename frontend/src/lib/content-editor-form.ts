export interface ContentField {
  type: string;
  required?: boolean;
  read_only?: boolean;
  max_length?: number;
  min_value?: number;
  max_value?: number;
  help_text?: string;
  choices?: { value: string; display_name: string }[];
}

export function prepareContentForm(body: FormData, fields: Record<string, ContentField>, editing: boolean) {
  for (const [key, field] of Object.entries(fields)) {
    if (field.read_only) { body.delete(key); continue; }
    if (field.type === 'boolean') body.set(key, body.has(key) ? 'true' : 'false');
    const value = body.get(key);
    if (value instanceof File && !value.size) body.delete(key);
    if (field.type === 'integer' && value === '') body.delete(key);
    if (!editing && !field.required && value === '') body.delete(key);
  }
  if (fields.publication_state && body.has('publication_state')) {
    body.delete('is_published');
    body.delete('is_archived');
    if (body.get('publication_state') !== 'scheduled') body.delete('published_at');
  }
  return body;
}


export function validateContentUploads(body: FormData, fields: Record<string, ContentField>, maxVideoMiB = 150) {
  for (const [key, field] of Object.entries(fields)) {
    if (field.read_only || !['image upload', 'file upload'].includes(field.type)) continue;
    const value = body.get(key);
    if (!(value instanceof File) || !value.size) continue;
    const video = key === 'video';
    if (value.size > (video ? maxVideoMiB : 10) * 1024 * 1024) {
      return video ? `حجم ویدیو نباید بیشتر از ${maxVideoMiB.toLocaleString('fa-IR')} مگابایت باشد.` : 'حجم تصویر نباید بیشتر از ۱۰ مگابایت باشد.';
    }
    if (video && !/\.(mp4|webm)$/i.test(value.name)) return 'فقط ویدیوی MP4 یا WebM انتخاب کنید.';
    if (!video && !/\.(jpe?g|png|webp|gif)$/i.test(value.name)) return 'تصویر JPEG، PNG، WebP یا GIF انتخاب کنید.';
  }
  return '';
}
