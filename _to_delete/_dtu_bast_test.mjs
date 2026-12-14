import { buildBastPdf } from "./lib/dtu/bastPdf.js";
import fs from "fs";
const items = Array.from({length: 57}, (_, i) => ({ msisdn: "6281200" + String(100000 + i), handed: i !== 3 && i !== 40 }));
const bytes = await buildBastPdf({ bast: { number: "001/DTU-VN/BAST/XII/2026", verif_code: "DTU-AB12-CD34", created_at: new Date().toISOString(), expected_count: 57, handed_count: 55, mdi: "PT ULTIMA MULTIMEDIA JAYA", branch: "JAMBI", tl_confirmed_at: new Date().toISOString(), sender_confirmed_at: new Date().toISOString() },
  tl: { full_name: "Budi Hartono", sales_code: "SUMA-200001", city: "Kota Jambi" }, sender: { name: "Andi Pratama", label: "Admin Partner" }, circle: { name: "Admin Circle Contoh" },
  items, programName: "DTU Desember 2026 — SP NICE (Vanity Number)", appUrl: "https://sandrahub.io" });
fs.writeFileSync(process.env.HOME + "/mnt/outputs/bast_test.pdf", bytes); console.log("ok", bytes.length);
