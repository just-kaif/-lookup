const express = require("express");
const fs = require("fs");
const csv = require("csv-parser");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;

let binData = [];

// Server start hone se pehle CSV load karein
fs.createReadStream(path.join(__dirname, "bins.csv"))
  .pipe(csv())
  .on("data", (row) => {
    // CSV columns ke naam alag-alag files mein thode different ho sakte hain
    binData.push({
      bin: (row.BIN || row.bin || "").trim(),
      vendor: (row.Brand || row.brand || row.scheme || "").toUpperCase(),
      level: (row.Category || row.category || row.level || "").toUpperCase(),
      type: (row.Type || row.type || "").toUpperCase(),
      bank: (row.Issuer || row.issuer || row.bank || "").toUpperCase(),
      country: (row.isoCode2 || row.country || row.Country || "").toUpperCase(),
    });
  })
  .on("end", () => {
    console.log(`Total ${binData.length} BINs load ho gaye!`);
  });

// Frontend files serve karein
app.use(express.static(path.join(__dirname, "public")));

// Filter + Pagination API
app.get("/api/bins", (req, res) => {
  const { bin, bank, country, vendor, level, type, page = 1, limit = 20 } = req.query;

  const vendors = vendor ? vendor.toUpperCase().split(",") : [];
  const levels = level ? level.toUpperCase().split(",") : [];
  const types = type ? type.toUpperCase().split(",") : [];

  const filtered = binData.filter((item) => {
    if (bin && !item.bin.startsWith(bin.trim())) return false;
    if (bank && !item.bank.includes(bank.trim().toUpperCase())) return false;
    if (country && item.country !== country.trim().toUpperCase()) return false;
    if (vendors.length && !vendors.includes(item.vendor)) return false;
    if (levels.length && !levels.includes(item.level)) return false;
    if (types.length && !types.includes(item.type)) return false;
    return true;
  });

  const pageNum = parseInt(page);
  const limitNum = parseInt(limit);
  const start = (pageNum - 1) * limitNum;
  const paginated = filtered.slice(start, start + limitNum);

  res.json({
    total: filtered.length,
    page: pageNum,
    totalPages: Math.ceil(filtered.length / limitNum),
    data: paginated,
  });
});

app.listen(PORT, () => {
  console.log(`Server chal raha hai: http://localhost:${PORT}`);
});
