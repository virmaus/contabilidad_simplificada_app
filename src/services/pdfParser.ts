import * as pdfjsLib from "pdfjs-dist";

// Import the worker as a URL using Vite's ?url suffix
// @ts-ignore - pdfjs-dist worker path
import pdfjsWorker from 'pdfjs-dist/build/pdf.worker.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorker;

export interface F29Data {
  periodo: string; // Cod 015
  rut: string;     // Cod 003
  codigo538: number; // Total Débitos
  codigo537: number; // Total Créditos
  codigo062: number; // PPM
  codigo520: number; // Crédito Rec. y Reint.
  codigo528: number; // Crédito Activo Fijo
  codigo563: number; // Impuesto Determinado
  codigo504: number; // Remanente mes anterior
  codigo077: number; // Remanente mes actual
  codigo587: number; // Facturas con retención
}

export async function parseF29Pdf(file: File): Promise<F29Data> {
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
  const pdf = await loadingTask.promise;
  
  let fullText = "";
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const textContent = await page.getTextContent();
    const pageText = textContent.items
      .map((item: any) => item.str)
      .join(" ");
    fullText += pageText + "\n";
  }

  return extractCodes(fullText);
}

function extractCodes(text: string): F29Data {
  // Common pattern in F29 is "Code Value" or "Code: Value"
  // We'll use lookbehind or just match the surrounding context.
  
  const getCodeValue = (code: string): number => {
    // Ensure the code is not preceded or followed by a digit or a dot
    // This prevents matching "520" in "1.520.137"
    const regex = new RegExp(`(?:^|[^\\d.])\\b${code}\\b(?![\\d.])`, "i");
    const match = text.match(regex);
    
    if (match) {
      const startIndex = match.index! + match[0].length;
      // Look for the next number after the code, skipping the glosa label
      const searchArea = text.substring(startIndex, startIndex + 150);
      const valueMatch = searchArea.match(/([\d\.]+)/);
      if (valueMatch) {
        return parseInt(valueMatch[1].replace(/\./g, ""), 10) || 0;
      }
    }
    return 0;
  };

  const getPeriodo = (): string => {
    // Periodo (015) is usually 6 digits: YYYYMM. 
    // Try to find the code 015 and then the sequence of 6 digits nearby.
    const regex = /\b015\b[^\d]*(\d{6})/i;
    const match = text.match(regex);
    if (match) return match[1];

    // Fallback: look for any 6 digit sequence that looks like a valid period (2020-2030 + 01-12)
    const fallbackRegex = /\b(202\d(0[1-9]|1[0-2]))\b/g;
    const matches = text.match(fallbackRegex);
    if (matches && matches.length > 0) {
      // Return the first one that seems like a period
      return matches[0];
    }

    return "";
  };

  const getRut = (): string => {
    // RUT (003) is usually like 12.345.678-9
    const regex = /\b003\b[^\d]*([\d\.-]{1,12})/i;
    const match = text.match(regex);
    if (match) {
      return match[1].replace(/\./g, "").toUpperCase();
    }
    
    // Fallback: search for something that looks like a RUT pattern
    const rutRegex = /\b(\d{1,2}(?:\.?\d{3}){2}-?[\dkK])\b/i;
    const rutMatch = text.match(rutRegex);
    if (rutMatch) {
      return rutMatch[1].replace(/\./g, "").toUpperCase();
    }

    return "";
  };

  return {
    periodo: getPeriodo(),
    rut: getRut(),
    codigo538: getCodeValue("538"),
    codigo537: getCodeValue("537"),
    codigo062: getCodeValue("062"),
    codigo520: getCodeValue("520"),
    codigo528: getCodeValue("528"),
    codigo563: getCodeValue("563"),
    codigo504: getCodeValue("504"),
    codigo077: getCodeValue("077"),
    codigo587: getCodeValue("587"),
  };
}
