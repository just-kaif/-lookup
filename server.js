// Main Search & Filter API (No Pagination — All Results at Once)
app.get("/api/bins", (req, res) => {
  if (!isReady) {
    return res.json({ loading: true, total: 0, data: [] });
  }

  const { bin, bank, country, vendor, level, type, onlyMismatch } = req.query;

  const binQuery = (bin || "").trim();
  const bankQuery = (bank || "").trim().toUpperCase();
  const countryQuery = (country || "").trim().toUpperCase();
  const vendors = vendor ? vendor.toUpperCase().split(",").map(normalizeVendor) : [];
  const levels = level ? level.toUpperCase().split(",") : [];
  const types = type ? type.toUpperCase().split(",") : [];
  const mismatchOnly = onlyMismatch === "true";

  // Agar koi bhi filter nahi lagaya hai, toh blank bhejo
  const hasFilter =
    binQuery ||
    bankQuery ||
    countryQuery ||
    vendors.length ||
    levels.length ||
    types.length ||
    mismatchOnly;

  if (!hasFilter) {
    return res.json({ loading: false, emptyQuery: true, total: 0, data: [] });
  }

  const filtered = finalBinList.filter((item) => {
    if (binQuery && !item.bin.startsWith(binQuery)) return false;
    if (bankQuery && !item.allRecords.some((r) => r.bank.includes(bankQuery))) return false;
    if (countryQuery && item.country !== countryQuery) return false;
    if (vendors.length && !vendors.includes(item.vendor)) return false;
    if (levels.length && !levels.includes(item.level)) return false;
    if (types.length && !types.includes(item.type)) return false;
    if (mismatchOnly && !item.mismatch) return false;
    return true;
  });

  res.json({
    loading: false,
    total: filtered.length,
    data: filtered,
  });
});
