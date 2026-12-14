import { buildBastPdf } from "../lib/dtu/bastPdf.js";
import fs from "fs";
const now = new Date().toISOString();
const bytes = await buildBastPdf({ bast: { number: "002/DTU-VN/MUT/XII/2026", verif_code: "MUT-AB12-CD34", created_at: now, expected_count: 3, handed_count: 2 },
  tl: {}, sender: {}, items: [{ msisdn: "6281200000002", handed: true }, { msisdn: "6281200000003", handed: true }, { msisdn: "6281200000005", handed: false }],
  programName: "DTU Desember 2026 — SP NICE (Vanity Number)", appUrl: "https://sandrahub.io",
  mutasi: { reason: "redistribusi", note: "satu tidak ada", giverAbsent: false,
    from: { label: "Ismail Gunawan (TL · SUMA-247124)", short: "Ismail Gunawan", org: "Team Leader", name: "Ismail Gunawan", role: "Team Leader · SUMA-247124", at: now },
    to: { label: "Muhammad Zulham (SM · SM-001)", short: "Muhammad Zulham", org: "Sales Manager", name: "Muhammad Zulham", role: "Sales Manager · SM-001", at: now } } });
fs.writeFileSync("mut_test.pdf", bytes); console.log("ok", bytes.length);
