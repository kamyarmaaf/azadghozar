import { notFound } from 'next/navigation';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'صفحه پیدا نشد | آزادگذر', robots: 'noindex, nofollow' };

// Synchronous notFound before any stream/suspension gives the rewritten document HTTP 404.
export default function MissingResourcePage() { notFound(); }
