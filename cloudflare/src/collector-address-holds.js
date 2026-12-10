import { requireRole } from "./security.js";

const addressHold = "건물번호가 있는 지번·도로명주소 없음";
const windowDays = 30;
export const addressHoldRoles = ["owner", "admin"];

export async function readCollectorAddressHolds(env, user, query, now = Date.now()) {
  requireRole(user, addressHoldRoles);
  const group = query.group || "unlinked";
  const tradeType = query.tradeType || "";
  if (!["linked", "unlinked"].includes(group) || !["", "lease", "sale"].includes(tradeType)) {
    throw Object.assign(new Error("주소 보류 조회 조건을 확인해 주세요."), {statusCode: 400});
  }
  const limit = Math.min(100, Math.max(1, Math.floor(Number(query.limit) || 40)));
  const offset = Math.min(100000, Math.max(0, Math.floor(Number(query.offset) || 0)));
  const since = new Date(now - windowDays * 86400000).toISOString();
  const result = await env.DB.prepare(`WITH errors AS (
    SELECT id, source_listing_id, trade_type, created_at, result_json,
      CASE WHEN substr(source_listing_id,-length(trade_type)-2)='::'||trade_type
        THEN substr(source_listing_id,1,length(source_listing_id)-length(trade_type)-2)
        ELSE source_listing_id END AS provider_id
    FROM collector_raw
    WHERE processing_state='error' AND created_at>=?1 AND source='당근'
      AND error_text=?2 AND (?3='' OR trade_type=?3)
  ), ranked AS (
    SELECT *, ROW_NUMBER() OVER (PARTITION BY provider_id,trade_type ORDER BY created_at DESC,id DESC) AS rn FROM errors
  ), holds AS MATERIALIZED (
    SELECT provider_id,trade_type,created_at,result_json,
      CASE WHEN EXISTS (
        SELECT 1 FROM listing_sources ls JOIN listings l ON l.id=ls.listing_id
        WHERE ls.source='당근' AND ls.source_listing_id IN (e.provider_id,e.provider_id||'::'||e.trade_type)
          AND ls.trade_type=e.trade_type AND l.trade_type=e.trade_type AND ls.active=1
      ) THEN 'linked' ELSE 'unlinked' END AS link_group
    FROM ranked e WHERE e.rn=1 AND e.provider_id<>''
      AND NOT EXISTS (
        SELECT 1 FROM listing_sources ls JOIN listings l ON l.id=ls.listing_id
        WHERE ls.source='당근' AND ls.source_listing_id IN (e.provider_id,e.provider_id||'::'||e.trade_type)
          AND ls.trade_type=e.trade_type AND l.trade_type=e.trade_type AND ls.active=1
          AND ls.last_collected_at>e.created_at
      )
  ), page AS (
    SELECT provider_id,trade_type,created_at,result_json,link_group FROM holds WHERE link_group=?4
    ORDER BY created_at DESC,provider_id,trade_type LIMIT ?5 OFFSET ?6
  )
  SELECT link_group, COUNT(*) AS total, NULL AS provider_id, NULL AS trade_type,
    NULL AS created_at, NULL AS first_error, NULL AS occurrences FROM holds GROUP BY link_group
  UNION ALL
  SELECT link_group, NULL, provider_id, trade_type, created_at,
    CASE WHEN json_valid(result_json) THEN json_extract(result_json,'$.firstErrorAt') END,
    CASE WHEN json_valid(result_json) THEN json_extract(result_json,'$.errorOccurrences') END
    FROM page ORDER BY created_at DESC,provider_id,trade_type`).bind(since, addressHold, tradeType, group, limit, offset).all();
  const counts = {linked: 0, unlinked: 0};
  const rows = [];
  for (const row of result?.results || []) {
    if (row.total != null) counts[row.link_group] = Number(row.total);
    else rows.push({sourceId: row.provider_id.replace(/^당근-/, ""), tradeType: row.trade_type,
      firstAt: row.first_error || row.created_at, lastAt: row.created_at,
      occurrences: Math.max(1, Number(row.occurrences) || 1)});
  }
  return {ok: true, action: "collectorAddressHolds", windowDays, group, tradeType, offset, limit, counts, rows};
}
