const express = require("express");
const csv = require("csv-parser");
const path = require("path");
const { Readable } = require("stream");

const app = express();
const PORT = process.env.PORT || 3000;

// ==========================================
// NAYA REPO ADD KARNE KE LIYE BAS YAHAN ADD KAREIN
// (Upar wale repo ko priority milegi)
// ==========================================
const SOURCES = [
  {
    name: "Techbuddie",
    url: "https://raw.githubusercontent.com/Techbuddie-Solutions/binlist-data/main/bins.csv",
  },
  {
    name: "Venelin",
    url: "https://raw.githubusercontent.com/venelinkochev/bin-list-data/master/bin-list-data.csv",
  },
  {
    name: "Iannuttall",
    url: "https://raw.githubusercontent.com/iannuttall/binlist-data/master/binlist-data.csv",
  },
  {
    name: "Binlist",
    url: "https://raw.githubusercontent.com/binlist/data/master/ranges.csv",
    // Binlist mein column names ulte hote hain (scheme=vendor, brand=level)
    customMapper: (r) => ({
      bin: (r.iin_start || "").trim(),
      vendor: normalizeVendor(r.scheme),
      level: (r.brand || "").trim().toUpperCase(),
      type: (r.type || "").trim().toUpperCase(),
      bank: (r.bank_name || "").trim().toUpperCase(),
      country: (r.country || "").trim().toUpperCase(),
    }),
  },
];

let finalBinList = [];
let isReady = false;
const sourceStats = {};

// Vendor names ko ek standard format mein lana (filter accuracy ke liye)
function normalizeVendor(val) {
  const v = (val || "").trim().toUpperCase();
  if (v === "MC" || v === "MASTER CARD") return "MASTERCARD";
  if (v === "AMERICAN EXPRESS") return "AMEX";
  return v;
}

// Bank names compare karne ke liye punctuation/spaces hatana
function cleanBankName(name) {
  return (name || "").replace(/[^A-Z0-9]/g, "");
}

// Smart Auto-Mapper (Naye repos ke columns apne aap detect karega)
function autoMapRow(r) {
  const getVal = (...keys) => {
    for (const k of keys) {
      if (r[k] !== undefined && r[k] !== "") return String(r[k]).trim();
    }
    return "";
  };

  return {
    bin: getVal("BIN", "bin", "iin_start", "iin", "IIN", "number"),
    vendor: normalizeVendor(getVal("scheme", "Scheme", "Brand", "brand", "vendor", "Vendor")),
    level: getVal("level", "Level", "Category", "category", "tier", "Tier").toUpperCase(),
    type: getVal("Type", "type", "card_type").toUpperCase(),
    bank: getVal("Issuer", "issuer", "bank_name", "issuing_bank", "bank", "Bank").toUpperCase(),
    country: getVal("isoCode2", "alpha_2", "country_code", "country", "Country", "iso").toUpperCase(),
  };
}

async function loadCSVFromURL(source, binMap) {
  const { name, url, customMapper } = source;
  let count = 0;

  try {
    console.log(`⏳ Fetching ${name}...`);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    await new Promise((resolve, reject) => {
      Readable.fromWeb(res.body)
        .pipe(
          csv({
            // BOM character aur extra spaces hatane ke liye
            mapHeaders: ({ header }) => header.replace(/^\uFEFF/, "").trim(),
          })
        )
        .on("data", (row) => {
          const entry = customMapper ? customMapper(row) : autoMapRow(row);
          if (!entry.bin) return;

          if (!binMap.has(entry.bin)) {
            binMap.set(entry.bin, []);
          }
          binMap.get(entry.bin).push({
            source: name,
            vendor: entry.vendor,
            level: entry.level,
            type: entry.type,
            bank: entry.bank,
            country: entry.country,
          });
          count++;
        })
        .on("end", resolve)
        .on("error", reject);
    });

    sourceStats[name] = { status: "OK", rows: count };
    console.log(`✅ ${name} loaded (${count} rows)`);
  } catch (err) {
    sourceStats[name] = { status: "FAILED", error: err.message };
    console.log(`❌ ${name} failed: ${err.message}`);
  }
}

async function initData() {
  const startTime = Date.now();
  const binMap = new Map();

  // Saari repos ko parallel fetch karo
  await Promise.all(SOURCES.map((src) => loadCSVFromURL(src, binMap)));

  // Smart Merge + Cross-Check
  finalBinList = Array.from(binMap.entries()).map(([bin, records]) => {
    const pickFirst = (field) => records.find((r) => r[field])?.[field] || "";

    const uniqueBanks = new Set(
      records.map((r) => cleanBankName(r.bank)).filter(Boolean)
    );

    return {
      bin,
      vendor: pickFirst("vendor"),
      level: pickFirst("level"),
      type: pickFirst("type"),
      bank: pickFirst("bank"),
      country: pickFirst("country"),
      sourcesCount: records.length,
      mismatch: uniqueBanks.size > 1,
      allRecords: records,
    };
  });

  // Temporary map clear karke RAM free karo
  binMap.clear();
  isReady = true;

  const seconds = ((Date.now() - startTime) / 1000).toFixed(2);
  console.log(`🚀 Total ${finalBinList.length} Unique BINs ${seconds}s mein ready!`);
}

app.use(express.static(path.join(__dirname, "public")));

// Check karne ke liye ki kaun-kaun se repos load hue
app.get("/api/status", (req, res) => {
  res.json({
    ready: isReady,
    totalUniqueBins: finalBinList.length,
    sources: sourceStats,
  });
});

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
 

app.listen(PORT, () => {
  console.log(`🌐 Server started: http://localhost:${PORT}`);
  initData();
});
