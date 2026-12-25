import { canonicalListingRoom, parseListingFloor, manualListingFloor } from "./floor.js";
import { sourceAvailability, sourceAbsenceConfirmedAt } from "./source-availability.js";

const clean = value => String(value ?? "").trim();
const parsed = value => { try { return JSON.parse(value || "{}"); } catch { return {}; } };

export const MANUAL_REPRESENTATIVE_FIELDS = ["title", "building_name", "room", "deposit", "monthly_rent",
  "maintenance_fee", "premium", "area_m2", "sale_price", "listing_type", "sale_category", "sale_details_json", "landlord_phone", "tenant_phone"];

export async function loadManualRepresentativeFields(env, listingIds) {
  return (await loadOriginalPresentation(env, listingIds, false)).manualFields;
}

export async function loadOriginalPresentation(env, listingIds, includeLeaseMerge = true) {
  const ids = Array.isArray(listingIds) ? [...new Set(listingIds.map(clean).filter(Boolean))] : null;
  const manualFields = new Map(), mergePreferences = new Map();
  if (ids && !ids.length) return { manualFields, mergePreferences };
  const scope = ids ? " AND listing_id IN (SELECT value FROM json_each(?1))" : "";
  const projection = prefix => `json_object(${MANUAL_REPRESENTATIVE_FIELDS.map(key =>
    `'${key}',json_extract(${prefix},'$.${key}')`).join(",")})`;
  // CROSS JOIN fixes the read order: start at the few merge records. Left to
  // itself SQLite walked every lease master first, even for two listings.
  const merges = includeLeaseMerge ? `UNION ALL SELECT choice.listing_id,choice.action,NULL,NULL,NULL,NULL,
      CASE WHEN json_valid(choice.after_json) THEN json_extract(choice.after_json,'$.primaryOriginalIdV306') END,
      CASE WHEN json_valid(choice.before_json) THEN json_extract(choice.before_json,'$.selected[0].source_url') END,choice.id
    FROM listing_history choice CROSS JOIN listings l ON l.id=choice.listing_id
    WHERE choice.action='consolidateSelectedMasters' AND l.trade_type='lease' AND l.status<>'deleted'
      AND choice.id=(SELECT last.id FROM listing_history last WHERE last.listing_id=choice.listing_id
        AND last.action='consolidateSelectedMasters' ORDER BY last.id DESC LIMIT 1)
      ${ids ? "AND choice.listing_id IN (SELECT value FROM json_each(?1))" : ""}` : "";
  const rows = await env.DB.prepare(`SELECT listing_id, action, ${projection("before_json")} AS before_fields,
      ${projection("after_json")} AS after_fields,
      json_extract(after_json,'$.manualRoomOverrideV130') AS manual_room_override,
      json_extract(after_json,'$.manualDisplayFieldsV131') AS manual_display_fields,
      NULL AS original_id,NULL AS legacy_url,id
    FROM listing_history WHERE (action='updateProperty' OR action='separateOriginalListing') AND json_valid(before_json) AND json_valid(after_json)
      ${scope} ${merges} ORDER BY listing_id, id`).bind(...(ids ? [JSON.stringify(ids)] : [])).all();
  for (const row of rows?.results || []) {
    if (row.action === 'consolidateSelectedMasters') {
      mergePreferences.set(row.listing_id, { originalId: clean(row.original_id), legacyUrl: clean(row.legacy_url) });
      continue;
    }
    const before = parsed(row.before_fields), after = parsed(row.after_fields);
    const fields = manualFields.get(clean(row.listing_id)) || new Set();
    if (row.manual_room_override === 1) fields.add("room");
    const confirmed = parsed(row.manual_display_fields);
    if (Array.isArray(confirmed)) for (const field of confirmed) {
      if (!MANUAL_REPRESENTATIVE_FIELDS.includes(field)) continue;
      fields.add(field);
      if (field === "title" || field === "building_name") { fields.add("title"); fields.add("building_name"); }
    }
    if (row.action === "separateOriginalListing") {
      fields.add("__separatedV55");
      manualFields.set(clean(row.listing_id), fields);
      continue;
    }
    for (const field of MANUAL_REPRESENTATIVE_FIELDS) {
      const a = after[field], b = before[field];
      if (a == null && b == null || clean(a) === clean(b)) continue;
      fields.add(field);
      if (field === "title" || field === "building_name") { fields.add("title"); fields.add("building_name"); }
    }
    if (fields.size) manualFields.set(clean(row.listing_id), fields);
  }
  return { manualFields, mergePreferences };
}

export function selectedLeaseMergeOriginal(originals, listingId, preference) {
  if (!preference) return null;
  const active = originals.filter(original => original.active === 1 && (original.tradeType || 'lease') === 'lease');
  if (preference.originalId) {
    return active.find(original => original.originalId === preference.originalId) || null;
  }
  // Old receipts identify the original on the surviving master by exact URL.
  // A source-less directly registered primary gets its own merge snapshot.
  const matches = active.filter(original => preference.legacyUrl ? original.link === preference.legacyUrl
    : original.sourceListingId === `merged-master:${listingId}`);
  return matches.length === 1 ? matches[0] : null;
}

