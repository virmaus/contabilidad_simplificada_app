import { GoogleGenAI } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || "" });

export interface F29Data {
  periodo: string; // Cod 015
  rut: string;     // Cod 003
  codigo538: number; // Total Débitos
  codigo537: number; // Total Créditos
  codigo062: number; // PPM
  codigo520: number; // Crédito Rec. y Reint.
  codigo504: number; // Remanente mes anterior
  codigo077: number; // Remanente mes actual
  codigo587: number; // Facturas con retención
}

export async function extractF29Data(fileBase64: string, mimeType: string): Promise<F29Data> {
  const model = "gemini-3-flash-preview";
  
  const prompt = `Extrae los siguientes códigos del Formulario 29 de la imagen adjunta. 
  Devuelve un objeto JSON con los valores numéricos (sin puntos ni comas, solo el número).
  
  Códigos a extraer:
  - periodo: El periodo de la declaración (ej: 202504) - Código 015
  - rut: El RUT del contribuyente - Código 003
  - codigo538: TOTAL DÉBITOS
  - codigo537: TOTAL CRÉDITOS
  - codigo062: PPM NETO DETERMINADO
  - codigo520: CRÉDITO REC. Y REINT./FACT. DEL GIRO
  - codigo504: REMANENTE CRÉDITO MES ANTERIOR
  - codigo077: REMANENTE DE CRÉDITO FISC. (del mes actual)
  - codigo587: RETENCION DE IVA (Facturas con retención)
  
  Si un código no aparece, pon 0.
  Responde únicamente con el JSON.`;

  const response = await ai.models.generateContent({
    model,
    contents: [
      {
        parts: [
          { text: prompt },
          {
            inlineData: {
              data: fileBase64.split(",")[1] || fileBase64,
              mimeType: mimeType,
            },
          },
        ],
      },
    ],
    config: {
      responseMimeType: "application/json",
    },
  });

  try {
    const data = JSON.parse(response.text || "{}");
    return {
      periodo: String(data.periodo || ""),
      rut: String(data.rut || ""),
      codigo538: Number(data.codigo538 || 0),
      codigo537: Number(data.codigo537 || 0),
      codigo062: Number(data.codigo062 || 0),
      codigo520: Number(data.codigo520 || 0),
      codigo504: Number(data.codigo504 || 0),
      codigo077: Number(data.codigo077 || 0),
      codigo587: Number(data.codigo587 || 0),
    };
  } catch (e) {
    console.error("Error parsing Gemini response", e);
    throw new Error("No se pudo extraer la información del documento.");
  }
}
