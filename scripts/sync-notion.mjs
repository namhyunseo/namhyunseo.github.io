// 노션 「블로그 글」에서 상태 = 발행인 글을 마크다운으로 받아 src/content/notion/ 에 쓴다 (npm run build 전에 자동 실행).
// 노션에 올린 이미지 주소는 1시간 뒤 만료돼서 public/notion/ 으로 내려받는다.
import { Client } from '@notionhq/client';
import { NotionToMarkdown } from 'notion-to-md';
import fs from 'node:fs/promises';

const { NOTION_TOKEN, NOTION_DATA_SOURCE_ID, CI } = process.env;
if (!NOTION_TOKEN || !NOTION_DATA_SOURCE_ID) {
  // 배포에서 빠지면 빈 블로그가 올라가므로 막고, 로컬에선 받아 둔 글로 그냥 띄운다
  if (CI) throw new Error('NOTION_TOKEN · NOTION_DATA_SOURCE_ID 가 없습니다 (GitHub Secrets 확인)');
  console.warn('[sync-notion] 토큰이 없어 건너뜀 — 지금 있는 src/content/notion 으로 빌드');
  process.exit(0);
}

const OUT = 'src/content/notion';
const IMG = 'public/notion';
const notion = new Client({ auth: NOTION_TOKEN });
const n2m = new NotionToMarkdown({ notionClient: notion });

const text = (prop) => (prop?.title ?? prop?.rich_text ?? []).map((t) => t.plain_text).join('').trim();
const cleanSlug = (s) => s.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9가-힣_-]/g, '');

const pages = [];
let cursor;
do {
  const res = await notion.dataSources.query({
    data_source_id: NOTION_DATA_SOURCE_ID,
    filter: { property: '상태', select: { equals: '발행' } },
    sorts: [{ property: '날짜', direction: 'ascending' }],
    start_cursor: cursor,
  });
  pages.push(...res.results);
  cursor = res.has_more ? res.next_cursor : undefined;
} while (cursor);

await fs.rm(OUT, { recursive: true, force: true });
await fs.rm(IMG, { recursive: true, force: true });
await fs.mkdir(OUT, { recursive: true });
await fs.mkdir(IMG, { recursive: true });

const used = new Set();
for (const page of pages) {
  const p = page.properties;
  const title = text(p['제목']);
  const date = p['날짜']?.date?.start?.slice(0, 10) ?? page.created_time.slice(0, 10);
  // 주소를 비우면 날짜(20261202), 같은 날 두 편이면 -2 · -3
  let slug = cleanSlug(text(p['주소'])) || date.replaceAll('-', '');
  for (let n = 2; used.has(slug); n++) slug = `${slug.replace(/-\d+$/, '')}-${n}`;
  used.add(slug);

  let imgNo = 0;
  n2m.setCustomTransformer('image', async (block) => {
    const img = block.image;
    const url = img.type === 'file' ? img.file.url : img.external.url;
    const caption = img.caption.map((t) => t.plain_text).join('');
    if (img.type === 'external') return `![${caption}](${url})`;
    const ext = (new URL(url).pathname.match(/\.(png|jpe?g|gif|webp|svg)$/i)?.[1] ?? 'png').toLowerCase();
    const file = `${slug}-${++imgNo}.${ext}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`이미지 받기 실패 (${title}): ${res.status}`);
    await fs.writeFile(`${IMG}/${file}`, Buffer.from(await res.arrayBuffer()));
    return `![${caption}](/notion/${file})`;
  });

  const md = n2m.toMarkdownString(await n2m.pageToMarkdown(page.id)).parent ?? '';
  // 본문 맨 위에 제목을 한 번 더 쓰면(노션 습관) 글 화면에 제목이 두 번 나와서 뺀다
  const norm = (s) => s.replace(/[.\s]+$/, '').trim();
  const first = md.match(/^\s*# (.+)\n*/);
  const body = first && norm(first[1]) === norm(title) ? md.slice(first[0].length) : md;
  const front = {
    title,
    date,
    category: p['카테고리']?.select?.name,
    tags: (p['태그']?.multi_select ?? []).map((t) => t.name),
    summary: text(p['요약']) || undefined,
  };
  // JSON 문자열은 그대로 유효한 YAML 이라 따옴표 · 콜론이 든 제목도 안전하다
  const yaml = Object.entries(front)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `${k}: ${JSON.stringify(v)}`)
    .join('\n');
  await fs.writeFile(`${OUT}/${slug}.md`, `---\n${yaml}\n---\n\n${body}\n`);
  console.log(`[sync-notion] ${slug} — ${title} (이미지 ${imgNo})`);
}
console.log(`[sync-notion] 발행 ${pages.length}편`);