// Only explicitly edited room fields are protected. Editing a memo or price
// must not freeze a stale provider floor. Query all affected masters in bulk.
export async function loadManualRoomOverrides(env, listingIds = null) {
  const ids = Array.isArray(listingIds) ? [...new Set(listingIds.map(clean).filter(Boolean))] : null;
  if (ids && !ids.length) return new Map();
  const scope = ids ? " AND h.listing_id IN (SELECT value FROM json_each(?1))" : "";
  const result = await env.DB.prepare(`SELECT DISTINCT h.listing_id, l.room AS master_room
    FROM listing_history h JOIN listings l ON l.id=h.listing_id
    WHERE h.action='updateProperty' AND json_valid(h.before_json) AND json_valid(h.after_json)
      AND json_type(h.after_json,'$.room') IS NOT NULL
      AND (COALESCE(json_extract(h.before_json,'$.room'),'')<>COALESCE(json_extract(h.after_json,'$.room'),'')
        OR json_extract(h.after_json,'$.manualRoomOverrideV130')=1)
      AND l.status<>'deleted'${scope}`).bind(...(ids ? [JSON.stringify(ids)] : [])).all();
  return new Map((result?.results || []).map(row => [clean(row.listing_id), clean(row.master_room)]));
}

// Apply only manual presentation fields after compact source pages have been
// consumed. Keep the original financial terms and source-derived floor intact.
export function withManualOriginalPresentation(original, listingId, manualRooms, manualFields) {
  const id = clean(listingId), manual = manualRooms.has(id);
  const room = manual ? manualRooms.get(id) : original.room;
  const floor = manual ? manualListingFloor(room) : null;
  return {room, floor: floor ?? original.floor ?? "",
    hasManualRoomOverride: manual, roomManuallyEditedV1: manual,
    manualDisplayFields: MANUAL_REPRESENTATIVE_FIELDS.filter(field => manualFields.get(id)?.has(field)).join(",")};
}

export function withSourceOriginalMetadata(original, row, manualRooms = new Map(), manualFields = new Map()) {
  const metadata = parsed(row.floor_metadata_json);
  const manual = manualRooms.has(clean(row.listing_id));
  const rawRoom = clean(metadata.room ?? original.sourceRoom);
  const source = clean(row.source || original.source);
  const literalRoom = source === "공실박스" && rawRoom && !/(?:층|호|호실)$|^전체$/.test(rawRoom)
    ? rawRoom + "호" : rawRoom;
  const rawFloor = metadata.ambiguous ? null : parseListingFloor(metadata.floor ?? original.sourceFloor, false);
  const manualRoom = manual ? manualRooms.get(clean(row.listing_id)) : "";
  const manualFloor = manual ? manualListingFloor(manualRoom) : null;
  const floor = manualFloor ?? (metadata.ambiguous ? null :
    rawFloor ?? parseListingFloor(literalRoom || original.room, Boolean(literalRoom)));
  const unavailable = Number(row.active) === 0;
  const sourceListingId = clean(row.source_listing_id);
  const providerSourceId = sourceListingId.replace(/::(?:lease|sale)$/, "").replace(/^네이버-/, "");
  const absenceConfirmedAt = sourceAbsenceConfirmedAt(row);
  return {
    ...original, originalId: clean(row.id) || original.originalId,
    propertyId: clean(row.listing_id) || original.propertyId, source,
    link: clean(row.source_url) || original.link || "",
    // Sale display adapters already recover the advertised scope/floor. Keep
    // that legacy display value; the literal source unit is separate metadata.
    room: manual ? manualRoom : original.tradeType === "sale" ? original.room : canonicalListingRoom(literalRoom || original.room, floor),
    floor: floor == null ? "" : floor,
    literalRoom, sourceFloor: rawFloor == null ? "" : rawFloor, sourceRoom: literalRoom,
    hasManualRoomOverride: manual, roomManuallyEditedV1: manual,
    sourceListingId, providerSourceId, active: unavailable ? 0 : 1,
    addressDisclosure: ["hidden", "public"].includes(row.address_disclosure) ? row.address_disclosure : "",
    sourceUnavailable: unavailable, missingCount: unavailable ? Math.max(1, Number(row.missing_count) || 0) : 0,
    ...sourceAvailability(row.active, row.availability_kind),
    manualDisplayFields: MANUAL_REPRESENTATIVE_FIELDS.filter(field => manualFields.get(clean(row.listing_id))?.has(field)).join(","),
    saleGroupingSeparatedV55: manualFields.get(clean(row.listing_id))?.has("__separatedV55") || false,
    lastCheckedAt: clean(row.updated_at || row.last_collected_at),
    // Compatibility alias only: neither field claims the provider's actual end
    // time. Legacy/active/invalid evidence must never manufacture a date.
    endedAt: absenceConfirmedAt,
    absenceConfirmedAt
  };
}
