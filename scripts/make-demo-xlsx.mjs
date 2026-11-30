// Builds public/Glowleaf_Demo_Roster.xlsx: 10 creators, 10 invitations, one for each stand-in creator persona.
import ExcelJS from "exceljs";
import fs from "node:fs";

const names = ["Riya Kapoor", "Aarav Mehta", "Sana Qureshi", "Meera Nair", "Kabir Singh", "Tanya Bose", "Dev Malhotra", "Ishita Rao", "Rohan Das", "Anaya Shah"];
const fees = [[10000, 14000], [8000, 11000], [6000, 9000], [12000, 16000], [9000, 12000], [7000, 10000], [5000, 7500], [11000, 15000], [6500, 9500], [8500, 12500]];
const wb = new ExcelJS.Workbook();
const c = wb.addWorksheet("Creators");
c.addRow(["creator_id", "name", "email", "niche", "standard_fee", "max_fee"]);
const i = wb.addWorksheet("Invitations");
i.addRow(["invite_id", "creator_id", "campaign", "deliverables", "post_deadline", "manager_email"]);
names.forEach((n, k) => {
  const id = String(k + 1).padStart(3, "0");
  c.addRow([`C${id}`, n, `${n.toLowerCase().replace(/\s+/g, ".")}@example.com`, "Skincare", fees[k][0], fees[k][1]]);
  i.addRow([`INV-${id}`, `C${id}`, "Glow Serum Launch", "1 Reel and 2 Stories", "2026-12-15", "manager@example.com"]);
});
fs.mkdirSync("public", { recursive: true });
await wb.xlsx.writeFile("public/Glowleaf_Demo_Roster.xlsx");
console.log("wrote public/Glowleaf_Demo_Roster.xlsx");
