// What the register already told about a lot, for the signs in the list of /new.
// Reads saved values only: no public service is asked and nothing is written.
export function lotKey(value) {
  return String(value == null ? "" : value).replace(/\([^)]*\)/g, "").replace(/번지/g, "").replace(/\s+/g, "").replace(/^대전(?:광역시|시)?(?=.)/, "");
}

export async function buildingLots(env) {
  const [lifts, heights] = await Promise.all([
    env.DB.prepare(`SELECT DISTINCT address FROM listings WHERE status<>'deleted' AND building_elevators>0
      AND building_info_status IN ('확인완료','connected') AND trim(COALESCE(address,''))<>''`).all(),
    // Several buildings on one lot have no single height, so that is left out.
    env.DB.prepare(`WITH saved AS (SELECT checked_at, CASE WHEN summary_json<>'' THEN summary_json ELSE details_json END AS body
        FROM building_cache WHERE cache_key LIKE 'building-register-v10-%')
      SELECT json_extract(body,'$.buildings[0].lotAddress') AS address, json_extract(body,'$.buildings[0].groundFloors') AS floors,
        json_array_length(body,'$.buildings') AS buildings, EXISTS (SELECT 1 FROM json_each(body,'$.buildings') one
          WHERE COALESCE(json_extract(one.value,'$.passengerElevators'),0)+COALESCE(json_extract(one.value,'$.emergencyElevators'),0)>0) AS lift
      FROM saved WHERE CASE WHEN json_valid(body) THEN json_array_length(body,'$.buildings') END>0 ORDER BY checked_at`).all()
  ]);
  const lift = new Set((lifts?.results || []).map((row) => lotKey(row.address)).filter(Boolean)), floors = {};
  for (const row of heights?.results || []) {
    const key = lotKey(row.address), count = Number(row.floors);
    if (key && Number(row.lift)) lift.add(key);
    if (key && Number(row.buildings) === 1 && Number.isInteger(count) && count > 0 && count < 200) floors[key] = count;
  }
  return { ok: true, action: "buildingLots", lifts: [...lift], floors };
}
