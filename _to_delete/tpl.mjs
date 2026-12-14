import ExcelJS from "exceljs";
const hdrFill = (c) => { c.font = { bold: true }; };
const wb = new ExcelJS.Workbook();
const ws = wb.addWorksheet("Data Sales Active");
ws.columns = [["Sales Code Update", 18], ["Nama Sales", 26]].map(([header, width]) => ({ header, width }));
ws.getRow(1).eachCell(hdrFill);
ws.dataValidations?.add?.("C2:C5000", { type: "list", allowBlank: false, formulae: ['"TL DTD,AE DTD,AE Gerai"'] });
const ex = wb.addWorksheet("Contoh"); ex.columns = ws.columns.map((c) => ({ header: c.header, width: c.width })); ex.addRow(["a","b"]);
const buf = await wb.xlsx.writeBuffer(); console.log("bytes", buf.byteLength);
