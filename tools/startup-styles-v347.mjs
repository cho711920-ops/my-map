import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

// sw.js verifies up to 2 MiB per public file. Bundle only plain sibling
// sheets under /css/ so relative image and font URLs keep their base.
const maxBytes = 2 * 1024 * 1024;
const digest = text => createHash('sha256').update(text).digest('hex');
const headPattern = /<template id="jsAuthenticatedHeadAssets">[\s\S]*?<\/template>/;
const tags = /<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script>|<style\b[^>]*>[\s\S]*?<\/style>|<link\s+rel="stylesheet"\s+href="\/?(css\/[\w.-]+\.css)(?:\?[^"<>]*)?"(\s+media="[^"<>]*")?\s*\/?>/g;

async function candidate(match, output, digests) {
  const [tag, path, media = ''] = match;
  // print-v2.js copies this sheet's live CSSOM into its separate window.
  if (!path || /^css\/(?:new-theme-)?print-v2\.css$/.test(path) || /^css\/(?:new-)?startup-v347-\d+\.css$/.test(path)) return null;
  const css = await readFile(resolve(output, path), 'utf8');
  if (digest(css) !== digests.get(path)) throw new Error('Unverified startup stylesheet: ' + path);
  // At-rules scoped to individual sheets, BOMs and self-referential URLs
  // are safer left in their own links, which also split adjacent groups.
  if (/\uFEFF|@(?:charset|import|namespace)\b|url\(\s*["']?[?#]/i.test(css)) return null;
  return { start: match.index, end: match.index + tag.length, media, css, bytes: Buffer.byteLength(css) };
}

// Called after separate minification and before versionHtmlAssets. Fingerprint
// both the new bundles and the original, still reachable release references.
export async function bundleStartupStylesV347(html, output, digests, prefix = 'css/startup-v347-') {
  const head = html.match(headPattern)?.[0];
  if (!head) return html;
  const sheets = await Promise.all(Array.from(head.matchAll(tags), match => candidate(match, output, digests)));
  const groups = [];
  for (const sheet of sheets) {
    if (!sheet) continue;
    const last = groups.at(-1);
    if (last && last.media === sheet.media && last.bytes + 1 + sheet.bytes <= maxBytes &&
        !head.slice(last.end, sheet.start).trim()) {
      last.sources.push(sheet.css);
      last.end = sheet.end;
      last.bytes += 1 + sheet.bytes;
    } else {
      groups.push({ ...sheet, sources: [sheet.css] });
    }
  }

  let content = '', offset = 0, number = 0;
  for (const { start, end, media, sources } of groups) {
    if (sources.length < 2) continue;
    const path = prefix + (++number) + '.css';
    const css = sources.join('\n');
    if (digests.has(path)) throw new Error('Startup stylesheet collision: ' + path);
    await writeFile(resolve(output, path), css, { flag: 'wx' });
    digests.set(path, digest(css));
    content += head.slice(offset, start) + '<link rel="stylesheet" href="' + path + '"' + media + '>\n' +
      head.slice(start, end).replaceAll('rel="stylesheet"', 'rel="js-feature"');
    offset = end;
  }
  return html.replace(headPattern, () => content + head.slice(offset));
}
