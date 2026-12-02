import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

// 글 = 노션 「블로그 글」에서 상태 = 발행인 것. scripts/sync-notion.mjs 가 빌드 전에 src/content/notion/*.md 로 받아 둔다.
const posts = defineCollection({
  loader: glob({ pattern: '*.md', base: './src/content/notion' }),
  schema: z.object({
    title: z.string(),
    date: z.coerce.date(),
    category: z.string().optional(),
    tags: z.array(z.string()).default([]),
    summary: z.string().optional(),
  }),
});

export const collections = { posts };
